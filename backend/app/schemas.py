from datetime import date, datetime
from decimal import Decimal
from typing import Any

from app.models import (
    Asset,
    Booking,
    BookingItem,
    Customer,
    IntegrationSyncLog,
    TriageRequest,
)


def fmt_iso_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.isoformat(timespec="milliseconds") + "Z"


def fmt_date(d: date) -> str:
    return d.isoformat()


def fmt_money(val: Decimal | float | int) -> float:
    return round(float(val), 2)


def fmt_confidence(val: Decimal | float | int | None) -> float | None:
    if val is None:
        return None
    return round(float(val), 3)


def serialize_customer(customer: Customer) -> dict[str, Any]:
    return {
        "id": customer.id,
        "companyName": customer.company_name,
        "contactName": customer.contact_name,
        "contactEmail": customer.contact_email,
        "countryCode": customer.country_code,
        "vatNumber": customer.vat_number,
        "hubspotContactId": customer.hubspot_contact_id,
        "hubspotDealId": customer.hubspot_deal_id,
        "portalAccessToken": customer.portal_access_token,
        "crmSyncStatus": customer.crm_sync_status,
        "lastSyncedAt": fmt_iso_utc(customer.last_synced_at),
        "createdAt": fmt_iso_utc(customer.created_at),
    }


def serialize_asset(
    asset: Asset,
    is_available_for_range: bool | None = None,
) -> dict[str, Any]:
    dto: dict[str, Any] = {
        "id": asset.id,
        "assetTag": asset.asset_tag,
        "serialNumber": asset.serial_number,
        "skuCode": asset.sku_code,
        "name": asset.name,
        "category": asset.category,
        "dailyRateEur": fmt_money(asset.daily_rate_eur),
        "conditionStatus": asset.condition_status,
        "warehouseZone": asset.warehouse_zone,
        "maintenanceNote": asset.maintenance_note,
        "updatedAt": fmt_iso_utc(asset.updated_at),
    }
    if is_available_for_range is not None:
        dto["isAvailableForRange"] = is_available_for_range
    return dto


def serialize_booking_item(item: BookingItem) -> dict[str, Any]:
    return {
        "id": item.id,
        "bookingId": item.booking_id,
        "assetId": item.asset_id,
        "assetTag": item.asset.asset_tag,
        "assetName": item.asset.name,
        "category": item.asset.category,
        "serialNumber": item.asset.serial_number,
        "quotedDailyRateEur": fmt_money(item.quoted_daily_rate_eur),
        "inspectionGrade": item.inspection_grade,
        "inspectionNotes": item.inspection_notes,
    }


def serialize_triage_request(triage: TriageRequest) -> dict[str, Any]:
    return {
        "id": triage.id,
        "bookingId": triage.booking_id,
        "bookingRef": triage.booking.booking_ref,
        "customerId": triage.customer_id,
        "customerCompanyName": triage.customer.company_name,
        "sourceChannel": triage.source_channel,
        "rawMessage": triage.raw_message,
        "parsedIntent": triage.parsed_intent,
        "proposedPatch": triage.proposed_patch,
        "conflictFree": triage.conflict_free,
        "conflictDetail": triage.conflict_detail,
        "confidenceScore": fmt_confidence(triage.confidence_score),
        "parserMode": triage.parser_mode,
        "status": triage.status,
        "resolvedAt": fmt_iso_utc(triage.resolved_at),
        "createdAt": fmt_iso_utc(triage.created_at),
    }


def serialize_sync_log(log: IntegrationSyncLog) -> dict[str, Any]:
    return {
        "id": log.id,
        "entityType": log.entity_type,
        "entityId": log.entity_id,
        "targetSystem": log.target_system,
        "operation": log.operation,
        "celeryTaskId": log.celery_task_id,
        "status": log.status,
        "payloadSent": log.payload_sent,
        "responseReceived": log.response_received,
        "latencyMs": log.latency_ms,
        "errorMessage": log.error_message,
        "createdAt": fmt_iso_utc(log.created_at),
    }


def serialize_booking_summary(booking: Booking) -> dict[str, Any]:
    pending_triage = sum(
        1
        for t in booking.triage_requests
        if t.status in ("QUEUED_FOR_AI", "AWAITING_APPROVAL")
    )
    asset_tags = [item.asset.asset_tag for item in booking.items]
    return {
        "id": booking.id,
        "bookingRef": booking.booking_ref,
        "customerId": booking.customer_id,
        "customerCompanyName": booking.customer.company_name,
        "customerCountryCode": booking.customer.country_code,
        "hubspotDealId": booking.customer.hubspot_deal_id,
        "status": booking.status,
        "startDate": fmt_date(booking.start_date),
        "endDate": fmt_date(booking.end_date),
        "dispatchSlot": booking.dispatch_slot,
        "returnSlot": booking.return_slot,
        "siteCity": booking.site_city,
        "sitePostcode": booking.site_postcode,
        "totalAmountEur": fmt_money(booking.total_amount_eur),
        "invoiceStatus": booking.invoice_status,
        "externalInvoiceRef": booking.external_invoice_ref,
        "hubspotSyncStatus": booking.hubspot_sync_status,
        "itemCount": len(booking.items),
        "assetTags": asset_tags,
        "pendingTriageCount": pending_triage,
        "createdAt": fmt_iso_utc(booking.created_at),
        "updatedAt": fmt_iso_utc(booking.updated_at),
    }


def serialize_booking_detail(
    booking: Booking,
    sync_logs: list[IntegrationSyncLog],
) -> dict[str, Any]:
    summary = serialize_booking_summary(booking)
    ordered_triage = sorted(
        booking.triage_requests,
        key=lambda t: t.created_at,
        reverse=True,
    )
    summary.update(
        {
            "notes": booking.notes,
            "customer": serialize_customer(booking.customer),
            "items": [serialize_booking_item(item) for item in booking.items],
            "triageRequests": [serialize_triage_request(t) for t in ordered_triage],
            "syncLogs": [serialize_sync_log(log) for log in sync_logs],
        }
    )
    return summary
