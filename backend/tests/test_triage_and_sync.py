from typing import Any

from flask import Flask
from flask.testing import FlaskClient
import pytest

from app.extensions import db
from app.models import Booking, IntegrationSyncLog
import app.tasks as tasks_module


def _create_booking(
    client: FlaskClient,
    customer_id: int = 1,
    asset_ids: list[int] | None = None,
    start_date: str = "2026-12-01",
    end_date: str = "2026-12-03",
) -> dict:
    res = client.post(
        "/api/v1/bookings",
        json={
            "customerId": customer_id,
            "assetIds": asset_ids if asset_ids is not None else [1],
            "startDate": start_date,
            "endDate": end_date,
            "dispatchSlot": "MORNING_08_12",
            "returnSlot": "AFTERNOON_12_16",
            "siteCity": "Brussels",
            "sitePostcode": "1000",
        },
    )
    assert res.status_code == 201
    return res.get_json()


def test_ai_deterministic_parser_all_intents_and_locked_approve(
    app: Flask, client: FlaskClient
) -> None:
    booking = _create_booking(client, asset_ids=[1], start_date="2026-12-01", end_date="2026-12-03")
    bid = booking["id"]
    # Initial: 3 days * 420 = 1260.00
    assert booking["totalAmountEur"] == 1260.0

    # 1. EXTEND_DATES (+2 days -> 2026-12-05, delta = 2 * 420 = 840)
    t_ext = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Can we extend by 2 extra days?",
        },
    )
    assert t_ext.status_code == 202
    ext_id = t_ext.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[ext_id])

    triage_list = client.get("/api/v1/triage").get_json()["items"]
    ext_dto = next(t for t in triage_list if t["id"] == ext_id)
    assert ext_dto["status"] == "AWAITING_APPROVAL"
    assert ext_dto["parsedIntent"] == "EXTEND_DATES"
    assert ext_dto["parserMode"] == "deterministic-rule-parser"
    assert ext_dto["conflictFree"] is True
    assert ext_dto["proposedPatch"]["newEndDate"] == "2026-12-05"
    assert ext_dto["proposedPatch"]["deltaAmountEur"] == 840.0

    # Approve EXTEND_DATES -> totalAmountEur = 5 * 420 = 2100.00
    decided = client.post(
        f"/api/v1/triage/{ext_id}/decide",
        json={"decision": "APPROVE"},
    )
    assert decided.status_code == 200
    assert decided.get_json()["triage"]["status"] == "APPROVED_APPLIED"
    assert decided.get_json()["booking"]["endDate"] == "2026-12-05"
    assert decided.get_json()["booking"]["totalAmountEur"] == 2100.0

    # Re-deciding an already applied triage request returns 409
    re_decide = client.post(
        f"/api/v1/triage/{ext_id}/decide",
        json={"decision": "REJECT"},
    )
    assert re_decide.status_code == 409

    # 2. Explicit ISO date <= booking.end_date MUST route to MANUAL_REVIEW with conflictFree=False
    t_past = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "INBOUND_EMAIL_SIM",
            "rawMessage": "Please extend until 2026-12-04",
        },
    )
    past_id = t_past.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[past_id])
    past_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == past_id
    )
    assert past_dto["parsedIntent"] == "MANUAL_REVIEW"
    assert past_dto["conflictFree"] is False
    assert "not after current end date" in past_dto["conflictDetail"]

    # Reject past triage
    rej = client.post(f"/api/v1/triage/{past_id}/decide", json={"decision": "REJECT"})
    assert rej.status_code == 200
    assert rej.get_json()["status"] == "REJECTED"

    # 3. RESCHEDULE_SLOT
    t_slot = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "OPS_DESK",
            "rawMessage": "Reschedule return pickup to evening 16:20 slot",
        },
    )
    slot_id = t_slot.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[slot_id])
    slot_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == slot_id
    )
    assert slot_dto["parsedIntent"] == "RESCHEDULE_SLOT"
    assert slot_dto["proposedPatch"]["newReturnSlot"] == "EVENING_16_20"

    # 4. ADD_ASSET (EF-LGT-001 @ 310/day * 5 days = +1550.00)
    t_add = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "We also need to add an ARRI SkyPanel X21",
        },
    )
    add_id = t_add.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[add_id])
    add_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == add_id
    )
    assert add_dto["parsedIntent"] == "ADD_ASSET"
    assert add_dto["proposedPatch"]["addAssetTag"] == "EF-LGT-001"
    assert add_dto["proposedPatch"]["deltaAmountEur"] == 1550.0

    # Approve ADD_ASSET -> total = 2100 + 1550 = 3650.00
    dec_add = client.post(
        f"/api/v1/triage/{add_id}/decide",
        json={"decision": "APPROVE"},
    )
    assert dec_add.status_code == 200
    assert dec_add.get_json()["booking"]["totalAmountEur"] == 3650.0
    assert dec_add.get_json()["booking"]["itemCount"] == 2

    # 5. REPORT_FAULT
    t_fault = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Flicker fault on EF-LGT-001 ballast",
        },
    )
    fault_id = t_fault.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[fault_id])
    fault_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == fault_id
    )
    assert fault_dto["parsedIntent"] == "REPORT_FAULT"
    assert fault_dto["proposedPatch"]["faultAssetTag"] == "EF-LGT-001"


