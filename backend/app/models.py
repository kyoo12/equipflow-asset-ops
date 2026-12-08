from datetime import datetime, timezone
from decimal import Decimal
import uuid

from sqlalchemy import (
    Boolean,
    CHAR,
    Date,
    Enum,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import BIGINT, DATETIME
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.extensions import db


def utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


CRM_SYNC_STATUS_ENUM = ("SYNCED", "PENDING_SYNC", "SYNC_ERROR")
ASSET_CATEGORY_ENUM = ("OPTICS", "LIGHTING", "POWER", "MEASUREMENT", "RIGGING")
ASSET_CONDITION_STATUS_ENUM = ("READY", "OUT_ON_RENTAL", "IN_INSPECTION", "MAINTENANCE_HOLD")
BOOKING_STATUS_ENUM = (
    "RESERVED",
    "DISPATCHED",
    "ACTIVE_ON_SITE",
    "RETURN_SCHEDULED",
    "IN_INSPECTION",
    "COMPLETED",
    "CANCELLED",
)
SLOT_WINDOW_ENUM = ("MORNING_08_12", "AFTERNOON_12_16", "EVENING_16_20")
INVOICE_STATUS_ENUM = ("UNBILLED", "DRAFT_QUEUED", "INVOICED", "PAID", "SYNC_FAILED")
HUBSPOT_SYNC_STATUS_ENUM = ("PENDING", "SYNCED", "FAILED")
INSPECTION_GRADE_ENUM = ("PENDING", "PASS_CLEAN", "MINOR_WEAR", "DAMAGE_HOLD")
TRIAGE_SOURCE_CHANNEL_ENUM = ("CLIENT_PORTAL", "INBOUND_EMAIL_SIM", "OPS_DESK")
TRIAGE_INTENT_ENUM = (
    "EXTEND_DATES",
    "RESCHEDULE_SLOT",
    "ADD_ASSET",
    "REPORT_FAULT",
    "MANUAL_REVIEW",
)
TRIAGE_STATUS_ENUM = ("QUEUED_FOR_AI", "AWAITING_APPROVAL", "APPROVED_APPLIED", "REJECTED")
SYNC_ENTITY_TYPE_ENUM = ("BOOKING", "CUSTOMER", "INVOICE", "ROUTE_SLOT")
SYNC_TARGET_SYSTEM_ENUM = (
    "HUBSPOT_CRM",
    "EU_ACCOUNTING_ERP",
    "PAYMENT_LINK",
    "DISPATCH_PLANNER",
)
SYNC_LOG_STATUS_ENUM = ("PENDING", "SYNCED", "RETRYING", "FAILED")


class Customer(db.Model):
    __tablename__ = "customers"
    __table_args__ = {
        "mysql_engine": "InnoDB",
        "mysql_charset": "utf8mb4",
        "mysql_collate": "utf8mb4_unicode_ci",
    }

    id: Mapped[int] = mapped_column(BIGINT(unsigned=True), primary_key=True, autoincrement=True)
    company_name: Mapped[str] = mapped_column(String(160), nullable=False)
    contact_name: Mapped[str] = mapped_column(String(120), nullable=False)
    contact_email: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    country_code: Mapped[str] = mapped_column(CHAR(2), nullable=False)
    vat_number: Mapped[str] = mapped_column(String(32), nullable=False)
    hubspot_contact_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    hubspot_deal_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    portal_access_token: Mapped[str] = mapped_column(
        String(64, collation="utf8mb4_bin"), unique=True, nullable=False
    )
    crm_sync_status: Mapped[str] = mapped_column(
        Enum(*CRM_SYNC_STATUS_ENUM, name="crm_sync_status_enum"),
        nullable=False,
        default="SYNCED",
    )
    last_synced_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=3), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DATETIME(fsp=3), nullable=False, default=utcnow_naive
    )

    bookings: Mapped[list["Booking"]] = relationship("Booking", back_populates="customer")
    triage_requests: Mapped[list["TriageRequest"]] = relationship(
        "TriageRequest", back_populates="customer"
    )


