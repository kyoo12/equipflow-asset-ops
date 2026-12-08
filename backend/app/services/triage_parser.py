from dataclasses import dataclass
from datetime import date, timedelta
import json
import logging
import re
from typing import Any

import requests

from app.models import Asset, Booking, SLOT_WINDOW_ENUM

logger = logging.getLogger(__name__)


@dataclass
class ParsedTriageResult:
    parsed_intent: str
    proposed_patch: dict[str, Any]
    confidence_score: float
    parser_mode: str
    conflict_free: bool | None = None
    conflict_detail: str | None = None


_ISO_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
_EXTEND_RE = re.compile(
    r"\b(?:extend|(?:extra|more|additional)\s+days?|keep\s+until|extend\s+until|until\s+\d{4}-\d{2}-\d{2}|to\s+\d{4}-\d{2}-\d{2})\b",
    re.IGNORECASE,
)
_DAYS_RE = re.compile(r"\b(\d+)\s*(?:extra|more|additional)?\s*days?\b", re.IGNORECASE)
_MORNING_SLOT_RE = re.compile(
    r"(?<!\d-)\b(?:morning|0?8(?::00)?\s*(?:[:\-–]|to)\s*12(?::00)?)\b",
    re.IGNORECASE,
)
_AFTERNOON_SLOT_RE = re.compile(
    r"(?<!\d-)\b(?:afternoon|12(?::00)?\s*(?:[:\-–]|to)\s*16(?::00)?)\b",
    re.IGNORECASE,
)
_EVENING_SLOT_RE = re.compile(
    r"(?<!\d-)\b(?:evening|16(?::00)?\s*(?:[:\-–]|to)\s*20(?::00)?)\b",
    re.IGNORECASE,
)
_SLOT_RE = re.compile(
    r"\b(?:reschedule|slot|window|morning|afternoon|evening)\b"
    r"|(?<!\d-)\b(?:0?8(?::00)?\s*(?:[:\-–]|to)\s*12(?::00)?"
    r"|12(?::00)?\s*(?:[:\-–]|to)\s*16(?::00)?"
    r"|16(?::00)?\s*(?:[:\-–]|to)\s*20(?::00)?)\b",
    re.IGNORECASE,
)
_ADD_RE = re.compile(
    r"\b(?:add\s+|include\s+|additional\s+|extra\s+unit|need\s+an?\s+|also\s+need|EF-[A-Z]{3}-\d{3}\b)",
    re.IGNORECASE,
)
_FAULT_RE = re.compile(
    r"\b(?:fault|faulty|broken|damaged|defect|defective|malfunction|not\s+working|flicker(?:ing|s)?|dead|error|issue\s+with)\b",
    re.IGNORECASE,
)
_ASSET_TAG_RE = re.compile(r"\b(EF-[A-Z]{3}-\d{3})\b", re.IGNORECASE)

_KEYWORD_MAP: list[tuple[tuple[str, ...], str]] = [
    (("skypanel", "x21"), "EF-LGT-001"),
    (("titan", "astera", "tube"), "EF-LGT-002"),
    (("ronin", "stabilizer", "gimbal", "rigging"), "EF-RIG-001"),
    (("blk360", "lidar", "scanner", "measurement"), "EF-MSR-001"),
    (("ecoflow", "delta", "battery"), "EF-PWR-001"),
    (("distro", "63a", "touring", "power"), "EF-PWR-002"),
    (("signature", "35mm", "arri"), "EF-OPT-001"),
    (("zeiss", "supreme", "85mm", "optics"), "EF-OPT-002"),
    (("lighting", "light", "led"), "EF-LGT-001"),
]


def _resolve_slot(message: str, current_slot: str) -> str:
    if _MORNING_SLOT_RE.search(message):
        return "MORNING_08_12"
    if _AFTERNOON_SLOT_RE.search(message):
        return "AFTERNOON_12_16"
    if _EVENING_SLOT_RE.search(message):
        return "EVENING_16_20"
    for candidate in SLOT_WINDOW_ENUM:
        if candidate != current_slot:
            return candidate
    return "AFTERNOON_12_16"


