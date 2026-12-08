import time
from typing import Any

from flask import Flask
import requests

from app.extensions import celery_app, db
from app.models import Booking, IntegrationSyncLog, utcnow_naive
from app.services.triage import analyze_triage_by_id


def _get_flask_app() -> Flask:
    existing = getattr(celery_app, "flask_app", None)
    if existing is not None:
        return existing
    from app import create_app

    app = create_app()
    celery_app.flask_app = app  # type: ignore[attr-defined]
    return app


def _post_mock_endpoint(
    base_url: str,
    system_slug: str,
    payload: dict[str, Any],
    sim_failure_code: int | None = None,
) -> tuple[int, dict[str, Any], int]:
    url = f"{base_url.rstrip('/')}/api/v1/integrations/mock/{system_slug}"
    headers: dict[str, str] = {"Content-Type": "application/json"}
    if sim_failure_code == 503:
        headers["X-EquipFlow-Sim-Failure"] = "503"

    started = time.perf_counter()
    resp = requests.post(url, json=payload, headers=headers, timeout=10)
    elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
    try:
        body = resp.json()
    except ValueError:
        body = {"raw": resp.text[:500]}
    return resp.status_code, body, elapsed_ms


@celery_app.task(bind=True, max_retries=3, name="app.tasks.sync_booking_to_hubspot")
def sync_booking_to_hubspot(
    self: Any,
    booking_id: str,
    operation: str = "BOOKING_SYNC",
    sim_failure_code: int | None = None,
) -> dict[str, Any]:
    flask_app = _get_flask_app()
    with flask_app.app_context():
        try:
            booking = db.session.get(Booking, booking_id)
            if booking is None:
                return {"status": "skipped", "reason": "booking_not_found"}

            customer = booking.customer
            payload_sent = {
                "bookingId": booking.id,
                "bookingRef": booking.booking_ref,
                "operation": operation,
                "status": booking.status,
                "hubspotContactId": customer.hubspot_contact_id,
                "hubspotDealId": customer.hubspot_deal_id,
                "totalAmountEur": round(float(booking.total_amount_eur), 2),
                "startDate": booking.start_date.isoformat(),
                "endDate": booking.end_date.isoformat(),
            }

            base_url = flask_app.config["INTERNAL_API_BASE_URL"]
            status_code = 0
            resp_body: dict[str, Any] = {}
            latency_ms = 0
            error_msg: str | None = None

            try:
                status_code, resp_body, latency_ms = _post_mock_endpoint(
                    base_url, "hubspot", payload_sent, sim_failure_code=sim_failure_code
                )
                if status_code >= 500 or status_code != 200:
                    error_msg = resp_body.get("error") or f"Upstream HTTP {status_code}"
            except requests.RequestException as exc:
                error_msg = str(exc)[:500]

            if error_msg is None:
                now = utcnow_naive()
                booking.hubspot_sync_status = "SYNCED"
                customer.crm_sync_status = "SYNCED"
                customer.last_synced_at = now
                db.session.add(
                    IntegrationSyncLog(
                        entity_type="BOOKING",
                        entity_id=str(booking.id),
                        target_system="HUBSPOT_CRM",
                        operation=operation,
                        celery_task_id=self.request.id,
                        status="SYNCED",
                        payload_sent=payload_sent,
                        response_received=resp_body,
                        latency_ms=latency_ms,
                        error_message=None,
                        created_at=now,
                    )
                )
                db.session.commit()
                return {"status": "SYNCED", "bookingId": booking.id}

            will_retry = self.request.retries < self.max_retries
            log_status = "RETRYING" if will_retry else "FAILED"
            if not will_retry:
                booking.hubspot_sync_status = "FAILED"
            db.session.add(
                IntegrationSyncLog(
                    entity_type="BOOKING",
                    entity_id=str(booking.id),
                    target_system="HUBSPOT_CRM",
                    operation=operation,
                    celery_task_id=self.request.id,
                    status=log_status,
                    payload_sent=payload_sent,
                    response_received=resp_body or None,
                    latency_ms=latency_ms,
                    error_message=error_msg[:512],
                    created_at=utcnow_naive(),
                )
            )
            db.session.commit()

            if will_retry:
                raise self.retry(
                    exc=RuntimeError(error_msg),
                    countdown=2 * (self.request.retries + 1),
                )
            return {"status": "FAILED", "bookingId": booking.id, "error": error_msg}
        finally:
            db.session.remove()


