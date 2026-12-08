from datetime import date, datetime
from typing import Any

from app.services.gmail.heuristics import PRD_CATEGORIES

VALID_TYPES = {"task", "event", "bill", "renewal", "info"}
VALID_PRIORITIES = {"low", "medium", "high", "urgent"}
HIGH_CONFIDENCE_THRESHOLD = 0.80
MEDIUM_CONFIDENCE_THRESHOLD = 0.50


def _validate_iso_date(val: Any) -> str | None:
    if not val or not isinstance(val, str):
        return None
    s = val.strip()[:10]
    try:
        date.fromisoformat(s)
        return s
    except ValueError:
        return None


def _validate_iso_datetime(val: Any) -> str | None:
    if not val or not isinstance(val, str):
        return None
    s = val.strip().replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(s)
        return dt.isoformat()
    except ValueError:
        return None


def validate_and_score_extraction(
    raw: dict[str, Any],
    *,
    sender_approved: bool = True,
) -> tuple[dict[str, Any], list[str], float, str]:
    """
    Deterministic field validator + Hybrid Confidence Engine (PRD §6.3).
    Never trusts LLM self-reported confidence alone.
    Returns: (sanitized_payload, validation_flags, confidence_score, confidence_tier)
    """
    flags: list[str] = []

    ext_type = str(raw.get("extraction_type") or "info").lower()
    if ext_type not in VALID_TYPES:
        ext_type = "info"
        flags.append("invalid_extraction_type_defaulted")

    category = str(raw.get("category") or "")
    if category not in PRD_CATEGORIES:
        category = "Other important administrative responsibilities"
        flags.append("category_defaulted")

    title = str(raw.get("title") or "").strip()[:160]
    if not title:
        flags.append("missing_title")

    due_date = _validate_iso_date(raw.get("due_date"))
    if raw.get("due_date") and not due_date:
        flags.append("invalid_due_date_format")

    start_at = _validate_iso_datetime(raw.get("start_at"))
    if raw.get("start_at") and not start_at:
        flags.append("invalid_start_at_format")

    end_at = _validate_iso_datetime(raw.get("end_at"))
    if raw.get("end_at") and not end_at:
        flags.append("invalid_end_at_format")

    # Derive due_date from start_at if event has start_at but no due_date
    if ext_type == "event" and start_at and not due_date:
        due_date = start_at[:10]

    amount: float | None = None
    if raw.get("amount") is not None:
        try:
            parsed_amt = float(raw["amount"])
            if parsed_amt < 0 or parsed_amt > 1_000_000:
                flags.append("amount_out_of_range")
            else:
                amount = round(parsed_amt, 2)
        except (TypeError, ValueError):
            flags.append("invalid_amount")

    currency = str(raw.get("currency") or "CAD").upper()[:3]
    if len(currency) != 3 or not currency.isalpha():
        currency = "CAD"
        flags.append("currency_defaulted_cad")

    priority = str(raw.get("priority") or "medium").lower()
    if priority not in VALID_PRIORITIES:
        priority = "medium"

    provider_name = (str(raw.get("provider_name")).strip()[:120]) if raw.get("provider_name") else None

    # Type-specific completeness checks
    completeness_score = 1.0
    if not title:
        completeness_score -= 0.40
    if ext_type == "event" and not start_at:
        flags.append("missing_event_start_at")
        completeness_score -= 0.35
    if ext_type == "bill":
        if not provider_name:
            flags.append("missing_bill_provider")
            completeness_score -= 0.25
        if not due_date:
            flags.append("missing_bill_due_date")
            completeness_score -= 0.30
        if amount is None:
            flags.append("missing_bill_amount")
            completeness_score -= 0.15
    if ext_type == "renewal":
        if not provider_name:
            flags.append("missing_renewal_provider")
            completeness_score -= 0.25
        if not due_date:
            flags.append("missing_renewal_date")
            completeness_score -= 0.30
    if ext_type == "task" and not due_date:
        flags.append("missing_task_due_date")
        completeness_score -= 0.10

    completeness_score = max(0.0, min(1.0, completeness_score))

    try:
        llm_conf = float(raw.get("llm_confidence", 0.5))
    except (TypeError, ValueError):
        llm_conf = 0.5
    llm_conf = max(0.0, min(1.0, llm_conf))

    # Hybrid confidence: 55% deterministic completeness + 40% LLM certainty + 5% approved sender signal
    sender_bonus = 0.05 if sender_approved else 0.0
    hybrid = round(min(1.0, (0.55 * completeness_score) + (0.40 * llm_conf) + sender_bonus), 2)

    if any(f.startswith("invalid_") for f in flags):
        hybrid = round(max(0.0, hybrid - 0.15), 2)

    if hybrid >= HIGH_CONFIDENCE_THRESHOLD:
        tier = "high"
    elif hybrid >= MEDIUM_CONFIDENCE_THRESHOLD:
        tier = "medium"
    else:
        tier = "low"

    sanitized = {
        "extraction_type": ext_type,
        "category": category,
        "title": title or "Untitled responsibility",
        "description": raw.get("description"),
        "provider_name": provider_name,
        "due_date": due_date,
        "start_at": start_at,
        "end_at": end_at,
        "location": raw.get("location"),
        "amount": amount,
        "currency": currency,
        "account_ref": raw.get("account_ref"),
        "booking_ref": raw.get("booking_ref"),
        "recurrence_rule": raw.get("recurrence_rule"),
        "priority": priority,
        "llm_confidence": llm_conf,
    }
    return sanitized, flags, hybrid, tier