def _resolve_add_asset(message: str, booking: Booking, catalog_assets: list[Asset]) -> Asset | None:
    existing_ids = {item.asset_id for item in booking.items}
    by_tag = {a.asset_tag.upper(): a for a in catalog_assets}
    by_sku = {a.sku_code.upper(): a for a in catalog_assets}

    tag_match = _ASSET_TAG_RE.search(message)
    if tag_match:
        tag = tag_match.group(1).upper()
        if tag in by_tag:
            return by_tag[tag]

    lower = message.lower()
    for sku, asset in by_sku.items():
        if re.search(rf"\b{re.escape(sku.lower())}\b", lower):
            return asset

    for keywords, preferred_tag in _KEYWORD_MAP:
        if any(re.search(rf"\b{re.escape(kw)}\b", lower) for kw in keywords):
            candidate = by_tag.get(preferred_tag)
            if candidate is not None and candidate.id not in existing_ids:
                return candidate
            # If preferred asset of that category is already on the booking, pick another in same category
            if candidate is not None:
                for alt in catalog_assets:
                    if alt.category == candidate.category and alt.id not in existing_ids:
                        return alt
                return candidate

    return None


def _resolve_fault_asset_tag(message: str, booking: Booking) -> str | None:
    tag_match = _ASSET_TAG_RE.search(message)
    if tag_match:
        return tag_match.group(1).upper()

    lower = message.lower()
    for item in booking.items:
        asset = item.asset
        if (
            asset.asset_tag.lower() in lower
            or asset.serial_number.lower() in lower
            or asset.sku_code.lower() in lower
            or any(
                part.lower() in lower
                for part in asset.name.split()
                if len(part) >= 4
            )
        ):
            return asset.asset_tag

    if booking.items:
        return booking.items[0].asset.asset_tag
    return None


