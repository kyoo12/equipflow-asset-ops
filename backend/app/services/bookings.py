from datetime import date
from decimal import Decimal
import uuid

from sqlalchemy import distinct, func, or_, select
from sqlalchemy.orm import selectinload

from app.extensions import db
from app.models import (
    Asset,
    Booking,
    BookingItem,
    Customer,
    IntegrationSyncLog,
    SLOT_WINDOW_ENUM,
    TriageRequest,
    utcnow_naive,
)
from app.services.availability import find_asset_conflict
from app.services.errors import ApiError


LEGAL_TRANSITIONS: dict[str, set[str]] = {
    "RESERVED": {"DISPATCHED", "CANCELLED"},
    "DISPATCHED": {"ACTIVE_ON_SITE"},
    "ACTIVE_ON_SITE": {"RETURN_SCHEDULED"},
    "RETURN_SCHEDULED": {"IN_INSPECTION"},
    "IN_INSPECTION": {"COMPLETED"},
}

ACTIVE_DISPATCH_STATUSES = (
    "RESERVED",
    "DISPATCHED",
    "ACTIVE_ON_SITE",
    "RETURN_SCHEDULED",
    "IN_INSPECTION",
)
UTILIZED_BOOKING_STATUSES = ("DISPATCHED", "ACTIVE_ON_SITE", "RETURN_SCHEDULED")
VALID_COMPLETION_GRADES = ("PASS_CLEAN", "MINOR_WEAR", "DAMAGE_HOLD")


def parse_iso_date(raw: object, field_name: str) -> date:
    if not isinstance(raw, str) or not raw.strip():
        raise ApiError(f"Field '{field_name}' must be an ISO YYYY-MM-DD date string.", 400)
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise ApiError(
            f"Field '{field_name}' has invalid date format (expected YYYY-MM-DD).", 400
        ) from exc


def require_non_empty_str(raw: object, field_name: str) -> str:
    if not isinstance(raw, str) or not raw.strip():
        raise ApiError(f"Field '{field_name}' is required and must be non-empty.", 400)
    return raw.strip()


def validate_slot(raw: object, field_name: str) -> str:
    if not isinstance(raw, str) or raw not in SLOT_WINDOW_ENUM:
        raise ApiError(
            f"Field '{field_name}' must be one of {', '.join(SLOT_WINDOW_ENUM)}.", 400
        )
    return raw


def get_booking_sync_logs(booking_id: str) -> list[IntegrationSyncLog]:
    stmt = (
        select(IntegrationSyncLog)
        .where(
            IntegrationSyncLog.entity_id == str(booking_id),
            IntegrationSyncLog.entity_type.in_(("BOOKING", "INVOICE", "ROUTE_SLOT")),
        )
        .order_by(IntegrationSyncLog.created_at.desc(), IntegrationSyncLog.id.desc())
    )
    return list(db.session.scalars(stmt).all())


def load_booking_detail(booking_id: str) -> Booking:
    stmt = (
        select(Booking)
        .where(Booking.id == booking_id)
        .options(
            selectinload(Booking.customer),
            selectinload(Booking.items).selectinload(BookingItem.asset),
            selectinload(Booking.triage_requests).selectinload(TriageRequest.customer),
            selectinload(Booking.triage_requests).selectinload(TriageRequest.booking),
        )
    )
    booking = db.session.scalars(stmt).first()
    if booking is None:
        raise ApiError(f"Booking '{booking_id}' not found.", 404)
    return booking


