from datetime import date, datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

ACTIVE_STATUSES = {"pending", "in_progress"}
TERMINAL_STATUSES = {"completed", "paid", "handled", "dismissed", "cancelled"}

ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"in_progress", "completed", "paid", "handled", "dismissed", "cancelled"},
    "in_progress": {"pending", "completed", "paid", "handled", "dismissed", "cancelled"},
    "completed": {"pending", "in_progress"},
    "paid": {"pending"},
    "handled": {"pending", "in_progress"},
    "dismissed": {"pending"},
    "cancelled": {"pending"},
}


def today_in_timezone(tz_name: str | None) -> date:
    try:
        tz = ZoneInfo(tz_name or "America/Toronto")
    except Exception:
        tz = ZoneInfo("America/Toronto")
    return datetime.now(tz).date()


def compute_is_overdue(obligation: dict[str, Any], today: date) -> bool:
    """PRD §5: Overdue is system-calculated — never stored as a status.
    Scheduled events are commitments, not things to complete, so a past event is never 'overdue'."""
    if obligation.get("type") == "event":
        return False
    if obligation.get("status") not in ACTIVE_STATUSES:
        return False
    due = obligation.get("due_date")
    if not due:
        return False
    try:
        return date.fromisoformat(str(due)[:10]) < today
    except ValueError:
        return False


def days_until_due(obligation: dict[str, Any], today: date) -> int | None:
    due = obligation.get("due_date")
    if not due:
        return None
    try:
        return (date.fromisoformat(str(due)[:10]) - today).days
    except ValueError:
        return None


def is_valid_transition(current_status: str, new_status: str, ob_type: str) -> bool:
    if new_status == current_status:
        return True
    if new_status == "paid" and ob_type != "bill":
        return False
    return new_status in ALLOWED_TRANSITIONS.get(current_status, set())


def compute_effective_priority(obligation: dict[str, Any], is_overdue: bool, days_due: int | None) -> str:
    """Escalate priority dynamically when an active obligation is overdue or due within 48 hours."""
    stored = (obligation.get("priority") or "medium").lower()
    if obligation.get("status") not in ACTIVE_STATUSES:
        return stored

    rank = {"low": 0, "medium": 1, "high": 2, "urgent": 3}
    current_rank = rank.get(stored, 1)

    if is_overdue:
        days_late = abs(days_due) if days_due is not None else 1
        target = 3 if days_late >= 3 or obligation.get("type") == "bill" else 2
        current_rank = max(current_rank, target)
    elif days_due is not None and days_due <= 2:
        current_rank = max(current_rank, 2)
    elif obligation.get("type") == "bill":
        current_rank = max(current_rank, 1)

    inv = {v: k for k, v in rank.items()}
    return inv.get(current_rank, "medium")


def normalize_obligation(raw: dict[str, Any], today: date) -> dict[str, Any]:
    """Flatten Supabase joined detail tables into a single UI-friendly obligation payload."""
    ob = {k: v for k, v in raw.items() if k not in ("bill_details", "event_details", "task_details", "renewal_details")}

    def _one(val: Any) -> dict[str, Any]:
        if isinstance(val, list):
            return val[0] if val else {}
        return val or {}

    bill = _one(raw.get("bill_details"))
    event = _one(raw.get("event_details"))
    renewal = _one(raw.get("renewal_details"))
    task = _one(raw.get("task_details"))

    is_over = compute_is_overdue(ob, today)
    days_due = days_until_due(ob, today)
    ob["is_overdue"] = is_over
    ob["days_until_due"] = days_due
    ob["priority"] = compute_effective_priority(ob, is_over, days_due)
    ob["bill"] = bill or None
    ob["event"] = event or None
    ob["renewal"] = renewal or None
    ob["task"] = task or None

    amount = (bill or {}).get("amount")
    if amount is None:
        amount = (renewal or {}).get("amount")
    ob["amount"] = amount
    ob["currency"] = (bill or {}).get("currency") or (renewal or {}).get("currency") or "CAD"
    ob["provider_name"] = (
        (bill or {}).get("provider_name")
        or (renewal or {}).get("provider_name")
        or (event or {}).get("provider_name")
    )
    if event and event.get("start_at"):
        ob["start_at"] = event["start_at"]
    return ob


def build_summary(obligations: list[dict[str, Any]], today: date) -> dict[str, Any]:
    """Aggregate dashboard stats from normalized obligations."""
    month_prefix = today.strftime("%Y-%m")
    due_this_month_cad = 0.0
    overdue_count = 0
    due_this_week = 0
    active_count = 0

    for ob in obligations:
        if ob.get("status") not in ACTIVE_STATUSES:
            continue
        active_count += 1
        if ob.get("is_overdue"):
            overdue_count += 1
        d = ob.get("days_until_due")
        if d is not None and 0 <= d <= 7:
            due_this_week += 1
        if (
            ob.get("type") == "bill"
            and ob.get("amount") is not None
            and str(ob.get("due_date") or "").startswith(month_prefix)
            and (ob.get("currency") or "CAD") == "CAD"
        ):
            due_this_month_cad += float(ob["amount"])

    return {
        "active_count": active_count,
        "overdue_count": overdue_count,
        "due_this_week": due_this_week,
        "due_this_month_cad": round(due_this_month_cad, 2),
    }
