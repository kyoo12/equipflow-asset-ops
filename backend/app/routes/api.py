from datetime import date
import hmac
import random
import time
import uuid

from flask import Blueprint, current_app, jsonify, request
import redis as redis_client
from sqlalchemy import exists, func, or_, select, text
from sqlalchemy.orm import selectinload

from app.extensions import celery_app, db
from app.models import (
    ASSET_CATEGORY_ENUM,
    ASSET_CONDITION_STATUS_ENUM,
    Asset,
    BOOKING_STATUS_ENUM,
    Booking,
    BookingItem,
    Customer,
    TRIAGE_STATUS_ENUM,
    TriageRequest,
    utcnow_naive,
)
from app.schemas import (
    fmt_iso_utc,
    serialize_asset,
    serialize_booking_detail,
    serialize_booking_summary,
    serialize_customer,
    serialize_triage_request,
)
from app.services.availability import get_overlapping_asset_ids
from app.services.bookings import (
    compute_global_metrics,
    create_booking,
    get_booking_sync_logs,
    load_booking_detail,
    parse_iso_date,
    release_asset_maintenance,
    transition_booking,
    trigger_booking_resync,
)
from app.services.errors import ApiError
from app.services.triage import create_triage_request, decide_triage

api_bp = Blueprint("api_v1", __name__, url_prefix="/api/v1")


def _require_json_body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Request body must be a JSON object.", 400)
    return data


def _require_portal_customer() -> Customer:
    raw_token = request.headers.get("X-Portal-Token", "").strip()
    if not raw_token:
        raise ApiError("Missing X-Portal-Token header.", 401)
    customer = db.session.scalars(
        select(Customer).where(Customer.portal_access_token == raw_token)
    ).first()
    if customer is None or not hmac.compare_digest(
        customer.portal_access_token.encode("utf-8"),
        raw_token.encode("utf-8"),
    ):
        raise ApiError("Invalid X-Portal-Token.", 401)
    return customer


@api_bp.get("/health")
def health() -> tuple[object, int]:
    mysql_ok = False
    redis_ok = False
    celery_workers = 0

    try:
        db.session.execute(text("SELECT 1"))
        mysql_ok = True
    except Exception:
        db.session.rollback()
        mysql_ok = False

    try:
        r = redis_client.from_url(
            current_app.config["REDIS_URL"],
            socket_connect_timeout=1.5,
            socket_timeout=1.5,
        )
        redis_ok = bool(r.ping())
    except Exception:
        redis_ok = False

    if redis_ok:
        try:
            ping_result = celery_app.control.inspect(timeout=1.0).ping()
            if isinstance(ping_result, dict):
                celery_workers = len(ping_result)
        except Exception:
            celery_workers = 0

    ai_mode = (
        "gemini-structured"
        if current_app.config.get("GEMINI_API_KEY")
        else "deterministic-rule-parser"
    )
    overall_ok = mysql_ok and redis_ok
    payload = {
        "status": "ok" if overall_ok else "degraded",
        "mysql": mysql_ok,
        "redis": redis_ok,
        "celeryWorkers": celery_workers,
        "aiParserMode": ai_mode,
        "timestamp": fmt_iso_utc(utcnow_naive()),
    }
    return jsonify(payload), (200 if overall_ok else 503)


@api_bp.get("/customers")
def list_customers() -> tuple[object, int]:
    customers = list(
        db.session.scalars(select(Customer).order_by(Customer.id.asc())).all()
    )
    return jsonify({"items": [serialize_customer(c) for c in customers]}), 200


