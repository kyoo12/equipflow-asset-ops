import argparse
from datetime import date, datetime, time as dt_time, timedelta
from decimal import Decimal
import logging
import random
from typing import Any
import uuid

from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from app import create_app
from app.bootstrap import SEED_ASSETS, SEED_CUSTOMERS
from app.extensions import db
from app.models import (
    Asset,
    Booking,
    BookingItem,
    Customer,
    IntegrationSyncLog,
    TriageRequest,
    utcnow_naive,
)
from app.schemas import fmt_iso_utc
from app.services.availability import ACTIVE_BOOKING_STATUSES, find_asset_conflict
from app.services.triage_parser import parse_with_rules

logger = logging.getLogger(__name__)

EXTRA_CUSTOMERS: list[dict[str, Any]] = [
    {
        "company_name": "Maashaven Broadcast & Rigging B.V.",
        "contact_name": "Bram van Dijk",
        "contact_email": "planning@maashaven-rigging.nl",
        "country_code": "NL",
        "vat_number": "NL859314720B01",
        "hubspot_contact_id": "hs-cnt-nl-404",
        "hubspot_deal_id": "hs-deal-nl-5004",
        "portal_access_token": "ef_portal_nl_maashaven_2026",
        "crm_sync_status": "SYNCED",
    },
    {
        "company_name": "IsarOptik Filmtechnik GmbH",
        "contact_name": "Markus Lindner",
        "contact_email": "dispo@isaroptik-muenchen.de",
        "country_code": "DE",
        "vat_number": "DE298451603",
        "hubspot_contact_id": "hs-cnt-de-505",
        "hubspot_deal_id": "hs-deal-de-5005",
        "portal_access_token": "ef_portal_de_isaroptik_2026",
        "crm_sync_status": "SYNCED",
    },
    {
        "company_name": "Schelde Stage & Metrology NV",
        "contact_name": "Sofie Janssens",
        "contact_email": "dispatch@schelde-stage.be",
        "country_code": "BE",
        "vat_number": "BE0684512973",
        "hubspot_contact_id": "hs-cnt-be-606",
        "hubspot_deal_id": "hs-deal-be-5006",
        "portal_access_token": "ef_portal_be_schelde_2026",
        "crm_sync_status": "SYNCED",
    },
]

EXTRA_ASSETS: list[dict[str, Any]] = [
    {
        "asset_tag": "EF-OPT-003",
        "serial_number": "COOKE-A2-61048",
        "sku_code": "OPT-COOKE-ANA50",
        "name": "Cooke Anamorphic/i 50mm T2.3",
        "category": "OPTICS",
        "daily_rate_eur": Decimal("460.00"),
        "condition_status": "READY",
        "warehouse_zone": "AMS-BAY-A2",
    },
    {
        "asset_tag": "EF-LGT-003",
        "serial_number": "APUT-CS15-7315",
        "sku_code": "LGT-APU-CS15",
        "name": "Aputure Electro Storm CS15 Point-Source",
        "category": "LIGHTING",
        "daily_rate_eur": Decimal("275.00"),
        "condition_status": "READY",
        "warehouse_zone": "AMS-BAY-B1",
    },
    {
        "asset_tag": "EF-LGT-004",
        "serial_number": "CREAM-V8-3820",
        "sku_code": "LGT-CRM-VORTEX8",
        "name": "Creamsource Vortex8 IP65 Weatherproof Panel",
        "category": "LIGHTING",
        "daily_rate_eur": Decimal("215.00"),
        "condition_status": "READY",
        "warehouse_zone": "AMS-BAY-B3",
    },
    {
        "asset_tag": "EF-PWR-003",
        "serial_number": "BEBOP-CINE-9042",
        "sku_code": "PWR-BEB-B290C",
        "name": "Bebop Block Battery B290cine Dual 24V/14V",
        "category": "POWER",
        "daily_rate_eur": Decimal("95.00"),
        "condition_status": "READY",
        "warehouse_zone": "AMS-BAY-C2",
    },
    {
        "asset_tag": "EF-MSR-002",
        "serial_number": "FARO-FOC-5518",
        "sku_code": "MSR-FARO-S350",
        "name": "FARO Focus Premium Laser Metrology Unit",
        "category": "MEASUREMENT",
        "daily_rate_eur": Decimal("445.00"),
        "condition_status": "READY",
        "warehouse_zone": "AMS-BAY-C3",
    },
    {
        "asset_tag": "EF-RIG-002",
        "serial_number": "GFM-DOLLY-2207",
        "sku_code": "RIG-GFM-PRIMO",
        "name": "GF-Primo Studio Dolly & Precision Track Kit",
        "category": "RIGGING",
        "daily_rate_eur": Decimal("340.00"),
        "condition_status": "READY",
        "warehouse_zone": "AMS-BAY-C4",
    },
]

STUDIO_SITES: dict[str, tuple[str, str]] = {
    "ops@lichtwerk-studio.nl": ("Amsterdam", "1014 AK"),
    "disposition@kinokraft-berlin.de": ("Berlin", "10117"),
    "production@atelier-lumiere.be": ("Brussels", "1000"),
    "planning@maashaven-rigging.nl": ("Rotterdam", "3072 AP"),
    "dispo@isaroptik-muenchen.de": ("Munich", "80331"),
    "dispatch@schelde-stage.be": ("Antwerp", "2000"),
}