def parse_with_rules(
    raw_message: str,
    booking: Booking,
    catalog_assets: list[Asset],
) -> ParsedTriageResult:
    msg = raw_message.strip()

    # 1. REPORT_FAULT
    if _FAULT_RE.search(msg):
        fault_tag = _resolve_fault_asset_tag(msg, booking)
        patch: dict[str, Any] = {
            "deltaAmountEur": 0.0,
            "summary": (
                f"Flag fault report on {fault_tag or 'booking equipment'} for technician inspection."
            ),
        }
        if fault_tag:
            patch["faultAssetTag"] = fault_tag
        return ParsedTriageResult(
            parsed_intent="REPORT_FAULT",
            proposed_patch=patch,
            confidence_score=0.920,
            parser_mode="deterministic-rule-parser",
        )

    # 2. EXTEND_DATES
    if _EXTEND_RE.search(msg):
        date_match = _ISO_DATE_RE.search(msg)
        if date_match:
            try:
                parsed_date = date.fromisoformat(date_match.group(1))
            except ValueError:
                detail = f"Invalid requested ISO date '{date_match.group(1)}'."
                return ParsedTriageResult(
                    parsed_intent="MANUAL_REVIEW",
                    proposed_patch={"deltaAmountEur": 0.0, "summary": detail},
                    confidence_score=0.500,
                    parser_mode="deterministic-rule-parser",
                    conflict_free=False,
                    conflict_detail=detail,
                )

            if parsed_date <= booking.end_date:
                detail = (
                    f"Requested date {parsed_date.isoformat()} is not after current "
                    f"end date {booking.end_date.isoformat()}"
                )
                return ParsedTriageResult(
                    parsed_intent="MANUAL_REVIEW",
                    proposed_patch={"deltaAmountEur": 0.0, "summary": detail},
                    confidence_score=0.650,
                    parser_mode="deterministic-rule-parser",
                    conflict_free=False,
                    conflict_detail=detail,
                )

            new_end_date = parsed_date
            extra_days = (new_end_date - booking.end_date).days
        else:
            days_match = _DAYS_RE.search(msg)
            extra_days = max(1, int(days_match.group(1))) if days_match else 2
            new_end_date = booking.end_date + timedelta(days=extra_days)

        daily_sum = sum(float(item.quoted_daily_rate_eur) for item in booking.items)
        delta_eur = round(daily_sum * extra_days, 2)
        return ParsedTriageResult(
            parsed_intent="EXTEND_DATES",
            proposed_patch={
                "newEndDate": new_end_date.isoformat(),
                "deltaAmountEur": delta_eur,
                "summary": (
                    f"Extend rental by {extra_days} day(s) through {new_end_date.isoformat()} "
                    f"(+EUR {delta_eur:.2f})."
                ),
            },
            confidence_score=0.940,
            parser_mode="deterministic-rule-parser",
        )

    # 3. RESCHEDULE_SLOT
    if _SLOT_RE.search(msg):
        is_return = bool(re.search(r"\b(return|pickup|pick-up|collect|collection)\b", msg, re.I))
        current_slot = booking.return_slot if is_return else booking.dispatch_slot
        target_slot = _resolve_slot(msg, current_slot)
        if is_return:
            patch = {
                "newReturnSlot": target_slot,
                "deltaAmountEur": 0.0,
                "summary": f"Reschedule return slot to {target_slot}.",
            }
        else:
            patch = {
                "newDispatchSlot": target_slot,
                "deltaAmountEur": 0.0,
                "summary": f"Reschedule dispatch slot to {target_slot}.",
            }
        return ParsedTriageResult(
            parsed_intent="RESCHEDULE_SLOT",
            proposed_patch=patch,
            confidence_score=0.910,
            parser_mode="deterministic-rule-parser",
        )

    # 4. ADD_ASSET
    if _ADD_RE.search(msg):
        asset = _resolve_add_asset(msg, booking, catalog_assets)
        if asset is not None:
            rental_days = (booking.end_date - booking.start_date).days + 1
            delta_eur = round(float(asset.daily_rate_eur) * rental_days, 2)
            return ParsedTriageResult(
                parsed_intent="ADD_ASSET",
                proposed_patch={
                    "addAssetId": asset.id,
                    "addAssetTag": asset.asset_tag,
                    "deltaAmountEur": delta_eur,
                    "summary": (
                        f"Add {asset.asset_tag} ({asset.name}) for {rental_days} day(s) "
                        f"(+EUR {delta_eur:.2f})."
                    ),
                },
                confidence_score=0.890,
                parser_mode="deterministic-rule-parser",
            )

    # 5. MANUAL_REVIEW
    return ParsedTriageResult(
        parsed_intent="MANUAL_REVIEW",
        proposed_patch={
            "deltaAmountEur": 0.0,
            "summary": "Unclassified customer request routed for manual operations review.",
        },
        confidence_score=0.450,
        parser_mode="deterministic-rule-parser",
    )