@api_bp.get("/assets")
def list_assets() -> tuple[object, int]:
    category = request.args.get("category", "").strip()
    condition_status = request.args.get("conditionStatus", "").strip()
    available_from_raw = request.args.get("availableFrom", "").strip()
    available_to_raw = request.args.get("availableTo", "").strip()
    only_available_raw = request.args.get("onlyAvailable", "").strip().lower()

    if bool(available_from_raw) ^ bool(available_to_raw):
        raise ApiError(
            "Both 'availableFrom' and 'availableTo' must be provided together.", 400
        )

    avail_from: date | None = None
    avail_to: date | None = None
    if available_from_raw and available_to_raw:
        avail_from = parse_iso_date(available_from_raw, "availableFrom")
        avail_to = parse_iso_date(available_to_raw, "availableTo")
        if avail_to < avail_from:
            raise ApiError("'availableTo' cannot be earlier than 'availableFrom'.", 400)

    stmt = select(Asset).order_by(Asset.id.asc())
    if category:
        if category not in ASSET_CATEGORY_ENUM:
            raise ApiError(f"Invalid category '{category}'.", 400)
        stmt = stmt.where(Asset.category == category)
    if condition_status:
        if condition_status not in ASSET_CONDITION_STATUS_ENUM:
            raise ApiError(f"Invalid conditionStatus '{condition_status}'.", 400)
        stmt = stmt.where(Asset.condition_status == condition_status)

    assets = list(db.session.scalars(stmt).all())

    if avail_from is not None and avail_to is not None:
        blocked_ids = get_overlapping_asset_ids(
            [a.id for a in assets], avail_from, avail_to
        )
        items = []
        only_available = only_available_raw == "true"
        for asset in assets:
            is_avail = (
                asset.condition_status != "MAINTENANCE_HOLD"
                and asset.id not in blocked_ids
            )
            if only_available and not is_avail:
                continue
            items.append(serialize_asset(asset, is_available_for_range=is_avail))
        return jsonify({"items": items}), 200

    return jsonify({"items": [serialize_asset(a) for a in assets]}), 200


@api_bp.post("/assets/<int:asset_id>/release-maintenance")
def release_maintenance(asset_id: int) -> tuple[object, int]:
    body = request.get_json(silent=True)
    note = body.get("note") if isinstance(body, dict) else None
    if note is not None and not isinstance(note, str):
        raise ApiError("Field 'note' must be a string.", 400)
    asset = release_asset_maintenance(asset_id, note=note)
    return jsonify(serialize_asset(asset)), 200


@api_bp.post("/bookings")
def post_booking() -> tuple[object, int]:
    body = _require_json_body()
    raw_customer_id = body.get("customerId")
    if (
        isinstance(raw_customer_id, bool)
        or not isinstance(raw_customer_id, int)
        or raw_customer_id <= 0
    ):
        raise ApiError("Field 'customerId' must be a positive integer.", 400)

    booking = create_booking(
        customer_id=raw_customer_id,
        raw_asset_ids=body.get("assetIds"),
        raw_start_date=body.get("startDate"),
        raw_end_date=body.get("endDate"),
        raw_dispatch_slot=body.get("dispatchSlot"),
        raw_return_slot=body.get("returnSlot"),
        raw_site_city=body.get("siteCity"),
        raw_site_postcode=body.get("sitePostcode"),
        notes=body.get("notes"),
    )
    sync_logs = get_booking_sync_logs(booking.id)
    return jsonify(serialize_booking_detail(booking, sync_logs)), 201


@api_bp.get("/bookings")
def list_bookings() -> tuple[object, int]:
    status_filter = request.args.get("status", "").strip()
    customer_id_raw = request.args.get("customerId", "").strip()
    search = request.args.get("search", "").strip()

    stmt = (
        select(Booking)
        .join(Customer, Customer.id == Booking.customer_id)
        .options(
            selectinload(Booking.customer),
            selectinload(Booking.items).selectinload(BookingItem.asset),
            selectinload(Booking.triage_requests),
        )
        .order_by(Booking.created_at.desc(), Booking.id.desc())
    )

    if status_filter:
        if status_filter not in BOOKING_STATUS_ENUM:
            raise ApiError(f"Invalid status '{status_filter}'.", 400)
        stmt = stmt.where(Booking.status == status_filter)

    if customer_id_raw:
        try:
            customer_id = int(customer_id_raw)
        except ValueError as exc:
            raise ApiError("Query parameter 'customerId' must be an integer.", 400) from exc
        stmt = stmt.where(Booking.customer_id == customer_id)

    if search:
        pattern = f"%{search}%"
        asset_tag_match = exists(
            select(BookingItem.id)
            .join(Asset, Asset.id == BookingItem.asset_id)
            .where(
                BookingItem.booking_id == Booking.id,
                Asset.asset_tag.ilike(pattern),
            )
        )
        stmt = stmt.where(
            or_(
                Booking.booking_ref.ilike(pattern),
                Customer.company_name.ilike(pattern),
                Booking.site_city.ilike(pattern),
                asset_tag_match,
            )
        )

    limit_raw = request.args.get("limit", "").strip()
    bookings_all = list(db.session.scalars(stmt).all())
    total_count = len(bookings_all)
    if limit_raw:
        try:
            limit_val = int(limit_raw)
        except ValueError as exc:
            raise ApiError("Query parameter 'limit' must be a positive integer.", 400) from exc
        if limit_val <= 0:
            raise ApiError("Query parameter 'limit' must be a positive integer.", 400)
        bookings = bookings_all[:limit_val]
    else:
        bookings = bookings_all

    items = [serialize_booking_summary(b) for b in bookings]
    metrics = compute_global_metrics()
    return jsonify({"items": items, "total": total_count, "metrics": metrics}), 200


