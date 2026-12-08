from datetime import date
from decimal import Decimal
import uuid

from flask import current_app
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.extensions import db
from app.models import (
    Asset,
    Booking,
    BookingItem,
    SLOT_WINDOW_ENUM,
    TRIAGE_SOURCE_CHANNEL_ENUM,
    TriageRequest,
    utcnow_naive,
)
from app.services.availability import find_asset_conflict
from app.services.bookings import load_booking_detail, parse_iso_date
from app.services.errors import ApiError
from app.services.triage_parser import parse_triage_message


def load_triage_request(triage_id: str) -> TriageRequest:
    stmt = (
        select(TriageRequest)
        .where(TriageRequest.id == triage_id)
        .options(
            selectinload(TriageRequest.booking),
            selectinload(TriageRequest.customer),
        )
    )
    triage = db.session.scalars(stmt).first()
    if triage is None:
        raise ApiError(f"Triage request '{triage_id}' not found.", 404)
    return triage


def create_triage_request(
    booking_id: str,
    source_channel: str,
    raw_message: str,
    enforce_customer_id: int | None = None,
) -> TriageRequest:
    if not isinstance(booking_id, str) or not booking_id.strip():
        raise ApiError("Field 'bookingId' is required.", 400)
    if source_channel not in TRIAGE_SOURCE_CHANNEL_ENUM:
        raise ApiError(
            f"Field 'sourceChannel' must be one of {', '.join(TRIAGE_SOURCE_CHANNEL_ENUM)}.",
            400,
        )
    if not isinstance(raw_message, str) or not raw_message.strip():
        raise ApiError("Field 'rawMessage' must be a non-empty string.", 400)

    booking = db.session.get(Booking, booking_id.strip())
    if booking is None:
        raise ApiError(f"Booking '{booking_id}' not found.", 404)

    if enforce_customer_id is not None and booking.customer_id != enforce_customer_id:
        raise ApiError(
            "You do not have permission to submit a triage request for this booking.",
            403,
        )

    if booking.status in ("COMPLETED", "CANCELLED"):
        raise ApiError(
            f"Cannot submit triage request for booking in status '{booking.status}'.",
            422,
        )

    triage = TriageRequest(
        id=str(uuid.uuid4()),
        booking_id=booking.id,
        customer_id=booking.customer_id,
        source_channel=source_channel,
        raw_message=raw_message.strip(),
        parsed_intent=None,
        proposed_patch=None,
        conflict_free=None,
        conflict_detail=None,
        confidence_score=None,
        parser_mode=None,
        status="QUEUED_FOR_AI",
        resolved_at=None,
        created_at=utcnow_naive(),
    )
    db.session.add(triage)
    db.session.commit()

    from app.tasks import analyze_triage_exception

    analyze_triage_exception.delay(triage.id)
    return load_triage_request(triage.id)


def analyze_triage_by_id(triage_id: str) -> TriageRequest | None:
    triage = db.session.scalars(
        select(TriageRequest).where(TriageRequest.id == triage_id).with_for_update()
    ).first()
    if triage is None:
        return None

    booking = db.session.scalars(
        select(Booking)
        .where(Booking.id == triage.booking_id)
        .options(selectinload(Booking.items).selectinload(BookingItem.asset))
    ).first()
    if booking is None:
        return None

    catalog_assets = list(db.session.scalars(select(Asset).order_by(Asset.id.asc())).all())
    api_key = current_app.config.get("GEMINI_API_KEY", "")
    model_name = current_app.config.get("GEMINI_MODEL", "gemini-2.5-flash")

    parsed = parse_triage_message(
        raw_message=triage.raw_message,
        booking=booking,
        catalog_assets=catalog_assets,
        gemini_api_key=api_key,
        gemini_model=model_name,
    )

    conflict_free: bool = True
    conflict_detail: str | None = None

    if parsed.conflict_free is False:
        conflict_free = False
        conflict_detail = parsed.conflict_detail
    elif parsed.parsed_intent == "EXTEND_DATES":
        raw_new_end = parsed.proposed_patch.get("newEndDate")
        if isinstance(raw_new_end, str):
            new_end_date = date.fromisoformat(raw_new_end)
            conflicts: list[str] = []
            for item in booking.items:
                c = find_asset_conflict(
                    item.asset,
                    booking.start_date,
                    new_end_date,
                    exclude_booking_id=booking.id,
                )
                if c:
                    conflicts.append(c)
            if conflicts:
                conflict_free = False
                conflict_detail = " ".join(conflicts)[:512]
    elif parsed.parsed_intent == "ADD_ASSET":
        add_asset_id = parsed.proposed_patch.get("addAssetId")
        existing_asset_ids = {item.asset_id for item in booking.items}
        if add_asset_id in existing_asset_ids:
            conflict_free = False
            tag = parsed.proposed_patch.get("addAssetTag") or str(add_asset_id)
            conflict_detail = f"Asset {tag} is already attached to booking {booking.booking_ref}."
        else:
            target_asset = next((a for a in catalog_assets if a.id == add_asset_id), None)
            if target_asset is None:
                conflict_free = False
                conflict_detail = f"Requested asset ID {add_asset_id} was not found."
            else:
                c = find_asset_conflict(
                    target_asset,
                    booking.start_date,
                    booking.end_date,
                    exclude_booking_id=booking.id,
                )
                if c:
                    conflict_free = False
                    conflict_detail = c[:512]

    triage.parsed_intent = parsed.parsed_intent
    triage.proposed_patch = parsed.proposed_patch
    triage.conflict_free = conflict_free
    triage.conflict_detail = conflict_detail
    triage.confidence_score = Decimal(f"{parsed.confidence_score:.3f}")
    triage.parser_mode = parsed.parser_mode
    triage.status = "AWAITING_APPROVAL"
    db.session.commit()
    return load_triage_request(triage.id)