def _try_gemini_parse(
    raw_message: str,
    booking: Booking,
    catalog_assets: list[Asset],
    api_key: str,
    model_name: str,
) -> ParsedTriageResult | None:
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model_name}:generateContent"
    )
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    catalog_summary = [
        {
            "id": a.id,
            "assetTag": a.asset_tag,
            "name": a.name,
            "category": a.category,
            "dailyRateEur": float(a.daily_rate_eur),
        }
        for a in catalog_assets
    ]
    current_items = [
        {
            "assetId": item.asset_id,
            "assetTag": item.asset.asset_tag,
            "quotedDailyRateEur": float(item.quoted_daily_rate_eur),
        }
        for item in booking.items
    ]
    system_prompt = (
        "You parse B2B equipment rental change requests into strict JSON. "
        "Allowed parsedIntent: EXTEND_DATES, RESCHEDULE_SLOT, ADD_ASSET, REPORT_FAULT, MANUAL_REVIEW. "
        "Allowed SlotWindow: MORNING_08_12, AFTERNOON_12_16, EVENING_16_20. "
        "Return JSON with keys: parsedIntent, confidenceScore (0..1), proposedPatch "
        "({newEndDate?, newDispatchSlot?, newReturnSlot?, addAssetId?, addAssetTag?, faultAssetTag?, deltaAmountEur, summary}). "
        f"Booking context: startDate={booking.start_date.isoformat()}, endDate={booking.end_date.isoformat()}, "
        f"dispatchSlot={booking.dispatch_slot}, returnSlot={booking.return_slot}, items={json.dumps(current_items)}. "
        f"Catalog: {json.dumps(catalog_summary)}."
    )
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [{"text": f"{system_prompt}\n\nCustomer message: {raw_message}"}],
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.1,
        },
    }

    try:
        resp = requests.post(url, headers=headers, json=payload, timeout=8)
        if resp.status_code != 200:
            return None
        data = resp.json()
        text_content = data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_content)
    except Exception as exc:
        logger.warning("Gemini structured parse failed, falling back to rules: %s", exc)
        return None

    intent = parsed.get("parsedIntent")
    patch = parsed.get("proposedPatch")
    if intent not in {
        "EXTEND_DATES",
        "RESCHEDULE_SLOT",
        "ADD_ASSET",
        "REPORT_FAULT",
        "MANUAL_REVIEW",
    } or not isinstance(patch, dict):
        return None

    # Validate date extension guardrails even on LLM output
    if intent == "EXTEND_DATES":
        raw_new_end = patch.get("newEndDate")
        if not isinstance(raw_new_end, str):
            return None
        try:
            new_end_date = date.fromisoformat(raw_new_end)
        except ValueError:
            return None
        if new_end_date <= booking.end_date:
            detail = (
                f"Requested date {new_end_date.isoformat()} is not after current "
                f"end date {booking.end_date.isoformat()}"
            )
            return ParsedTriageResult(
                parsed_intent="MANUAL_REVIEW",
                proposed_patch={"deltaAmountEur": 0.0, "summary": detail},
                confidence_score=0.650,
                parser_mode="gemini-structured",
                conflict_free=False,
                conflict_detail=detail,
            )
        extra_days = (new_end_date - booking.end_date).days
        daily_sum = sum(float(item.quoted_daily_rate_eur) for item in booking.items)
        patch["deltaAmountEur"] = round(daily_sum * extra_days, 2)

    if intent == "RESCHEDULE_SLOT":
        for key in ("newDispatchSlot", "newReturnSlot"):
            if key in patch and patch[key] not in SLOT_WINDOW_ENUM:
                return None
        if "newDispatchSlot" not in patch and "newReturnSlot" not in patch:
            return None
        patch["deltaAmountEur"] = 0.0

    if intent == "ADD_ASSET":
        add_id = patch.get("addAssetId")
        asset = next((a for a in catalog_assets if a.id == add_id), None)
        if asset is None:
            return None
        rental_days = (booking.end_date - booking.start_date).days + 1
        patch["addAssetTag"] = asset.asset_tag
        patch["deltaAmountEur"] = round(float(asset.daily_rate_eur) * rental_days, 2)

    if "deltaAmountEur" not in patch or not isinstance(patch["deltaAmountEur"], (int, float)):
        patch["deltaAmountEur"] = 0.0
    if not isinstance(patch.get("summary"), str) or not patch["summary"].strip():
        patch["summary"] = f"AI triage parsed intent {intent}."

    raw_conf = parsed.get("confidenceScore", 0.90)
    try:
        conf = max(0.0, min(1.0, round(float(raw_conf), 3)))
    except (TypeError, ValueError):
        conf = 0.900

    return ParsedTriageResult(
        parsed_intent=intent,
        proposed_patch=patch,
        confidence_score=conf,
        parser_mode="gemini-structured",
    )


def parse_triage_message(
    raw_message: str,
    booking: Booking,
    catalog_assets: list[Asset],
    gemini_api_key: str = "",
    gemini_model: str = "gemini-2.5-flash",
) -> ParsedTriageResult:
    if gemini_api_key.strip():
        llm_result = _try_gemini_parse(
            raw_message=raw_message,
            booking=booking,
            catalog_assets=catalog_assets,
            api_key=gemini_api_key.strip(),
            model_name=gemini_model,
        )
        if llm_result is not None:
            return llm_result

    return parse_with_rules(raw_message, booking, catalog_assets)