@api_bp.get("/bookings/<string:booking_id>")
def get_booking(booking_id: str) -> tuple[object, int]:
    booking = load_booking_detail(booking_id)
    sync_logs = get_booking_sync_logs(booking.id)
    return jsonify(serialize_booking_detail(booking, sync_logs)), 200


@api_bp.post("/bookings/<string:booking_id>/transition")
def post_booking_transition(booking_id: str) -> tuple[object, int]:
    body = _require_json_body()
    booking = transition_booking(booking_id, body)
    sync_logs = get_booking_sync_logs(booking.id)
    return jsonify(serialize_booking_detail(booking, sync_logs)), 200


@api_bp.post("/bookings/<string:booking_id>/resync")
def post_booking_resync(booking_id: str) -> tuple[object, int]:
    body = request.get_json(silent=True) or {}
    sim_failure_code: int | None = None
    if request.headers.get("X-EquipFlow-Sim-Failure") == "503" or (
        isinstance(body, dict) and body.get("simulateFailure") is True
    ):
        sim_failure_code = 503

    booking = trigger_booking_resync(booking_id, sim_failure_code=sim_failure_code)
    sync_logs = get_booking_sync_logs(booking.id)
    return jsonify(serialize_booking_detail(booking, sync_logs)), 202


@api_bp.get("/triage")
def list_triage() -> tuple[object, int]:
    status_filter = request.args.get("status", "").strip()
    stmt = (
        select(TriageRequest)
        .options(
            selectinload(TriageRequest.booking),
            selectinload(TriageRequest.customer),
        )
        .order_by(TriageRequest.created_at.desc(), TriageRequest.id.desc())
    )
    if status_filter:
        if status_filter not in TRIAGE_STATUS_ENUM:
            raise ApiError(f"Invalid triage status '{status_filter}'.", 400)
        stmt = stmt.where(TriageRequest.status == status_filter)

    triage_items = list(db.session.scalars(stmt).all())
    pending_count = (
        db.session.scalar(
            select(func.count())
            .select_from(TriageRequest)
            .where(TriageRequest.status.in_(("QUEUED_FOR_AI", "AWAITING_APPROVAL")))
        )
        or 0
    )
    return (
        jsonify(
            {
                "items": [serialize_triage_request(t) for t in triage_items],
                "pendingCount": int(pending_count),
            }
        ),
        200,
    )


@api_bp.post("/triage")
def post_triage() -> tuple[object, int]:
    body = _require_json_body()
    triage = create_triage_request(
        booking_id=body.get("bookingId", ""),
        source_channel=body.get("sourceChannel", ""),
        raw_message=body.get("rawMessage", ""),
    )
    return jsonify(serialize_triage_request(triage)), 202


@api_bp.post("/triage/<string:triage_id>/decide")
def post_triage_decide(triage_id: str) -> tuple[object, int]:
    body = _require_json_body()
    decision, triage, booking = decide_triage(triage_id, body)
    if decision == "REJECT":
        return jsonify(serialize_triage_request(triage)), 200
    assert booking is not None
    sync_logs = get_booking_sync_logs(booking.id)
    return (
        jsonify(
            {
                "triage": serialize_triage_request(triage),
                "booking": serialize_booking_detail(booking, sync_logs),
            }
        ),
        200,
    )