class Asset(db.Model):
    __tablename__ = "assets"
    __table_args__ = (
        Index("idx_assets_category_status", "category", "condition_status"),
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_unicode_ci",
        },
    )

    id: Mapped[int] = mapped_column(BIGINT(unsigned=True), primary_key=True, autoincrement=True)
    asset_tag: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    serial_number: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    sku_code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    category: Mapped[str] = mapped_column(
        Enum(*ASSET_CATEGORY_ENUM, name="asset_category_enum"),
        nullable=False,
    )
    daily_rate_eur: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    condition_status: Mapped[str] = mapped_column(
        Enum(*ASSET_CONDITION_STATUS_ENUM, name="asset_condition_status_enum"),
        nullable=False,
        default="READY",
    )
    warehouse_zone: Mapped[str] = mapped_column(String(32), nullable=False)
    maintenance_note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DATETIME(fsp=3), nullable=False, default=utcnow_naive, onupdate=utcnow_naive
    )

    booking_items: Mapped[list["BookingItem"]] = relationship("BookingItem", back_populates="asset")


class Booking(db.Model):
    __tablename__ = "bookings"
    __table_args__ = (
        Index("idx_bookings_status_dates", "status", "start_date", "end_date"),
        Index("idx_bookings_customer_created", "customer_id", "created_at"),
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_unicode_ci",
        },
    )

    id: Mapped[str] = mapped_column(
        CHAR(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    booking_ref: Mapped[str] = mapped_column(String(24), unique=True, nullable=False)
    customer_id: Mapped[int] = mapped_column(
        BIGINT(unsigned=True), ForeignKey("customers.id"), nullable=False
    )
    status: Mapped[str] = mapped_column(
        Enum(*BOOKING_STATUS_ENUM, name="booking_status_enum"),
        nullable=False,
        default="RESERVED",
    )
    start_date: Mapped[datetime.date] = mapped_column(Date, nullable=False)
    end_date: Mapped[datetime.date] = mapped_column(Date, nullable=False)
    dispatch_slot: Mapped[str] = mapped_column(
        Enum(*SLOT_WINDOW_ENUM, name="dispatch_slot_enum"),
        nullable=False,
    )
    return_slot: Mapped[str] = mapped_column(
        Enum(*SLOT_WINDOW_ENUM, name="return_slot_enum"),
        nullable=False,
    )
    site_city: Mapped[str] = mapped_column(String(120), nullable=False)
    site_postcode: Mapped[str] = mapped_column(String(24), nullable=False)
    total_amount_eur: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    invoice_status: Mapped[str] = mapped_column(
        Enum(*INVOICE_STATUS_ENUM, name="invoice_status_enum"),
        nullable=False,
        default="UNBILLED",
    )
    external_invoice_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    hubspot_sync_status: Mapped[str] = mapped_column(
        Enum(*HUBSPOT_SYNC_STATUS_ENUM, name="hubspot_sync_status_enum"),
        nullable=False,
        default="PENDING",
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DATETIME(fsp=3), nullable=False, default=utcnow_naive
    )
    updated_at: Mapped[datetime] = mapped_column(
        DATETIME(fsp=3), nullable=False, default=utcnow_naive, onupdate=utcnow_naive
    )

    customer: Mapped["Customer"] = relationship("Customer", back_populates="bookings")
    items: Mapped[list["BookingItem"]] = relationship(
        "BookingItem",
        back_populates="booking",
        cascade="all, delete-orphan",
        order_by="BookingItem.id.asc()",
    )
    triage_requests: Mapped[list["TriageRequest"]] = relationship(
        "TriageRequest",
        back_populates="booking",
        cascade="all, delete-orphan",
        order_by="TriageRequest.created_at.desc()",
    )


class BookingItem(db.Model):
    __tablename__ = "booking_items"
    __table_args__ = (
        UniqueConstraint("booking_id", "asset_id", name="uq_booking_asset"),
        Index("idx_booking_items_asset", "asset_id"),
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_unicode_ci",
        },
    )

    id: Mapped[int] = mapped_column(BIGINT(unsigned=True), primary_key=True, autoincrement=True)
    booking_id: Mapped[str] = mapped_column(
        CHAR(36), ForeignKey("bookings.id", ondelete="CASCADE"), nullable=False
    )
    asset_id: Mapped[int] = mapped_column(
        BIGINT(unsigned=True), ForeignKey("assets.id"), nullable=False
    )
    quoted_daily_rate_eur: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    inspection_grade: Mapped[str] = mapped_column(
        Enum(*INSPECTION_GRADE_ENUM, name="inspection_grade_enum"),
        nullable=False,
        default="PENDING",
    )
    inspection_notes: Mapped[str | None] = mapped_column(String(512), nullable=True)

    booking: Mapped["Booking"] = relationship("Booking", back_populates="items")
    asset: Mapped["Asset"] = relationship("Asset", back_populates="booking_items")


class TriageRequest(db.Model):
    __tablename__ = "triage_requests"
    __table_args__ = (
        Index("idx_triage_status_created", "status", "created_at"),
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_unicode_ci",
        },
    )

    id: Mapped[str] = mapped_column(
        CHAR(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    booking_id: Mapped[str] = mapped_column(
        CHAR(36), ForeignKey("bookings.id", ondelete="CASCADE"), nullable=False
    )
    customer_id: Mapped[int] = mapped_column(
        BIGINT(unsigned=True), ForeignKey("customers.id"), nullable=False
    )
    source_channel: Mapped[str] = mapped_column(
        Enum(*TRIAGE_SOURCE_CHANNEL_ENUM, name="triage_source_channel_enum"),
        nullable=False,
    )
    raw_message: Mapped[str] = mapped_column(Text, nullable=False)
    parsed_intent: Mapped[str | None] = mapped_column(
        Enum(*TRIAGE_INTENT_ENUM, name="triage_intent_enum"),
        nullable=True,
    )
    proposed_patch: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    conflict_free: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    conflict_detail: Mapped[str | None] = mapped_column(String(512), nullable=True)
    confidence_score: Mapped[Decimal | None] = mapped_column(Numeric(4, 3), nullable=True)
    parser_mode: Mapped[str | None] = mapped_column(String(48), nullable=True)
    status: Mapped[str] = mapped_column(
        Enum(*TRIAGE_STATUS_ENUM, name="triage_status_enum"),
        nullable=False,
        default="QUEUED_FOR_AI",
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DATETIME(fsp=3), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DATETIME(fsp=3), nullable=False, default=utcnow_naive
    )

    booking: Mapped["Booking"] = relationship("Booking", back_populates="triage_requests")
    customer: Mapped["Customer"] = relationship("Customer", back_populates="triage_requests")


class IntegrationSyncLog(db.Model):
    __tablename__ = "integration_sync_logs"
    __table_args__ = (
        Index("idx_sync_entity_created", "entity_type", "entity_id", "created_at"),
        Index("idx_sync_entity_id_created", "entity_id", "created_at"),
        {
            "mysql_engine": "InnoDB",
            "mysql_charset": "utf8mb4",
            "mysql_collate": "utf8mb4_unicode_ci",
        },
    )

    id: Mapped[int] = mapped_column(BIGINT(unsigned=True), primary_key=True, autoincrement=True)
    entity_type: Mapped[str] = mapped_column(
        Enum(*SYNC_ENTITY_TYPE_ENUM, name="sync_entity_type_enum"),
        nullable=False,
    )
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    target_system: Mapped[str] = mapped_column(
        Enum(*SYNC_TARGET_SYSTEM_ENUM, name="sync_target_system_enum"),
        nullable=False,
    )
    operation: Mapped[str] = mapped_column(String(120), nullable=False)
    celery_task_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(
        Enum(*SYNC_LOG_STATUS_ENUM, name="sync_log_status_enum"),
        nullable=False,
    )
    payload_sent: Mapped[dict] = mapped_column(JSON, nullable=False)
    response_received: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error_message: Mapped[str | None] = mapped_column(String(512), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DATETIME(fsp=3), nullable=False, default=utcnow_naive
    )