def decide_triage(
    triage_id: str,
    payload: dict,
) -> tuple[str, TriageRequest, Booking | None]:
    decision = payload.get("decision")
    if decision not in ("APPROVE", "REJECT"):
        raise ApiError("Field 'decision' must be 'APPROVE' or 'REJECT'.", 400)

    # Canonical lock order: triage_requests -> bookings -> sorted assets union
    triage = db.session.scalars(
        select(TriageRequest).where(TriageRequest.id == triage_id).with_for_update()
    ).first()
    if triage is None:
        raise ApiError(f"Triage request '{triage_id}' not found.", 404)

    if triage.status != "AWAITING_APPROVAL":
        db.session.rollback()
        raise ApiError(
            f"Triage request is in status '{triage.status}', expected 'AWAITING_APPROVAL'.",
            409,
        )

    now = utcnow_naive()
    if decision == "REJECT":
        triage.status = "REJECTED"
        triage.resolved_at = now
        db.session.commit()
        return "REJECT", load_triage_request(triage.id), None

    booking = db.session.scalars(
        select(Booking).where(Booking.id == triage.booking_id).with_for_update()
    ).first()
    if booking is None:
        db.session.rollback()
        raise ApiError(f"Parent booking '{triage.booking_id}' not found.", 404)

    if booking.status in ("COMPLETED", "CANCELLED"):
        db.session.rollback()
        raise ApiError(
            f"Cannot apply triage patch to booking in status '{booking.status}'.",
            422,
        )

    override_patch = payload.get("overridePatch")
    if override_patch is not None:
        if not isinstance(override_patch, dict):
            db.session.rollback()
            raise ApiError("Field 'overridePatch' must be a JSON object.", 400)
        effective_patch = dict(override_patch)
    else:
        if triage.conflict_free is False:
            db.session.rollback()
            raise ApiError(
                triage.conflict_detail or "Cannot approve triage item with unresolved conflict",
                409,
            )
        if triage.parsed_intent == "MANUAL_REVIEW":
            db.session.rollback()
            raise ApiError(
                "Manual review triage items require an overridePatch to approve",
                422,
            )
        if isinstance(triage.proposed_patch, dict):
            effective_patch = dict(triage.proposed_patch)
        else:
            db.session.rollback()
            raise ApiError("No proposed patch available to approve.", 400)

    # Validate patch fields before locking/mutating
    new_end_date: date | None = None
    if effective_patch.get("newEndDate") is not None:
        try:
            new_end_date = parse_iso_date(effective_patch.get("newEndDate"), "newEndDate")
        except ApiError:
            db.session.rollback()
            raise
        if new_end_date < booking.start_date:
            db.session.rollback()
            raise ApiError(
                f"'newEndDate' ({new_end_date.isoformat()}) cannot be before booking startDate ({booking.start_date.isoformat()}).",
                400,
            )

    new_dispatch_slot = effective_patch.get("newDispatchSlot")
    if new_dispatch_slot is not None:
        if not isinstance(new_dispatch_slot, str) or new_dispatch_slot not in SLOT_WINDOW_ENUM:
            db.session.rollback()
            raise ApiError(
                f"Invalid 'newDispatchSlot': must be one of {', '.join(SLOT_WINDOW_ENUM)}.",
                400,
            )

    new_return_slot = effective_patch.get("newReturnSlot")
    if new_return_slot is not None:
        if not isinstance(new_return_slot, str) or new_return_slot not in SLOT_WINDOW_ENUM:
            db.session.rollback()
            raise ApiError(
                f"Invalid 'newReturnSlot': must be one of {', '.join(SLOT_WINDOW_ENUM)}.",
                400,
            )

    add_asset_id = effective_patch.get("addAssetId")
    if add_asset_id is not None:
        if isinstance(add_asset_id, bool) or not isinstance(add_asset_id, int) or add_asset_id <= 0:
            db.session.rollback()
            raise ApiError("Field 'addAssetId' must be a positive integer.", 400)

    items = list(
        db.session.scalars(
            select(BookingItem)
            .where(BookingItem.booking_id == booking.id)
            .order_by(BookingItem.id.asc())
            .with_for_update()
        ).all()
    )
    existing_asset_ids = {item.asset_id for item in items}

    lock_asset_ids = set(existing_asset_ids)
    if add_asset_id is not None:
        lock_asset_ids.add(add_asset_id)

    sorted_lock_ids = sorted(lock_asset_ids)
    assets_by_id: dict[int, Asset] = {}
    if sorted_lock_ids:
        locked_assets = list(
            db.session.scalars(
                select(Asset)
                .where(Asset.id.in_(sorted_lock_ids))
                .order_by(Asset.id.asc())
                .with_for_update()
            ).all()
        )
        assets_by_id = {a.id: a for a in locked_assets}

    effective_end_date = new_end_date if new_end_date is not None else booking.end_date

    # Validate addAssetId existence, uniqueness, and availability
    added_asset: Asset | None = None
    if add_asset_id is not None:
        added_asset = assets_by_id.get(add_asset_id)
        if added_asset is None:
            db.session.rollback()
            raise ApiError(f"Asset {add_asset_id} not found.", 404)
        if add_asset_id in existing_asset_ids:
            db.session.rollback()
            raise ApiError(
                f"Asset {added_asset.asset_tag} is already included on booking {booking.booking_ref}.",
                409,
            )
        conflict = find_asset_conflict(
            added_asset,
            booking.start_date,
            effective_end_date,
            exclude_booking_id=booking.id,
        )
        if conflict is not None:
            db.session.rollback()
            raise ApiError(conflict, 409)

    # Validate date extension across all existing items
    if new_end_date is not None and new_end_date > booking.end_date:
        conflicts: list[str] = []
        for aid in sorted(existing_asset_ids):
            asset = assets_by_id[aid]
            c = find_asset_conflict(
                asset,
                booking.start_date,
                new_end_date,
                exclude_booking_id=booking.id,
            )
            if c:
                conflicts.append(c)
        if conflicts:
            db.session.rollback()
            raise ApiError(" ".join(conflicts), 409)

    # Apply mutations
    if new_end_date is not None:
        booking.end_date = new_end_date
    if new_dispatch_slot is not None:
        booking.dispatch_slot = new_dispatch_slot
    if new_return_slot is not None:
        booking.return_slot = new_return_slot

    if added_asset is not None:
        new_item = BookingItem(
            booking_id=booking.id,
            asset_id=added_asset.id,
            quoted_daily_rate_eur=added_asset.daily_rate_eur,
            inspection_grade="PENDING",
            inspection_notes=None,
        )
        db.session.add(new_item)
        items.append(new_item)
        effective_patch["addAssetTag"] = added_asset.asset_tag
        if booking.status in ("DISPATCHED", "ACTIVE_ON_SITE", "RETURN_SCHEDULED"):
            added_asset.condition_status = "OUT_ON_RENTAL"
            added_asset.updated_at = now

    raw_fault_tag = effective_patch.get("faultAssetTag")
    fault_tag = (
        raw_fault_tag.strip().upper()
        if isinstance(raw_fault_tag, str) and raw_fault_tag.strip()
        else None
    )
    if triage.parsed_intent == "REPORT_FAULT" or fault_tag is not None:
        raw_summary = effective_patch.get("summary")
        summary_or_raw = (
            triage.raw_message.strip()
            if payload.get("overridePatch") is None and triage.raw_message.strip()
            else (
                raw_summary.strip()
                if isinstance(raw_summary, str) and raw_summary.strip()
                else triage.raw_message.strip()
            )
        )
        fault_note = f"[FAULT {fault_tag or 'EQUIPMENT'}] {summary_or_raw}".strip()
        booking.notes = f"{booking.notes}\n{fault_note}" if booking.notes else fault_note
        if fault_tag is not None:
            for item in items:
                item_asset = assets_by_id.get(item.asset_id)
                if item_asset is not None and item_asset.asset_tag.upper() == fault_tag:
                    merged_item_note = (
                        f"{item.inspection_notes}\n{fault_note}"
                        if item.inspection_notes
                        else fault_note
                    )
                    item.inspection_notes = merged_item_note[:512]

    effective_rental_days = (booking.end_date - booking.start_date).days + 1
    new_total = sum(
        (Decimal(str(item.quoted_daily_rate_eur)) * effective_rental_days for item in items),
        Decimal("0.00"),
    )
    booking.total_amount_eur = new_total
    booking.hubspot_sync_status = "PENDING"
    booking.updated_at = now

    triage.proposed_patch = effective_patch
    triage.conflict_free = True
    triage.conflict_detail = None
    triage.status = "APPROVED_APPLIED"
    triage.resolved_at = now

    db.session.commit()

    from app.tasks import sync_booking_to_hubspot, sync_dispatch_slot

    sync_booking_to_hubspot.delay(booking.id, "TRIAGE_PATCH_APPLIED")
    sync_dispatch_slot.delay(booking.id)

    return "APPROVE", load_triage_request(triage.id), load_booking_detail(booking.id)