def test_triage_approve_returns_409_on_overlap_conflict(client: FlaskClient) -> None:
    b1 = _create_booking(client, customer_id=1, asset_ids=[1], start_date="2026-12-10", end_date="2026-12-12")
    _create_booking(client, customer_id=2, asset_ids=[1], start_date="2026-12-14", end_date="2026-12-16")

    t_ext = client.post(
        "/api/v1/triage",
        json={
            "bookingId": b1["id"],
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Extend until 2026-12-15",
        },
    )
    tid = t_ext.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[tid])

    triage_item = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == tid
    )
    assert triage_item["conflictFree"] is False

    approve_conflict = client.post(
        f"/api/v1/triage/{tid}/decide",
        json={"decision": "APPROVE"},
    )
    assert approve_conflict.status_code == 409


def test_mock_503_triggers_celery_retrying_and_failed_logs(
    app: Flask, client: FlaskClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    booking = _create_booking(client, asset_ids=[1], start_date="2026-12-20", end_date="2026-12-22")
    bid = booking["id"]

    class _AdapterResp:
        def __init__(self, status_code: int, body: dict[str, Any], text_val: str) -> None:
            self.status_code = status_code
            self._body = body
            self.text = text_val

        def json(self) -> dict[str, Any]:
            return self._body

    def _route_to_test_client(url: str, json: dict, headers: dict, timeout: int = 10):
        path = "/api/v1" + url.split("/api/v1", 1)[1]
        resp = client.post(path, json=json, headers=headers)
        return _AdapterResp(resp.status_code, resp.get_json() or {}, resp.get_data(as_text=True))

    monkeypatch.setattr(tasks_module.requests, "post", _route_to_test_client)

    # Run sync_booking_to_hubspot with simulated 503 failure -> retries 3 times then FAILED
    tasks_module.sync_booking_to_hubspot.apply(
        args=[bid, "SIM_503_TEST"],
        kwargs={"sim_failure_code": 503},
    )

    with app.app_context():
        logs = (
            db.session.query(IntegrationSyncLog)
            .filter_by(entity_id=bid, target_system="HUBSPOT_CRM")
            .order_by(IntegrationSyncLog.id.asc())
            .all()
        )
        statuses = [log.status for log in logs]
        assert statuses == ["RETRYING", "RETRYING", "RETRYING", "FAILED"]
        refreshed = db.session.get(Booking, bid)
        assert refreshed is not None
        assert refreshed.hubspot_sync_status == "FAILED"

    # Now run a healthy 200 sync for HubSpot, Dispatch, and Accounting + Payment Link
    tasks_module.sync_booking_to_hubspot.apply(args=[bid, "RECOVERY_SYNC"])
    tasks_module.sync_dispatch_slot.apply(args=[bid])
    tasks_module.sync_invoice_and_payment.apply(args=[bid])

    detail = client.get(f"/api/v1/bookings/{bid}").get_json()
    assert detail["hubspotSyncStatus"] == "SYNCED"
    assert detail["invoiceStatus"] == "INVOICED"
    assert detail["externalInvoiceRef"] is not None
    systems_synced = {
        log["targetSystem"] for log in detail["syncLogs"] if log["status"] == "SYNCED"
    }
    assert systems_synced == {
        "HUBSPOT_CRM",
        "DISPATCH_PLANNER",
        "EU_ACCOUNTING_ERP",
        "PAYMENT_LINK",
    }


def test_triage_word_boundaries_and_manual_review_approval_guards(
    client: FlaskClient,
) -> None:
    booking = _create_booking(
        client, asset_ids=[1], start_date="2026-12-01", end_date="2026-12-03"
    )
    bid = booking["id"]

    # 1. "deadline" must NOT trigger "dead" -> REPORT_FAULT; should parse EXTEND_DATES
    t_deadline = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Shoot deadline moved, please extend by 2 days",
        },
    )
    assert t_deadline.status_code == 202
    deadline_id = t_deadline.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[deadline_id])
    deadline_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == deadline_id
    )
    assert deadline_dto["parsedIntent"] == "EXTEND_DATES"
    assert deadline_dto["proposedPatch"]["newEndDate"] == "2026-12-05"

    # 2. "flight case" must NOT false-match "light" -> EF-LGT-001; should route to MANUAL_REVIEW
    t_flight = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Please add a flight case",
        },
    )
    assert t_flight.status_code == 202
    flight_id = t_flight.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[flight_id])
    flight_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == flight_id
    )
    assert flight_dto["parsedIntent"] == "MANUAL_REVIEW"
    assert flight_dto["conflictFree"] is True

    # Approving MANUAL_REVIEW without overridePatch must return 422
    manual_no_override = client.post(
        f"/api/v1/triage/{flight_id}/decide",
        json={"decision": "APPROVE"},
    )
    assert manual_no_override.status_code == 422

    # Approving MANUAL_REVIEW WITH overridePatch succeeds 200
    manual_with_override = client.post(
        f"/api/v1/triage/{flight_id}/decide",
        json={
            "decision": "APPROVE",
            "overridePatch": {
                "newDispatchSlot": "AFTERNOON_12_16",
                "deltaAmountEur": 0.0,
                "summary": "Ops override dispatch slot",
            },
        },
    )
    assert manual_with_override.status_code == 200
    assert manual_with_override.get_json()["triage"]["status"] == "APPROVED_APPLIED"

    # 3. Approving conflict_free=False without overridePatch returns 409 (even for MANUAL_REVIEW past date)
    t_past = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Extend until 2026-12-02",
        },
    )
    past_id = t_past.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[past_id])
    past_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == past_id
    )
    assert past_dto["parsedIntent"] == "MANUAL_REVIEW"
    assert past_dto["conflictFree"] is False

    conflict_no_override = client.post(
        f"/api/v1/triage/{past_id}/decide",
        json={"decision": "APPROVE"},
    )
    assert conflict_no_override.status_code == 409