@celery_app.task(bind=True, max_retries=3, name="app.tasks.sync_dispatch_slot")
def sync_dispatch_slot(
    self: Any,
    booking_id: str,
    sim_failure_code: int | None = None,
) -> dict[str, Any]:
    flask_app = _get_flask_app()
    with flask_app.app_context():
        try:
            booking = db.session.get(Booking, booking_id)
            if booking is None:
                return {"status": "skipped", "reason": "booking_not_found"}

            payload_sent = {
                "bookingId": booking.id,
                "bookingRef": booking.booking_ref,
                "startDate": booking.start_date.isoformat(),
                "endDate": booking.end_date.isoformat(),
                "dispatchSlot": booking.dispatch_slot,
                "returnSlot": booking.return_slot,
                "siteCity": booking.site_city,
                "sitePostcode": booking.site_postcode,
                "assetTags": [item.asset.asset_tag for item in booking.items],
            }

            base_url = flask_app.config["INTERNAL_API_BASE_URL"]
            resp_body: dict[str, Any] = {}
            latency_ms = 0
            error_msg: str | None = None

            try:
                status_code, resp_body, latency_ms = _post_mock_endpoint(
                    base_url, "dispatch", payload_sent, sim_failure_code=sim_failure_code
                )
                if status_code >= 500 or status_code != 200:
                    error_msg = resp_body.get("error") or f"Upstream HTTP {status_code}"
            except requests.RequestException as exc:
                error_msg = str(exc)[:500]

            if error_msg is None:
                db.session.add(
                    IntegrationSyncLog(
                        entity_type="ROUTE_SLOT",
                        entity_id=str(booking.id),
                        target_system="DISPATCH_PLANNER",
                        operation="SYNC_ROUTE_SLOT",
                        celery_task_id=self.request.id,
                        status="SYNCED",
                        payload_sent=payload_sent,
                        response_received=resp_body,
                        latency_ms=latency_ms,
                        error_message=None,
                        created_at=utcnow_naive(),
                    )
                )
                db.session.commit()
                return {"status": "SYNCED", "bookingId": booking.id}

            will_retry = self.request.retries < self.max_retries
            db.session.add(
                IntegrationSyncLog(
                    entity_type="ROUTE_SLOT",
                    entity_id=str(booking.id),
                    target_system="DISPATCH_PLANNER",
                    operation="SYNC_ROUTE_SLOT",
                    celery_task_id=self.request.id,
                    status="RETRYING" if will_retry else "FAILED",
                    payload_sent=payload_sent,
                    response_received=resp_body or None,
                    latency_ms=latency_ms,
                    error_message=error_msg[:512],
                    created_at=utcnow_naive(),
                )
            )
            db.session.commit()

            if will_retry:
                raise self.retry(
                    exc=RuntimeError(error_msg),
                    countdown=2 * (self.request.retries + 1),
                )
            return {"status": "FAILED", "bookingId": booking.id, "error": error_msg}
        finally:
            db.session.remove()