def create_booking(
    customer_id: int,
    raw_asset_ids: object,
    raw_start_date: object,
    raw_end_date: object,
    raw_dispatch_slot: object,
    raw_return_slot: object,
    raw_site_city: object,
    raw_site_postcode: object,
    notes: str | None = None,
) -> Booking:
    if not isinstance(raw_asset_ids, list) or len(raw_asset_ids) == 0:
        raise ApiError("Field 'assetIds' must be a non-empty array of asset IDs.", 400)

    parsed_asset_ids: list[int] = []
    for item in raw_asset_ids:
        if isinstance(item, bool) or not isinstance(item, int) or item <= 0:
            raise ApiError("All entries in 'assetIds' must be positive integers.", 400)
        parsed_asset_ids.append(item)

    if len(parsed_asset_ids) != len(set(parsed_asset_ids)):
        raise ApiError("Duplicate asset IDs are not allowed in 'assetIds'.", 400)

    start_date = parse_iso_date(raw_start_date, "startDate")
    end_date = parse_iso_date(raw_end_date, "endDate")
    if end_date < start_date:
        raise ApiError("'endDate' cannot be earlier than 'startDate'.", 400)

    dispatch_slot = validate_slot(raw_dispatch_slot, "dispatchSlot")
    return_slot = validate_slot(raw_return_slot, "returnSlot")
    site_city = require_non_empty_str(raw_site_city, "siteCity")[:120]
    site_postcode = require_non_empty_str(raw_site_postcode, "sitePostcode")[:24]

    if notes is not None and not isinstance(notes, str):
        raise ApiError("Field 'notes' must be a string when provided.", 400)

    customer = db.session.get(Customer, customer_id)
    if customer is None:
        raise ApiError(f"Customer {customer_id} not found.", 404)

    sorted_ids = sorted(set(parsed_asset_ids))
    # Canonical lock ordering: lock target assets ascending BEFORE availability check.
    locked_assets = list(
        db.session.scalars(
            select(Asset)
            .where(Asset.id.in_(sorted_ids))
            .order_by(Asset.id.asc())
            .with_for_update()
        ).all()
    )

    if len(locked_assets) != len(sorted_ids):
        found_ids = {a.id for a in locked_assets}
        missing = [aid for aid in sorted_ids if aid not in found_ids]
        db.session.rollback()
        raise ApiError(f"Assets not found: {missing}", 404)

    conflicting_tags: list[str] = []
    conflict_reasons: list[str] = []
    for asset in locked_assets:
        reason = find_asset_conflict(asset, start_date, end_date)
        if reason is not None:
            conflicting_tags.append(asset.asset_tag)
            conflict_reasons.append(reason)

    if conflicting_tags:
        db.session.rollback()
        raise ApiError(
            "One or more selected assets are unavailable: " + " ".join(conflict_reasons),
            409,
            {"conflictingAssetTags": conflicting_tags},
        )

    rental_days = (end_date - start_date).days + 1
    total_amount = sum(
        (Decimal(str(a.daily_rate_eur)) * rental_days for a in locked_assets),
        Decimal("0.00"),
    )

    now = utcnow_naive()
    booking_id = str(uuid.uuid4())
    booking_ref = f"EF-{now.year}-{uuid.uuid4().hex[:6].upper()}"

    booking = Booking(
        id=booking_id,
        booking_ref=booking_ref,
        customer_id=customer.id,
        status="RESERVED",
        start_date=start_date,
        end_date=end_date,
        dispatch_slot=dispatch_slot,
        return_slot=return_slot,
        site_city=site_city,
        site_postcode=site_postcode,
        total_amount_eur=total_amount,
        invoice_status="UNBILLED",
        external_invoice_ref=None,
        hubspot_sync_status="PENDING",
        notes=notes.strip() if isinstance(notes, str) and notes.strip() else None,
        created_at=now,
        updated_at=now,
    )
    db.session.add(booking)

    for asset in locked_assets:
        db.session.add(
            BookingItem(
                booking_id=booking_id,
                asset_id=asset.id,
                quoted_daily_rate_eur=asset.daily_rate_eur,
                inspection_grade="PENDING",
                inspection_notes=None,
            )
        )

    db.session.commit()

    from app.tasks import sync_booking_to_hubspot, sync_dispatch_slot

    sync_booking_to_hubspot.delay(booking.id, "BOOKING_CREATED")
    sync_dispatch_slot.delay(booking.id)

    return load_booking_detail(booking.id)