def _det_uuid(rng: random.Random) -> str:
    return str(uuid.UUID(int=rng.getrandbits(128), version=4))


def _dt_on(day: date, hour: int, minute: int, second: int = 0) -> datetime:
    return datetime.combine(day, dt_time(hour, minute, second))


def _upsert_customers(now: datetime) -> list[Customer]:
    ordered: list[Customer] = []
    for spec in [*SEED_CUSTOMERS, *EXTRA_CUSTOMERS]:
        existing = db.session.scalars(
            select(Customer).where(Customer.contact_email == spec["contact_email"])
        ).first()
        if existing is None:
            existing = Customer(
                **spec,
                last_synced_at=now,
                created_at=now - timedelta(days=120),
            )
            db.session.add(existing)
        else:
            existing.company_name = spec["company_name"]
            existing.contact_name = spec["contact_name"]
            existing.country_code = spec["country_code"]
            existing.vat_number = spec["vat_number"]
            existing.hubspot_contact_id = spec["hubspot_contact_id"]
            existing.hubspot_deal_id = spec["hubspot_deal_id"]
            existing.portal_access_token = spec["portal_access_token"]
            existing.crm_sync_status = "SYNCED"
            existing.last_synced_at = now
        ordered.append(existing)
    db.session.flush()
    return ordered


def _upsert_assets(now: datetime) -> dict[str, Asset]:
    canonical_zones = {
        "EF-OPT-001": "AMS-BAY-A1",
        "EF-OPT-002": "AMS-BAY-A1",
        "EF-LGT-001": "AMS-BAY-B1",
        "EF-LGT-002": "AMS-BAY-B2",
        "EF-PWR-001": "AMS-BAY-C1",
        "EF-PWR-002": "AMS-BAY-C1",
        "EF-MSR-001": "AMS-BAY-C3",
        "EF-RIG-001": "AMS-BAY-C4",
    }
    by_tag: dict[str, Asset] = {}
    for spec in [*SEED_ASSETS, *EXTRA_ASSETS]:
        existing = db.session.scalars(
            select(Asset).where(Asset.asset_tag == spec["asset_tag"])
        ).first()
        zone = canonical_zones.get(spec["asset_tag"], spec["warehouse_zone"])
        if existing is None:
            existing = Asset(
                asset_tag=spec["asset_tag"],
                serial_number=spec["serial_number"],
                sku_code=spec["sku_code"],
                name=spec["name"],
                category=spec["category"],
                daily_rate_eur=spec["daily_rate_eur"],
                condition_status="READY",
                warehouse_zone=zone,
                maintenance_note=None,
                updated_at=now,
            )
            db.session.add(existing)
        else:
            existing.serial_number = spec["serial_number"]
            existing.sku_code = spec["sku_code"]
            existing.name = spec["name"]
            existing.category = spec["category"]
            existing.daily_rate_eur = spec["daily_rate_eur"]
            existing.condition_status = "READY"
            existing.warehouse_zone = zone
            existing.maintenance_note = None
            existing.updated_at = now
        by_tag[spec["asset_tag"]] = existing
    db.session.flush()
    return by_tag


def _build_historical_specs(today: date) -> list[dict[str, Any]]:
    """25 COMPLETED + 2 CANCELLED non-overlapping bookings across [today - 90d, today - 2d]."""
    asset_lanes: list[list[str]] = [
        ["EF-OPT-001", "EF-LGT-001"],
        ["EF-OPT-002", "EF-PWR-001"],
        ["EF-LGT-002", "EF-PWR-002"],
        ["EF-MSR-001"],
        ["EF-RIG-001", "EF-PWR-003"],
        ["EF-OPT-003", "EF-LGT-003"],
        ["EF-LGT-004", "EF-MSR-002"],
    ]
    slots = ("MORNING_08_12", "AFTERNOON_12_16", "EVENING_16_20")
    specs: list[dict[str, Any]] = []

    # 26 historical windows across 4 waves (days -90..-70, -68..-49, -47..-28, -26..-8)
    wave_offsets = [-89, -67, -45, -24]
    seq_idx = 0
    for wave_idx, base_offset in enumerate(wave_offsets):
        lane_count = 7 if wave_idx < 3 else 5  # 7 + 7 + 7 + 5 = 26 bookings
        for lane_idx in range(lane_count):
            seq_idx += 1
            start_offset = base_offset + (lane_idx * 2)
            duration = 3 + ((seq_idx + lane_idx) % 3)  # 3..5 days
            b_start = today + timedelta(days=start_offset)
            b_end = b_start + timedelta(days=duration - 1)
            is_cancelled = seq_idx in (10, 21)
            specs.append(
                {
                    "ref_num": 1000 + seq_idx,
                    "studio_idx": (seq_idx - 1) % 6,
                    "tags": asset_lanes[lane_idx],
                    "start_date": b_start,
                    "end_date": b_end,
                    "status": "CANCELLED" if is_cancelled else "COMPLETED",
                    "dispatch_slot": slots[seq_idx % 3],
                    "return_slot": slots[(seq_idx + 1) % 3],
                    "invoice_status": (
                        "UNBILLED"
                        if is_cancelled
                        else ("PAID" if seq_idx <= 20 else "INVOICED")
                    ),
                    "hubspot_sync_status": "SYNCED",
                    "damage_hold_tag": None,
                    "notes": (
                        "Client postponed studio principal photography due to talent schedule shift."
                        if is_cancelled
                        else "Completed EU technical production package; QC bench cleared."
                    ),
                    "created_at": _dt_on(
                        b_start - timedelta(days=3), 9 + (seq_idx % 8), 15 + (seq_idx % 40)
                    ),
                }
            )

    # 27th historical booking (25th COMPLETED): recent return leaving EF-RIG-002 on MAINTENANCE_HOLD
    specs.append(
        {
            "ref_num": 1027,
            "studio_idx": 1,  # KinoKraft Berlin
            "tags": ["EF-RIG-002", "EF-PWR-003"],
            "start_date": today - timedelta(days=6),
            "end_date": today - timedelta(days=2),
            "status": "COMPLETED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "EVENING_16_20",
            "invoice_status": "INVOICED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": "EF-RIG-002",
            "notes": "Post-return bench QC flagged Mitchell mount collar play on EF-RIG-002.",
            "created_at": _dt_on(today - timedelta(days=1), 16, 40),
        }
    )
    return specs