@celery_app.task(bind=True, max_retries=3, name="app.tasks.sync_invoice_and_payment")
def sync_invoice_and_payment(
    self: Any,
    booking_id: str,
    sim_failure_code: int | None = None,
) -> dict[str, Any]:
    flask_app = _get_flask_app()
    with flask_app.app_context():
        try:
            booking = db.session.get(Booking, booking_id)
            if booking is None:
                return {"status": "skipped", "reason": "booking_not_found"}

            customer = booking.customer
            payload_sent = {
                "bookingId": booking.id,
                "bookingRef": booking.booking_ref,
                "customerCompany": customer.company_name,
                "vatNumber": customer.vat_number,
                "countryCode": customer.country_code,
                "totalAmountEur": round(float(booking.total_amount_eur), 2),
            }

            base_url = flask_app.config["INTERNAL_API_BASE_URL"]
            resp_body: dict[str, Any] = {}
            latency_ms = 0
            error_msg: str | None = None

            try:
                status_code, resp_body, latency_ms = _post_mock_endpoint(
                    base_url, "accounting", payload_sent, sim_failure_code=sim_failure_code
                )
                if status_code >= 500 or status_code != 200:
                    error_msg = resp_body.get("error") or f"Upstream HTTP {status_code}"
            except requests.RequestException as exc:
                error_msg = str(exc)[:500]

            if error_msg is None:
                now = utcnow_naive()
                invoice_ref = resp_body.get("invoiceRef")
                payment_link = resp_body.get("paymentLink")
                booking.invoice_status = "INVOICED"
                booking.external_invoice_ref = invoice_ref

                db.session.add(
                    IntegrationSyncLog(
                        entity_type="INVOICE",
                        entity_id=str(booking.id),
                        target_system="EU_ACCOUNTING_ERP",
                        operation="ISSUE_DRAFT_INVOICE",
                        celery_task_id=self.request.id,
                        status="SYNCED",
                        payload_sent=payload_sent,
                        response_received=resp_body,
                        latency_ms=latency_ms,
                        error_message=None,
                        created_at=now,
                    )
                )
                db.session.add(
                    IntegrationSyncLog(
                        entity_type="INVOICE",
                        entity_id=str(booking.id),
                        target_system="PAYMENT_LINK",
                        operation="CREATE_PAYMENT_LINK",
                        celery_task_id=self.request.id,
                        status="SYNCED",
                        payload_sent={
                            "bookingId": booking.id,
                            "invoiceRef": invoice_ref,
                            "amountEur": payload_sent["totalAmountEur"],
                        },
                        response_received={
                            "paymentLink": payment_link,
                            "invoiceRef": invoice_ref,
                        },
                        latency_ms=latency_ms,
                        error_message=None,
                        created_at=now,
                    )
                )
                db.session.commit()
                return {"status": "SYNCED", "bookingId": booking.id, "invoiceRef": invoice_ref}

            will_retry = self.request.retries < self.max_retries
            if not will_retry:
                booking.invoice_status = "SYNC_FAILED"
            db.session.add(
                IntegrationSyncLog(
                    entity_type="INVOICE",
                    entity_id=str(booking.id),
                    target_system="EU_ACCOUNTING_ERP",
                    operation="ISSUE_DRAFT_INVOICE",
                    celery_task_id=self.request.id,
                    status="RETRYING" if will_retry else "FAILED",
                    payload_sent=payload_sent,
                    response_received=resp_body or None,
                    latency_ms=latency_ms,
                    error_message=error_msg[:512],
                    created_at=utcnow_naive(),
                )
            )
            db.session.commit()

            if will_retry:
                raise self.retry(
                    exc=RuntimeError(error_msg),
                    countdown=2 * (self.request.retries + 1),
                )
            return {"status": "FAILED", "bookingId": booking.id, "error": error_msg}
        finally:
            db.session.remove()


@celery_app.task(bind=True, max_retries=2, name="app.tasks.analyze_triage_exception")
def analyze_triage_exception(self: Any, triage_id: str) -> dict[str, Any]:
    flask_app = _get_flask_app()
    with flask_app.app_context():
        try:
            triage = analyze_triage_by_id(triage_id)
            if triage is None:
                return {"status": "not_found", "triageId": triage_id}
            return {
                "status": triage.status,
                "triageId": triage.id,
                "parsedIntent": triage.parsed_intent,
                "conflictFree": triage.conflict_free,
            }
        finally:
            db.session.remove()