def transition_booking(booking_id: str, payload: dict) -> Booking:
    target_status = payload.get("targetStatus")
    if not isinstance(target_status, str) or not target_status:
        raise ApiError("Field 'targetStatus' is required.", 400)

    booking = db.session.scalars(
        select(Booking).where(Booking.id == booking_id).with_for_update()
    ).first()
    if booking is None:
        raise ApiError(f"Booking '{booking_id}' not found.", 404)

    allowed_targets = LEGAL_TRANSITIONS.get(booking.status, set())
    if target_status not in allowed_targets:
        db.session.rollback()
        raise ApiError(
            f"Illegal transition from '{booking.status}' to '{target_status}'.",
            422,
        )

    items = list(
        db.session.scalars(
            select(BookingItem)
            .where(BookingItem.booking_id == booking.id)
            .order_by(BookingItem.id.asc())
            .with_for_update()
        ).all()
    )
    asset_ids = sorted({item.asset_id for item in items})
    assets_by_id: dict[int, Asset] = {}
    if asset_ids:
        locked_assets = list(
            db.session.scalars(
                select(Asset)
                .where(Asset.id.in_(asset_ids))
                .order_by(Asset.id.asc())
                .with_for_update()
            ).all()
        )
        assets_by_id = {a.id: a for a in locked_assets}

    now = utcnow_naive()

    if target_status == "DISPATCHED":
        for asset in assets_by_id.values():
            asset.condition_status = "OUT_ON_RENTAL"
            asset.updated_at = now
    elif target_status == "IN_INSPECTION":
        for asset in assets_by_id.values():
            asset.condition_status = "IN_INSPECTION"
            asset.updated_at = now
    elif target_status == "COMPLETED":
        item_inspections = payload.get("itemInspections")
        if item_inspections is not None:
            if not isinstance(item_inspections, list):
                db.session.rollback()
                raise ApiError("Field 'itemInspections' must be a list.", 400)
            items_by_asset = {item.asset_id: item for item in items}
            for entry in item_inspections:
                if not isinstance(entry, dict):
                    db.session.rollback()
                    raise ApiError("Each itemInspection entry must be an object.", 400)
                asset_id = entry.get("assetId")
                grade = entry.get("inspectionGrade")
                notes = entry.get("inspectionNotes")
                if isinstance(asset_id, bool) or not isinstance(asset_id, int):
                    db.session.rollback()
                    raise ApiError("Each itemInspection must specify integer 'assetId'.", 400)
                if grade not in VALID_COMPLETION_GRADES:
                    db.session.rollback()
                    raise ApiError(
                        f"Invalid inspectionGrade '{grade}'; expected {', '.join(VALID_COMPLETION_GRADES)}.",
                        400,
                    )
                if asset_id not in items_by_asset:
                    db.session.rollback()
                    raise ApiError(
                        f"Asset {asset_id} does not belong to booking '{booking_id}'.",
                        400,
                    )
                target_item = items_by_asset[asset_id]
                target_item.inspection_grade = grade
                if isinstance(notes, str):
                    target_item.inspection_notes = notes.strip()[:512] or None

        pending_items = [item for item in items if item.inspection_grade == "PENDING"]
        if pending_items:
            db.session.rollback()
            raise ApiError(
                "All booking items must be graded (non-PENDING) before completing inspection.",
                422,
            )

        for item in items:
            asset = assets_by_id.get(item.asset_id)
            if asset is None:
                continue
            if item.inspection_grade == "DAMAGE_HOLD":
                asset.condition_status = "MAINTENANCE_HOLD"
                asset.maintenance_note = (
                    item.inspection_notes or "Damage hold from inspection"
                )[:255]
            else:
                asset.condition_status = "READY"
            asset.updated_at = now

        booking.invoice_status = "DRAFT_QUEUED"

    booking.status = target_status
    booking.hubspot_sync_status = "PENDING"
    booking.updated_at = now
    db.session.commit()

    from app.tasks import sync_booking_to_hubspot, sync_invoice_and_payment

    sync_booking_to_hubspot.delay(booking.id, f"STATUS_{target_status}")
    if target_status == "COMPLETED":
        sync_invoice_and_payment.delay(booking.id)

    return load_booking_detail(booking.id)


