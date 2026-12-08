from typing import Any

from flask.testing import FlaskClient


def _create_sample_booking(client: FlaskClient, asset_ids: list[int]) -> dict:
    res = client.post(
        "/api/v1/bookings",
        json={
            "customerId": 1,
            "assetIds": asset_ids,
            "startDate": "2026-10-01",
            "endDate": "2026-10-03",
            "dispatchSlot": "MORNING_08_12",
            "returnSlot": "EVENING_16_20",
            "siteCity": "Berlin",
            "sitePostcode": "10115",
        },
    )
    assert res.status_code == 201
    return res.get_json()


def test_illegal_lifecycle_transitions_rejected_422(client: FlaskClient) -> None:
    booking = _create_sample_booking(client, [1])
    bid = booking["id"]

    # Skipping DISPATCHED directly to ACTIVE_ON_SITE is illegal
    bad = client.post(
        f"/api/v1/bookings/{bid}/transition",
        json={"targetStatus": "ACTIVE_ON_SITE"},
    )
    assert bad.status_code == 422

    # Cancel from RESERVED is legal
    cancelled = client.post(
        f"/api/v1/bookings/{bid}/transition",
        json={"targetStatus": "CANCELLED"},
    )
    assert cancelled.status_code == 200
    assert cancelled.get_json()["status"] == "CANCELLED"

    # Transitioning out of CANCELLED is illegal
    after_cancel = client.post(
        f"/api/v1/bookings/{bid}/transition",
        json={"targetStatus": "DISPATCHED"},
    )
    assert after_cancel.status_code == 422


def test_full_lifecycle_damage_hold_and_release_maintenance(
    client: FlaskClient, stub_celery_delay: list[dict[str, Any]]
) -> None:
    booking = _create_sample_booking(client, [1, 2])
    bid = booking["id"]

    for target in ("DISPATCHED", "ACTIVE_ON_SITE", "RETURN_SCHEDULED", "IN_INSPECTION"):
        res = client.post(
            f"/api/v1/bookings/{bid}/transition",
            json={"targetStatus": target},
        )
        assert res.status_code == 200
        assert res.get_json()["status"] == target

    # Attempting COMPLETED without grading items must fail with 422
    ungraded = client.post(
        f"/api/v1/bookings/{bid}/transition",
        json={"targetStatus": "COMPLETED"},
    )
    assert ungraded.status_code == 422

    # Releasing an asset NOT on MAINTENANCE_HOLD must fail with 422
    not_held = client.post("/api/v1/assets/1/release-maintenance", json={})
    assert not_held.status_code == 422

    # Complete with asset 1 PASS_CLEAN and asset 2 DAMAGE_HOLD
    completed = client.post(
        f"/api/v1/bookings/{bid}/transition",
        json={
            "targetStatus": "COMPLETED",
            "itemInspections": [
                {"assetId": 1, "inspectionGrade": "PASS_CLEAN", "inspectionNotes": "Clean"},
                {
                    "assetId": 2,
                    "inspectionGrade": "DAMAGE_HOLD",
                    "inspectionNotes": "Front element scratch",
                },
            ],
        },
    )
    assert completed.status_code == 200
    comp_data = completed.get_json()
    assert comp_data["status"] == "COMPLETED"
    assert comp_data["invoiceStatus"] == "DRAFT_QUEUED"

    # Verify invoice task was enqueued after COMPLETED
    assert any(
        t["task"] == "app.tasks.sync_invoice_and_payment" and t["args"] == (bid,)
        for t in stub_celery_delay
    )

    assets = client.get("/api/v1/assets").get_json()["items"]
    a1 = next(a for a in assets if a["id"] == 1)
    a2 = next(a for a in assets if a["id"] == 2)
    assert a1["conditionStatus"] == "READY"
    assert a2["conditionStatus"] == "MAINTENANCE_HOLD"
    assert a2["maintenanceNote"] == "Front element scratch"

    # Asset 2 on MAINTENANCE_HOLD blocks future bookings
    blocked = client.post(
        "/api/v1/bookings",
        json={
            "customerId": 2,
            "assetIds": [2],
            "startDate": "2026-11-01",
            "endDate": "2026-11-02",
            "dispatchSlot": "MORNING_08_12",
            "returnSlot": "AFTERNOON_12_16",
            "siteCity": "Munich",
            "sitePostcode": "80331",
        },
    )
    assert blocked.status_code == 409

    # Release maintenance hold resets to READY
    released = client.post(
        "/api/v1/assets/2/release-maintenance",
        json={"note": "Optical technician verified clean"},
    )
    assert released.status_code == 200
    assert released.get_json()["conditionStatus"] == "READY"