@api_bp.post("/integrations/mock/<string:system>")
def mock_integration_receiver(system: str) -> tuple[object, int]:
    if system not in ("hubspot", "accounting", "dispatch"):
        raise ApiError(f"Unknown mock integration system '{system}'.", 404)

    time.sleep(random.uniform(0.035, 0.085))
    body = request.get_json(silent=True) or {}

    if request.headers.get("X-EquipFlow-Sim-Failure") == "503" or (
        isinstance(body, dict) and body.get("simFailureCode") == 503
    ):
        return (
            jsonify(
                {
                    "error": f"Simulated 503 upstream failure on mock {system} receiver",
                    "system": system,
                }
            ),
            503,
        )

    now = utcnow_naive()
    if system == "hubspot":
        return (
            jsonify(
                {
                    "ok": True,
                    "system": "HUBSPOT_CRM",
                    "externalDealId": body.get("hubspotDealId")
                    or f"hs-deal-{uuid.uuid4().hex[:8]}",
                    "syncedAt": fmt_iso_utc(now),
                }
            ),
            200,
        )
    if system == "accounting":
        invoice_ref = f"INV-EU-{now.year}-{uuid.uuid4().hex[:6].upper()}"
        return (
            jsonify(
                {
                    "ok": True,
                    "system": "EU_ACCOUNTING_ERP",
                    "invoiceRef": invoice_ref,
                    "paymentLink": f"https://pay.equipflow.eu/inv/{uuid.uuid4().hex[:12]}",
                    "issuedAt": fmt_iso_utc(now),
                }
            ),
            200,
        )
    return (
        jsonify(
            {
                "ok": True,
                "system": "DISPATCH_PLANNER",
                "routeRef": f"RTE-{uuid.uuid4().hex[:8].upper()}",
                "scheduledAt": fmt_iso_utc(now),
            }
        ),
        200,
    )


@api_bp.get("/portal/overview")
def portal_overview() -> tuple[object, int]:
    customer = _require_portal_customer()
    bookings = list(
        db.session.scalars(
            select(Booking)
            .where(Booking.customer_id == customer.id)
            .options(
                selectinload(Booking.customer),
                selectinload(Booking.items).selectinload(BookingItem.asset),
                selectinload(Booking.triage_requests),
            )
            .order_by(Booking.created_at.desc(), Booking.id.desc())
        ).all()
    )
    triage_requests = list(
        db.session.scalars(
            select(TriageRequest)
            .where(TriageRequest.customer_id == customer.id)
            .options(
                selectinload(TriageRequest.booking),
                selectinload(TriageRequest.customer),
            )
            .order_by(TriageRequest.created_at.desc(), TriageRequest.id.desc())
        ).all()
    )
    return (
        jsonify(
            {
                "customer": serialize_customer(customer),
                "bookings": [serialize_booking_summary(b) for b in bookings],
                "triageRequests": [serialize_triage_request(t) for t in triage_requests],
            }
        ),
        200,
    )


@api_bp.post("/portal/bookings")
def portal_create_booking() -> tuple[object, int]:
    customer = _require_portal_customer()
    body = _require_json_body()
    booking = create_booking(
        customer_id=customer.id,
        raw_asset_ids=body.get("assetIds"),
        raw_start_date=body.get("startDate"),
        raw_end_date=body.get("endDate"),
        raw_dispatch_slot=body.get("dispatchSlot"),
        raw_return_slot=body.get("returnSlot"),
        raw_site_city=body.get("siteCity"),
        raw_site_postcode=body.get("sitePostcode"),
        notes=body.get("notes"),
    )
    sync_logs = get_booking_sync_logs(booking.id)
    return jsonify(serialize_booking_detail(booking, sync_logs)), 201


@api_bp.post("/portal/triage")
def portal_create_triage() -> tuple[object, int]:
    customer = _require_portal_customer()
    body = _require_json_body()
    triage = create_triage_request(
        booking_id=body.get("bookingId", ""),
        source_channel="CLIENT_PORTAL",
        raw_message=body.get("rawMessage", ""),
        enforce_customer_id=customer.id,
    )
    return jsonify(serialize_triage_request(triage)), 202