def test_triage_plural_extra_days_24h_slot_and_fault_note_persistence(
    client: FlaskClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    booking = _create_booking(
        client,
        asset_ids=[1, 3],
        start_date="2026-12-01",
        end_date="2026-12-03",
    )
    bid = booking["id"]

    # 1. Plural "2 extra days" without "extend" or "until" -> EXTEND_DATES
    t_plural = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "We need 2 extra days on set",
        },
    )
    assert t_plural.status_code == 202
    plural_id = t_plural.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[plural_id])
    plural_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == plural_id
    )
    assert plural_dto["parsedIntent"] == "EXTEND_DATES"
    assert plural_dto["proposedPatch"]["newEndDate"] == "2026-12-05"
    assert plural_dto["proposedPatch"]["deltaAmountEur"] > 0

    # 2. 24-hour colon range "16:00-20:00" without "evening" -> EVENING_16_20
    t_slot = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Move return pickup slot to 16:00-20:00",
        },
    )
    assert t_slot.status_code == 202
    slot_id = t_slot.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[slot_id])
    slot_dto = next(
        t for t in client.get("/api/v1/triage").get_json()["items"] if t["id"] == slot_id
    )
    assert slot_dto["parsedIntent"] == "RESCHEDULE_SLOT"
    assert slot_dto["proposedPatch"]["newReturnSlot"] == "EVENING_16_20"

    # 3. Approving REPORT_FAULT records fault note on booking.notes & matching BookingItem.inspectionNotes
    t_fault = client.post(
        "/api/v1/triage",
        json={
            "bookingId": bid,
            "sourceChannel": "CLIENT_PORTAL",
            "rawMessage": "Flicker fault on EF-LGT-001 ballast",
        },
    )
    assert t_fault.status_code == 202
    fault_id = t_fault.get_json()["id"]
    tasks_module.analyze_triage_exception.apply(args=[fault_id])

    dec_fault = client.post(
        f"/api/v1/triage/{fault_id}/decide",
        json={"decision": "APPROVE"},
    )
    assert dec_fault.status_code == 200
    updated_booking = dec_fault.get_json()["booking"]
    assert updated_booking["notes"] is not None
    assert "[FAULT EF-LGT-001]" in updated_booking["notes"]
    assert "Flicker fault on EF-LGT-001 ballast" in updated_booking["notes"]

    lgt_item = next(item for item in updated_booking["items"] if item["assetTag"] == "EF-LGT-001")
    opt_item = next(item for item in updated_booking["items"] if item["assetTag"] == "EF-OPT-001")
    assert lgt_item["inspectionNotes"] is not None
    assert "[FAULT EF-LGT-001]" in lgt_item["inspectionNotes"]
    assert opt_item["inspectionNotes"] is None

    # 4. Malformed overridePatch.newEndDate returns 400 cleanly after rollback
    malformed_override = client.post(
        f"/api/v1/triage/{slot_id}/decide",
        json={
            "decision": "APPROVE",
            "overridePatch": {"newEndDate": "not-a-date", "deltaAmountEur": 0.0, "summary": "bad"},
        },
    )
    assert malformed_override.status_code == 400

    # 5. Gemini parser sends x-goog-api-key header without ?key= in URL
    import app.services.triage_parser as parser_mod

    captured: dict[str, Any] = {}

    class _FakeGeminiResp:
        status_code = 500

    def _capture_gemini_post(url: str, headers: dict | None = None, **kwargs: Any) -> _FakeGeminiResp:
        captured["url"] = url
        captured["headers"] = headers or {}
        return _FakeGeminiResp()

    monkeypatch.setattr(parser_mod.requests, "post", _capture_gemini_post)
    with client.application.app_context():
        b_obj = db.session.get(Booking, bid)
        assert b_obj is not None
        parser_mod._try_gemini_parse("Extend by 1 day", b_obj, [], "secret-gemini-key", "gemini-2.5-flash")
    assert "key=" not in captured["url"]
    assert captured["headers"].get("x-goog-api-key") == "secret-gemini-key"