def release_asset_maintenance(asset_id: int, note: str | None = None) -> Asset:
    asset = db.session.scalars(
        select(Asset).where(Asset.id == asset_id).with_for_update()
    ).first()
    if asset is None:
        raise ApiError(f"Asset {asset_id} not found.", 404)
    if asset.condition_status != "MAINTENANCE_HOLD":
        db.session.rollback()
        raise ApiError(
            f"Asset {asset.asset_tag} is in status '{asset.condition_status}', not 'MAINTENANCE_HOLD'.",
            422,
        )

    asset.condition_status = "READY"
    if isinstance(note, str) and note.strip():
        asset.maintenance_note = note.strip()[:255]
    else:
        asset.maintenance_note = None
    asset.updated_at = utcnow_naive()
    db.session.commit()
    return asset


def trigger_booking_resync(booking_id: str, sim_failure_code: int | None = None) -> Booking:
    booking = db.session.scalars(
        select(Booking).where(Booking.id == booking_id).with_for_update()
    ).first()
    if booking is None:
        raise ApiError(f"Booking '{booking_id}' not found.", 404)

    booking.hubspot_sync_status = "PENDING"
    if booking.status == "COMPLETED" and booking.invoice_status in ("DRAFT_QUEUED", "SYNC_FAILED"):
        booking.invoice_status = "DRAFT_QUEUED"
    booking.updated_at = utcnow_naive()
    db.session.commit()

    from app.tasks import (
        sync_booking_to_hubspot,
        sync_dispatch_slot,
        sync_invoice_and_payment,
    )

    sync_booking_to_hubspot.delay(booking.id, "MANUAL_RESYNC", sim_failure_code=sim_failure_code)
    sync_dispatch_slot.delay(booking.id, sim_failure_code=sim_failure_code)
    if booking.status == "COMPLETED":
        sync_invoice_and_payment.delay(booking.id, sim_failure_code=sim_failure_code)

    return load_booking_detail(booking.id)


def compute_global_metrics() -> dict[str, int | float]:
    active_dispatches_count = (
        db.session.scalar(
            select(func.count())
            .select_from(Booking)
            .where(Booking.status.in_(ACTIVE_DISPATCH_STATUSES))
        )
        or 0
    )

    total_fleet_count = db.session.scalar(select(func.count()).select_from(Asset)) or 0

    utilized_booking_asset_ids = select(BookingItem.asset_id).join(
        Booking, Booking.id == BookingItem.booking_id
    ).where(Booking.status.in_(UTILIZED_BOOKING_STATUSES))

    utilized_fleet_count = (
        db.session.scalar(
            select(func.count(distinct(Asset.id))).where(
                or_(
                    Asset.condition_status == "OUT_ON_RENTAL",
                    Asset.id.in_(utilized_booking_asset_ids),
                )
            )
        )
        or 0
    )

    fleet_utilization_pct = (
        round((utilized_fleet_count / total_fleet_count) * 100, 1)
        if total_fleet_count > 0
        else 0.0
    )

    pending_triage_count = (
        db.session.scalar(
            select(func.count())
            .select_from(TriageRequest)
            .where(TriageRequest.status.in_(("QUEUED_FOR_AI", "AWAITING_APPROVAL")))
        )
        or 0
    )

    inspection_or_hold_count = (
        db.session.scalar(
            select(func.count())
            .select_from(Asset)
            .where(Asset.condition_status.in_(("IN_INSPECTION", "MAINTENANCE_HOLD")))
        )
        or 0
    )

    total_logs = (
        db.session.scalar(select(func.count()).select_from(IntegrationSyncLog)) or 0
    )
    if total_logs == 0:
        sync_healthy_pct = 100.0
    else:
        synced_logs = (
            db.session.scalar(
                select(func.count())
                .select_from(IntegrationSyncLog)
                .where(IntegrationSyncLog.status == "SYNCED")
            )
            or 0
        )
        sync_healthy_pct = round((synced_logs / total_logs) * 100, 1)

    return {
        "activeDispatchesCount": int(active_dispatches_count),
        "totalFleetCount": int(total_fleet_count),
        "utilizedFleetCount": int(utilized_fleet_count),
        "fleetUtilizationPct": float(fleet_utilization_pct),
        "pendingTriageCount": int(pending_triage_count),
        "inspectionOrHoldCount": int(inspection_or_hold_count),
        "syncHealthyPct": float(sync_healthy_pct),
    }