def _build_live_and_upcoming_specs(today: date, now: datetime) -> list[dict[str, Any]]:
    """
    13 operational bookings (5 active today, 2 returning, 6 upcoming RESERVED).
    Timestamps ordered so the top of BookingsBoardTab showcases multi-stage operational density.
    """
    base_ts = now - timedelta(hours=18)
    return [
        # 5 Active rentals spanning today (6 units OUT_ON_RENTAL)
        {
            "ref_num": 1028,
            "studio_idx": 0,  # Lichtwerk Amsterdam (NL)
            "tags": ["EF-OPT-001"],
            "start_date": today - timedelta(days=2),
            "end_date": today + timedelta(days=2),
            "status": "ACTIVE_ON_SITE",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Stage A commercial anamorphic/prime shoot — Haarlem & Houthavens.",
            "created_at": base_ts + timedelta(hours=16, minutes=20),
        },
        {
            "ref_num": 1029,
            "studio_idx": 1,  # KinoKraft Berlin (DE)
            "tags": ["EF-OPT-002", "EF-LGT-001"],
            "start_date": today - timedelta(days=3),
            "end_date": today + timedelta(days=1),
            "status": "ACTIVE_ON_SITE",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "AFTERNOON_12_16",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Babelsberg soundstage lighting & prime package.",
            "created_at": base_ts + timedelta(hours=13, minutes=10),
        },
        {
            "ref_num": 1030,
            "studio_idx": 2,  # Atelier Lumiere Brussels (BE)
            "tags": ["EF-PWR-001"],
            "start_date": today - timedelta(days=1),
            "end_date": today + timedelta(days=3),
            "status": "ACTIVE_ON_SITE",
            "dispatch_slot": "AFTERNOON_12_16",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Silent battery power backline for Brussels museum broadcast.",
            "created_at": base_ts + timedelta(hours=14, minutes=5),
        },
        {
            "ref_num": 1031,
            "studio_idx": 3,  # Maashaven Rotterdam (NL)
            "tags": ["EF-LGT-002"],
            "start_date": today,
            "end_date": today + timedelta(days=4),
            "status": "DISPATCHED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Port terminal night exterior wireless pixel tube rig.",
            "created_at": base_ts + timedelta(hours=15, minutes=45),
        },
        {
            "ref_num": 1032,
            "studio_idx": 4,  # IsarOptik Munich (DE)
            "tags": ["EF-MSR-001"],
            "start_date": today,
            "end_date": today + timedelta(days=3),
            "status": "DISPATCHED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "AFTERNOON_12_16",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Virtual production stage LiDAR point-cloud scan.",
            "created_at": base_ts + timedelta(hours=12, minutes=30),
        },
        # 2 Returning rentals (1 RETURN_SCHEDULED -> 7th utilized unit = 50.0%; 1 IN_INSPECTION -> 2 PENDING units)
        {
            "ref_num": 1033,
            "studio_idx": 5,  # Schelde Antwerp (BE)
            "tags": ["EF-RIG-001"],
            "start_date": today - timedelta(days=4),
            "end_date": today,
            "status": "RETURN_SCHEDULED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Courier return scheduled for AMS-BAY-C4 dock check-in.",
            "created_at": base_ts + timedelta(hours=15, minutes=10),
        },
        {
            "ref_num": 1034,
            "studio_idx": 0,  # Lichtwerk Amsterdam (NL)
            "tags": ["EF-OPT-003", "EF-LGT-003"],
            "start_date": today - timedelta(days=5),
            "end_date": today - timedelta(days=1),
            "status": "IN_INSPECTION",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "AFTERNOON_12_16",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Checked into AMS QC bench — awaiting optical collimation & ballast grade.",
            "created_at": base_ts + timedelta(hours=17, minutes=10),
        },
        # 6 Upcoming RESERVED bookings (today + 4 .. today + 19, including 1 HubSpot FAILED)
        {
            "ref_num": 1035,
            "studio_idx": 0,  # Lichtwerk Amsterdam (NL) — creates real overlap for EF-2026-1028 +4d triage!
            "tags": ["EF-OPT-001", "EF-PWR-002"],
            "start_date": today + timedelta(days=5),
            "end_date": today + timedelta(days=8),
            "status": "RESERVED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Locked prime & 63A distribution package for Schiphol hangar shoot.",
            "created_at": base_ts + timedelta(hours=16, minutes=50),
        },
        {
            "ref_num": 1036,
            "studio_idx": 1,  # KinoKraft Berlin (DE) — FAILED HubSpot sync for 1-click Resync demo
            "tags": ["EF-LGT-004", "EF-PWR-003"],
            "start_date": today + timedelta(days=6),
            "end_date": today + timedelta(days=9),
            "status": "RESERVED",
            "dispatch_slot": "AFTERNOON_12_16",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "FAILED",
            "damage_hold_tag": None,
            "notes": "Exterior rain-tower lighting kit; HubSpot deal webhook timed out on initial sync.",
            "created_at": base_ts + timedelta(hours=17, minutes=30),
        },
        {
            "ref_num": 1037,
            "studio_idx": 2,  # Atelier Lumiere Brussels (BE)
            "tags": ["EF-MSR-002"],
            "start_date": today + timedelta(days=4),
            "end_date": today + timedelta(days=7),
            "status": "RESERVED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "AFTERNOON_12_16",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Architectural heritage facade metrology survey.",
            "created_at": base_ts + timedelta(hours=11, minutes=20),
        },
        {
            "ref_num": 1038,
            "studio_idx": 3,  # Maashaven Rotterdam (NL)
            "tags": ["EF-OPT-002", "EF-LGT-001"],
            "start_date": today + timedelta(days=10),
            "end_date": today + timedelta(days=13),
            "status": "RESERVED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Maritime documentary interview & key-light package.",
            "created_at": base_ts + timedelta(hours=10, minutes=15),
        },
        {
            "ref_num": 1039,
            "studio_idx": 4,  # IsarOptik Munich (DE)
            "tags": ["EF-MSR-001", "EF-PWR-001"],
            "start_date": today + timedelta(days=12),
            "end_date": today + timedelta(days=16),
            "status": "RESERVED",
            "dispatch_slot": "AFTERNOON_12_16",
            "return_slot": "AFTERNOON_12_16",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Automotive wind-tunnel LiDAR & mobile power deployment.",
            "created_at": base_ts + timedelta(hours=9, minutes=0),
        },
        {
            "ref_num": 1040,
            "studio_idx": 5,  # Schelde Antwerp (BE)
            "tags": ["EF-LGT-002", "EF-RIG-001"],
            "start_date": today + timedelta(days=15),
            "end_date": today + timedelta(days=19),
            "status": "RESERVED",
            "dispatch_slot": "MORNING_08_12",
            "return_slot": "EVENING_16_20",
            "invoice_status": "UNBILLED",
            "hubspot_sync_status": "SYNCED",
            "damage_hold_tag": None,
            "notes": "Live arena broadcast stabilizer & wireless tube package.",
            "created_at": base_ts + timedelta(hours=8, minutes=10),
        },
    ]


