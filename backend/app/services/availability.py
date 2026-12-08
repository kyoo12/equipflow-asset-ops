from datetime import date

from sqlalchemy import select

from app.extensions import db
from app.models import Asset, Booking, BookingItem

ACTIVE_BOOKING_STATUSES = (
    "RESERVED",
    "DISPATCHED",
    "ACTIVE_ON_SITE",
    "RETURN_SCHEDULED",
    "IN_INSPECTION",
)


def find_asset_conflict(
    asset: Asset,
    start_date: date,
    end_date: date,
    exclude_booking_id: str | None = None,
) -> str | None:
    if asset.condition_status == "MAINTENANCE_HOLD":
        note = f" ({asset.maintenance_note})" if asset.maintenance_note else ""
        return f"Asset {asset.asset_tag} is on MAINTENANCE_HOLD{note}."

    stmt = (
        select(Booking.booking_ref, Booking.start_date, Booking.end_date)
        .with_hint(
            Booking,
            "FORCE INDEX (idx_bookings_status_dates)",
            dialect_name="mysql",
        )
        .join(BookingItem, BookingItem.booking_id == Booking.id)
        .where(
            BookingItem.asset_id == asset.id,
            Booking.status.in_(ACTIVE_BOOKING_STATUSES),
            Booking.start_date <= end_date,
            Booking.end_date >= start_date,
        )
    )
    if exclude_booking_id is not None:
        stmt = stmt.where(Booking.id != exclude_booking_id)

    conflict = db.session.execute(stmt.limit(1)).first()
    if conflict is not None:
        return (
            f"Asset {asset.asset_tag} overlaps with booking {conflict.booking_ref} "
            f"({conflict.start_date.isoformat()} to {conflict.end_date.isoformat()})."
        )
    return None


def is_asset_available(
    asset: Asset,
    start_date: date,
    end_date: date,
    exclude_booking_id: str | None = None,
) -> bool:
    return find_asset_conflict(asset, start_date, end_date, exclude_booking_id) is None


def get_overlapping_asset_ids(
    asset_ids: list[int],
    start_date: date,
    end_date: date,
    exclude_booking_id: str | None = None,
) -> set[int]:
    if not asset_ids:
        return set()
    stmt = (
        select(BookingItem.asset_id)
        .join(Booking, Booking.id == BookingItem.booking_id)
        .where(
            BookingItem.asset_id.in_(asset_ids),
            Booking.status.in_(ACTIVE_BOOKING_STATUSES),
            Booking.start_date <= end_date,
            Booking.end_date >= start_date,
        )
    )
    if exclude_booking_id is not None:
        stmt = stmt.where(Booking.id != exclude_booking_id)
    return set(db.session.scalars(stmt).all())