def seed_90_day_history(reset: bool = False) -> dict[str, Any]:
    if not reset:
        raise ValueError("Pass --reset to clear transient rows and seed the 90-day dataset.")

    rng = random.Random(20261208)
    today = date.today()
    now = utcnow_naive()

    # 1. Clear operational tables in FK-safe order while keeping reference catalog tables intact
    db.session.execute(delete(IntegrationSyncLog))
    db.session.execute(delete(TriageRequest))
    db.session.execute(delete(BookingItem))
    db.session.execute(delete(Booking))
    db.session.flush()

    # 2. Upsert 6 EU studios + 14 serialized equipment units
    studios = _upsert_customers(now)
    assets_by_tag = _upsert_assets(now)
    all_assets = list(assets_by_tag.values())

    # 3. Insert 40 bookings (25 COMPLETED, 2 CANCELLED, 5 active, 2 returning, 6 RESERVED)
    all_specs = [*_build_historical_specs(today), *_build_live_and_upcoming_specs(today, now)]
    bookings_by_ref: dict[str, Booking] = {}

    for idx, spec in enumerate(all_specs, start=1):
        studio = studios[spec["studio_idx"]]
        site_city, site_postcode = STUDIO_SITES[studio.contact_email]
        b_start: date = spec["start_date"]
        b_end: date = spec["end_date"]
        b_status: str = spec["status"]
        booking_ref = f"EF-{today.year}-{spec['ref_num']}"
        selected_assets = [assets_by_tag[tag] for tag in spec["tags"]]

        # Enforce zero overlap on all active/upcoming bookings via production find_asset_conflict
        if b_status in ACTIVE_BOOKING_STATUSES:
            for asset in selected_assets:
                conflict = find_asset_conflict(asset, b_start, b_end)
                if conflict is not None:
                    raise RuntimeError(
                        f"Seeder integrity failure on {booking_ref} ({asset.asset_tag}): {conflict}"
                    )

        rental_days = (b_end - b_start).days + 1
        total_eur = sum(
            (Decimal(str(a.daily_rate_eur)) * rental_days for a in selected_assets),
            Decimal("0.00"),
        )
        inv_ref = (
            f"INV-EU-{today.year}-{spec['ref_num']}"
            if spec["invoice_status"] in ("INVOICED", "PAID")
            else None
        )

        booking = Booking(
            id=_det_uuid(rng),
            booking_ref=booking_ref,
            customer_id=studio.id,
            status=b_status,
            start_date=b_start,
            end_date=b_end,
            dispatch_slot=spec["dispatch_slot"],
            return_slot=spec["return_slot"],
            site_city=site_city,
            site_postcode=site_postcode,
            total_amount_eur=total_eur,
            invoice_status=spec["invoice_status"],
            external_invoice_ref=inv_ref,
            hubspot_sync_status=spec["hubspot_sync_status"],
            notes=spec["notes"],
            created_at=spec["created_at"],
            updated_at=min(now, spec["created_at"] + timedelta(hours=2)),
        )
        db.session.add(booking)
        db.session.flush()

        for item_pos, asset in enumerate(selected_assets):
            if b_status == "COMPLETED":
                if spec["damage_hold_tag"] == asset.asset_tag:
                    grade = "DAMAGE_HOLD"
                    i_notes = (
                        "Mitchell mount locking collar torque pin sheared — "
                        "routed to machine shop calibration hold."
                    )
                    asset.condition_status = "MAINTENANCE_HOLD"
                    asset.maintenance_note = i_notes
                    asset.updated_at = now - timedelta(hours=5)
                elif (idx + item_pos) % 5 == 0:
                    grade = "MINOR_WEAR"
                    i_notes = "Minor flight-case scuffing noted; optical/electrical output nominal."
                else:
                    grade = "PASS_CLEAN"
                    i_notes = "Bench QC passed within factory tolerance."
            else:
                grade = "PENDING"
                i_notes = None

            db.session.add(
                BookingItem(
                    booking_id=booking.id,
                    asset_id=asset.id,
                    quoted_daily_rate_eur=asset.daily_rate_eur,
                    inspection_grade=grade,
                    inspection_notes=i_notes,
                )
            )

        # Synchronize live physical condition_status for active & returning bookings
        if b_status in ("DISPATCHED", "ACTIVE_ON_SITE", "RETURN_SCHEDULED"):
            for asset in selected_assets:
                asset.condition_status = "OUT_ON_RENTAL"
                asset.updated_at = now - timedelta(minutes=rng.randint(15, 180))
        elif b_status == "IN_INSPECTION":
            for asset in selected_assets:
                asset.condition_status = "IN_INSPECTION"
                asset.updated_at = now - timedelta(minutes=35)

        db.session.flush()
        bookings_by_ref[booking_ref] = booking

    # 4. Build 14 triage_requests (8 APPROVED_APPLIED, 2 REJECTED, 4 live AWAITING_APPROVAL)
    historical_triage_specs: list[dict[str, Any]] = [
        {
            "ref": f"EF-{today.year}-1003",
            "channel": "CLIENT_PORTAL",
            "status": "APPROVED_APPLIED",
            "intent": "EXTEND_DATES",
            "raw": "Please extend our rental by 1 extra day for pickup exteriors.",
            "patch": {
                "newEndDate": (
                    bookings_by_ref[f"EF-{today.year}-1003"].end_date.isoformat()
                ),
                "deltaAmountEur": 425.0,
                "summary": "Extend rental by 1 day(s) (+EUR 425.00).",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.940"),
            "age_days": 81,
        },
        {
            "ref": f"EF-{today.year}-1006",
            "channel": "INBOUND_EMAIL_SIM",
            "status": "APPROVED_APPLIED",
            "intent": "RESCHEDULE_SLOT",
            "raw": "Can we move return pickup slot to 16:00-20:00 after wrap?",
            "patch": {
                "newReturnSlot": "EVENING_16_20",
                "deltaAmountEur": 0.0,
                "summary": "Reschedule return slot to EVENING_16_20.",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.910"),
            "age_days": 72,
        },
        {
            "ref": f"EF-{today.year}-1009",
            "channel": "CLIENT_PORTAL",
            "status": "APPROVED_APPLIED",
            "intent": "ADD_ASSET",
            "raw": "Please add Bebop Block Battery EF-PWR-003 to this package.",
            "patch": {
                "addAssetId": assets_by_tag["EF-PWR-003"].id,
                "addAssetTag": "EF-PWR-003",
                "deltaAmountEur": 285.0,
                "summary": "Add EF-PWR-003 (Bebop Block Battery B290cine Dual 24V/14V) for 3 day(s) (+EUR 285.00).",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.890"),
            "age_days": 63,
        },
        {
            "ref": f"EF-{today.year}-1012",
            "channel": "OPS_DESK",
            "status": "REJECTED",
            "intent": "EXTEND_DATES",
            "raw": "Extend by 5 extra days for second unit block.",
            "patch": {
                "newEndDate": (
                    bookings_by_ref[f"EF-{today.year}-1012"].end_date + timedelta(days=5)
                ).isoformat(),
                "deltaAmountEur": 2825.0,
                "summary": "Extend rental by 5 day(s) (+EUR 2825.00).",
            },
            "conflict_free": False,
            "conflict_detail": "Asset EF-OPT-002 reserved on back-to-back Berlin studio dispatch.",
            "conf": Decimal("0.940"),
            "age_days": 54,
        },
        {
            "ref": f"EF-{today.year}-1015",
            "channel": "CLIENT_PORTAL",
            "status": "APPROVED_APPLIED",
            "intent": "RESCHEDULE_SLOT",
            "raw": "Reschedule morning dispatch window to 08:00-12:00.",
            "patch": {
                "newDispatchSlot": "MORNING_08_12",
                "deltaAmountEur": 0.0,
                "summary": "Reschedule dispatch slot to MORNING_08_12.",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.910"),
            "age_days": 44,
        },
        {
            "ref": f"EF-{today.year}-1018",
            "channel": "INBOUND_EMAIL_SIM",
            "status": "APPROVED_APPLIED",
            "intent": "EXTEND_DATES",
            "raw": "We need 2 extra days on set for VFX plate capture.",
            "patch": {
                "newEndDate": (
                    bookings_by_ref[f"EF-{today.year}-1018"].end_date.isoformat()
                ),
                "deltaAmountEur": 1040.0,
                "summary": "Extend rental by 2 day(s) (+EUR 1040.00).",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.940"),
            "age_days": 33,
        },
        {
            "ref": f"EF-{today.year}-1022",
            "channel": "CLIENT_PORTAL",
            "status": "APPROVED_APPLIED",
            "intent": "RESCHEDULE_SLOT",
            "raw": "Move return pickup to afternoon 12:00-16:00 slot.",
            "patch": {
                "newReturnSlot": "AFTERNOON_12_16",
                "deltaAmountEur": 0.0,
                "summary": "Reschedule return slot to AFTERNOON_12_16.",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.910"),
            "age_days": 20,
        },
        {
            "ref": f"EF-{today.year}-1024",
            "channel": "CLIENT_PORTAL",
            "status": "REJECTED",
            "intent": "ADD_ASSET",
            "raw": "Can we add Leica BLK360 scanner EF-MSR-001 to this shoot?",
            "patch": {
                "addAssetId": assets_by_tag["EF-MSR-001"].id,
                "addAssetTag": "EF-MSR-001",
                "deltaAmountEur": 1560.0,
                "summary": "Add EF-MSR-001 (Leica BLK360 G2 LiDAR Scanner) for 3 day(s) (+EUR 1560.00).",
            },
            "conflict_free": False,
            "conflict_detail": "Asset EF-MSR-001 committed to concurrent metrology calibration booking.",
            "conf": Decimal("0.890"),
            "age_days": 14,
        },
        {
            "ref": f"EF-{today.year}-1027",
            "channel": "CLIENT_PORTAL",
            "status": "APPROVED_APPLIED",
            "intent": "REPORT_FAULT",
            "raw": "Reporting damaged Mitchell mount locking collar on EF-RIG-002 during wrap.",
            "patch": {
                "faultAssetTag": "EF-RIG-002",
                "deltaAmountEur": 0.0,
                "summary": "Flag fault report on EF-RIG-002 for technician inspection.",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.920"),
            "age_days": 2,
        },
        {
            "ref": f"EF-{today.year}-1034",
            "channel": "CLIENT_PORTAL",
            "status": "APPROVED_APPLIED",
            "intent": "RESCHEDULE_SLOT",
            "raw": "Move return pickup slot to 12:00-16:00 for Amsterdam bench check-in.",
            "patch": {
                "newReturnSlot": "AFTERNOON_12_16",
                "deltaAmountEur": 0.0,
                "summary": "Reschedule return slot to AFTERNOON_12_16.",
            },
            "conflict_free": True,
            "conflict_detail": None,
            "conf": Decimal("0.910"),
            "age_days": 1,
        },
    ]

    for h_spec in historical_triage_specs:
        b_obj = bookings_by_ref[h_spec["ref"]]
        created_ts = now - timedelta(days=h_spec["age_days"], hours=3)
        db.session.add(
            TriageRequest(
                id=_det_uuid(rng),
                booking_id=b_obj.id,
                customer_id=b_obj.customer_id,
                source_channel=h_spec["channel"],
                raw_message=h_spec["raw"],
                parsed_intent=h_spec["intent"],
                proposed_patch=h_spec["patch"],
                conflict_free=h_spec["conflict_free"],
                conflict_detail=h_spec["conflict_detail"],
                confidence_score=h_spec["conf"],
                parser_mode="deterministic-rule-parser",
                status=h_spec["status"],
                resolved_at=created_ts + timedelta(minutes=18),
                created_at=created_ts,
            )
        )

    # 4 live AWAITING_APPROVAL triage items evaluated against real parse_with_rules + find_asset_conflict
    live_triage_specs = [
        (
            f"EF-{today.year}-1032",
            "CLIENT_PORTAL",
            "Move return pickup slot to 16:00-20:00 after final LiDAR calibration pass.",
            now - timedelta(minutes=48),
        ),
        (
            f"EF-{today.year}-1031",
            "INBOUND_EMAIL_SIM",
            "Director added two night exterior pickup scenes — we need 2 extra days on set.",
            now - timedelta(minutes=34),
        ),
        (
            f"EF-{today.year}-1030",
            "CLIENT_PORTAL",
            "Please add Creamsource Vortex8 panel EF-LGT-004 to our active Brussels broadcast package.",
            now - timedelta(minutes=21),
        ),
        (
            f"EF-{today.year}-1028",
            "CLIENT_PORTAL",
            "Weather hold on Haarlem exterior shoot — please extend rental by 4 extra days.",
            now - timedelta(minutes=9),
        ),
    ]

    for ref_code, channel, raw_msg, created_ts in live_triage_specs:
        target_booking = db.session.scalars(
            select(Booking)
            .where(Booking.id == bookings_by_ref[ref_code].id)
            .options(selectinload(Booking.items).selectinload(BookingItem.asset))
        ).first()
        assert target_booking is not None

        parsed = parse_with_rules(raw_msg, target_booking, all_assets)
        conflict_free = True
        conflict_detail: str | None = None

        if parsed.parsed_intent == "EXTEND_DATES":
            new_end = date.fromisoformat(parsed.proposed_patch["newEndDate"])
            reasons = [
                c
                for item in target_booking.items
                if (
                    c := find_asset_conflict(
                        item.asset,
                        target_booking.start_date,
                        new_end,
                        exclude_booking_id=target_booking.id,
                    )
                )
            ]
            if reasons:
                conflict_free = False
                conflict_detail = " ".join(reasons)[:512]
        elif parsed.parsed_intent == "ADD_ASSET":
            add_id = parsed.proposed_patch.get("addAssetId")
            add_asset = next((a for a in all_assets if a.id == add_id), None)
            if add_asset is not None:
                c = find_asset_conflict(
                    add_asset,
                    target_booking.start_date,
                    target_booking.end_date,
                    exclude_booking_id=target_booking.id,
                )
                if c:
                    conflict_free = False
                    conflict_detail = c[:512]

        db.session.add(
            TriageRequest(
                id=_det_uuid(rng),
                booking_id=target_booking.id,
                customer_id=target_booking.customer_id,
                source_channel=channel,
                raw_message=raw_msg,
                parsed_intent=parsed.parsed_intent,
                proposed_patch=parsed.proposed_patch,
                conflict_free=conflict_free,
                conflict_detail=conflict_detail,
                confidence_score=Decimal(f"{parsed.confidence_score:.3f}"),
                parser_mode=parsed.parser_mode,
                status="AWAITING_APPROVAL",
                resolved_at=None,
                created_at=created_ts,
            )
        )

    # 5. Insert ~125 integration_sync_logs across HUBSPOT_CRM, EU_ACCOUNTING_ERP, PAYMENT_LINK, DISPATCH_PLANNER
    sync_log_count = 0
    studios_by_id = {s.id: s for s in studios}

    def _add_log(
        booking: Booking,
        entity_type: str,
        target_system: str,
        operation: str,
        status: str,
        payload_sent: dict[str, Any],
        response_received: dict[str, Any] | None,
        created_at: datetime,
        error_message: str | None = None,
    ) -> None:
        nonlocal sync_log_count
        db.session.add(
            IntegrationSyncLog(
                entity_type=entity_type,
                entity_id=booking.id,
                target_system=target_system,
                operation=operation,
                celery_task_id=_det_uuid(rng),
                status=status,
                payload_sent=payload_sent,
                response_received=response_received,
                latency_ms=rng.randint(34, 148),
                error_message=error_message,
                created_at=created_at,
            )
        )
        sync_log_count += 1

    for idx, booking in enumerate(bookings_by_ref.values(), start=1):
        studio = studios_by_id[booking.customer_id]
        b_tags = [
            assets_by_tag_id.asset_tag
            for assets_by_tag_id in [
                next(a for a in all_assets if a.id == item.asset_id)
                for item in booking.items
            ]
        ]
        t0 = booking.created_at + timedelta(seconds=2)

        # Route slot dispatch log on every non-cancelled booking (38 logs)
        if booking.status != "CANCELLED":
            _add_log(
                booking=booking,
                entity_type="ROUTE_SLOT",
                target_system="DISPATCH_PLANNER",
                operation="SYNC_ROUTE_SLOT",
                status="SYNCED",
                payload_sent={
                    "bookingId": booking.id,
                    "bookingRef": booking.booking_ref,
                    "siteCity": booking.site_city,
                    "sitePostcode": booking.site_postcode,
                    "startDate": booking.start_date.isoformat(),
                    "endDate": booking.end_date.isoformat(),
                    "dispatchSlot": booking.dispatch_slot,
                    "returnSlot": booking.return_slot,
                    "assetTags": b_tags,
                },
                response_received={
                    "ok": True,
                    "system": "DISPATCH_PLANNER",
                    "routeRef": f"RTE-{booking.booking_ref[-4:]}-{idx:02d}",
                    "scheduledAt": fmt_iso_utc(t0),
                },
                created_at=t0,
            )

        # HubSpot CRM logs
        if booking.hubspot_sync_status == "FAILED":
            # Retry + Failed pair on EF-2026-1036 for manual Resync inspection
            for attempt_idx, st in enumerate(("RETRYING", "FAILED"), start=1):
                ts_attempt = t0 + timedelta(seconds=attempt_idx * 4)
                _add_log(
                    booking=booking,
                    entity_type="BOOKING",
                    target_system="HUBSPOT_CRM",
                    operation="BOOKING_CREATED",
                    status=st,
                    payload_sent={
                        "bookingId": booking.id,
                        "bookingRef": booking.booking_ref,
                        "hubspotContactId": studio.hubspot_contact_id,
                        "hubspotDealId": studio.hubspot_deal_id,
                        "status": booking.status,
                        "totalAmountEur": float(booking.total_amount_eur),
                    },
                    response_received={"statusCode": 503, "system": "HUBSPOT_CRM"},
                    created_at=ts_attempt,
                    error_message="HTTP 503 upstream HubSpot deal pipeline gateway timeout",
                )
        else:
            _add_log(
                booking=booking,
                entity_type="BOOKING",
                target_system="HUBSPOT_CRM",
                operation="BOOKING_CREATED",
                status="SYNCED",
                payload_sent={
                    "bookingId": booking.id,
                    "bookingRef": booking.booking_ref,
                    "hubspotContactId": studio.hubspot_contact_id,
                    "hubspotDealId": studio.hubspot_deal_id,
                    "status": "RESERVED",
                    "totalAmountEur": float(booking.total_amount_eur),
                },
                response_received={
                    "ok": True,
                    "system": "HUBSPOT_CRM",
                    "externalDealId": studio.hubspot_deal_id,
                    "syncedAt": fmt_iso_utc(t0 + timedelta(seconds=1)),
                },
                created_at=t0 + timedelta(seconds=1),
            )

            if booking.status in ("DISPATCHED", "ACTIVE_ON_SITE", "RETURN_SCHEDULED", "IN_INSPECTION") or (
                booking.status in ("COMPLETED", "CANCELLED") and idx <= 11
            ):
                t_state = min(now - timedelta(minutes=5), t0 + timedelta(hours=3))
                _add_log(
                    booking=booking,
                    entity_type="BOOKING",
                    target_system="HUBSPOT_CRM",
                    operation=f"STATUS_{booking.status}",
                    status="SYNCED",
                    payload_sent={
                        "bookingId": booking.id,
                        "bookingRef": booking.booking_ref,
                        "hubspotDealId": studio.hubspot_deal_id,
                        "status": booking.status,
                        "totalAmountEur": float(booking.total_amount_eur),
                    },
                    response_received={
                        "ok": True,
                        "system": "HUBSPOT_CRM",
                        "externalDealId": studio.hubspot_deal_id,
                        "syncedAt": fmt_iso_utc(t_state),
                    },
                    created_at=t_state,
                )

        # EU Accounting ERP + SEPA Payment Link logs on COMPLETED bookings (25 ERP + 20 Payment = 45 logs -> 125 total)
        if booking.status == "COMPLETED":
            t_inv = min(now - timedelta(minutes=3), _dt_on(booking.end_date, 18, 20))
            pay_url = f"https://pay.equipflow.eu/inv/{booking.booking_ref.lower()}"
            _add_log(
                booking=booking,
                entity_type="INVOICE",
                target_system="EU_ACCOUNTING_ERP",
                operation="ISSUE_DRAFT_INVOICE",
                status="SYNCED",
                payload_sent={
                    "bookingId": booking.id,
                    "bookingRef": booking.booking_ref,
                    "vatNumber": studio.vat_number,
                    "countryCode": studio.country_code,
                    "totalAmountEur": float(booking.total_amount_eur),
                },
                response_received={
                    "ok": True,
                    "system": "EU_ACCOUNTING_ERP",
                    "invoiceRef": booking.external_invoice_ref,
                    "paymentLink": pay_url,
                    "issuedAt": fmt_iso_utc(t_inv),
                },
                created_at=t_inv,
            )
            if idx <= 9:
                _add_log(
                    booking=booking,
                    entity_type="INVOICE",
                    target_system="PAYMENT_LINK",
                    operation="CREATE_PAYMENT_LINK",
                    status="SYNCED",
                    payload_sent={
                        "bookingId": booking.id,
                        "invoiceRef": booking.external_invoice_ref,
                        "amountEur": float(booking.total_amount_eur),
                    },
                    response_received={
                        "ok": True,
                        "system": "PAYMENT_LINK",
                        "paymentLink": pay_url,
                    },
                    created_at=t_inv + timedelta(seconds=1),
                )

    db.session.commit()

    summary = {
        "customers": len(studios),
        "assets": len(all_assets),
        "bookings": len(bookings_by_ref),
        "triageRequests": len(historical_triage_specs) + len(live_triage_specs),
        "syncLogs": sync_log_count,
    }
    logger.info("Seeded 90-day EquipFlow operational dataset: %s", summary)
    return summary


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(
        description="Seed deterministic 90-day European B2B rental history into EquipFlow."
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Clear existing bookings, triage items, and sync logs before seeding 90-day history.",
    )
    args = parser.parse_args()
    if not args.reset:
        parser.error("The --reset flag is required to execute historical seeding.")

    app = create_app()
    with app.app_context():
        result = seed_90_day_history(reset=True)
        print(f"SEED_HISTORY_OK {result}")


if __name__ == "__main__":
    main()
