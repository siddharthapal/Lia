import calendar as cal_mod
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
    """
    Escalate priority dynamically for real overdue/urgent obligations:
    - Overdue bills or medium/high obligations (>=3d late) -> urgent
    - Due within 48 hours (non-low) -> high
    - Low-priority optional tasks NEVER escalate to urgent (stay low).
    """
    stored = (obligation.get("priority") or "medium").lower()
    if obligation.get("status") not in ACTIVE_STATUSES:
        return stored

    ob_type = obligation.get("type")
    if ob_type == "task" and stored == "low":
        return "low"

    rank = {"low": 0, "medium": 1, "high": 2, "urgent": 3}
    current_rank = rank.get(stored, 1)

    if is_overdue:
        days_late = abs(days_due) if days_due is not None else 1
        target = 3 if (ob_type == "bill" or days_late >= 3) else 2
        current_rank = max(current_rank, target)
    elif days_due is not None and 0 <= days_due <= 2:
        current_rank = max(current_rank, 2)
    elif ob_type == "bill":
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


RECURRING_BILL_CATEGORIES = {
    "Bills and utilities",
    "Insurance and renewals",
    "Subscriptions and memberships",
}


def _add_months(d: date, months: int) -> date:
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    last_day = cal_mod.monthrange(y, m)[1]
    return date(y, m, min(d.day, last_day))


def _has_proven_monthly_cadence(dates: list[date]) -> bool:
    """Require >=2 distinct billing cycles spaced 25-35 days apart to prove monthly recurrence."""
    unique_sorted = sorted(set(dates))
    if len(unique_sorted) < 2:
        return False
    for a, b in zip(unique_sorted, unique_sorted[1:]):
        if 25 <= (b - a).days <= 35:
            return True
    return False


def _stable_amount_or_none(amounts: list[float]) -> float | None:
    """Only project an amount if historical bills are fixed/consistent (within ±10%)."""
    valid = [a for a in amounts if a is not None and a > 0]
    if not valid:
        return None
    if len(valid) == 1:
        return valid[0]
    lo, hi = min(valid), max(valid)
    if lo > 0 and ((hi - lo) / lo) <= 0.10:
        return round(valid[-1], 2)
    return None  # Variable bill (e.g. Hydro usage) — project the date, NOT a fabricated amount


def project_recurring_calendar_items(
    obligations: list[dict[str, Any]],
    start: date,
    end: date,
    today: date,
) -> list[dict[str, Any]]:
    """
    Hardened 3-month future projection (PRD §8.4 — zero duplicate DB rows):
    1. Explicit `renewal` with a known `recurrence_rule` (monthly/quarterly/annual) -> project.
    2. `bill` in Utilities / Insurance / Subscriptions -> project ONLY when >=2 historical
       bills prove a monthly cadence (25-35 days apart).
    3. Ad-hoc banking/credit-card payments & single one-off payments -> NEVER projected.
    4. Variable amounts -> project the expected date only (`amount = None`), never guess a fixed $.
    """
    if end <= today:
        return []

    groups: dict[tuple[str, str], list[tuple[date, dict[str, Any]]]] = {}

    for ob in obligations:
        if ob.get("status") in ("dismissed", "cancelled"):
            continue
        due_str = ob.get("due_date") or (ob.get("renewal") or {}).get("renewal_date")
        if not due_str:
            continue
        try:
            due_d = date.fromisoformat(str(due_str)[:10])
        except ValueError:
            continue

        ob_type = ob.get("type")
        if ob_type not in ("bill", "renewal"):
            continue

        key = (ob_type, (ob.get("provider_name") or ob.get("title") or "").lower().strip())
        groups.setdefault(key, []).append((due_d, ob))

    projected: list[dict[str, Any]] = []
    for (ob_type, _name), entries in groups.items():
        entries.sort(key=lambda pair: pair[0])
        dates = [d for d, _ in entries]
        latest_date, latest_ob = entries[-1]

        if ob_type == "renewal":
            renewal_info = latest_ob.get("renewal") or {}
            rule = (renewal_info.get("recurrence_rule") or "").lower()
            if not rule or renewal_info.get("auto_renew") is False:
                continue
            step_months = 12 if "annual" in rule else (3 if "quarter" in rule else 1)
            projected_amount = latest_ob.get("amount")
        else:
            # Bills: exclude ad-hoc banking/card payments & require >=2 monthly cycles
            if latest_ob.get("category") not in RECURRING_BILL_CATEGORIES:
                continue
            if not _has_proven_monthly_cadence(dates):
                continue
            step_months = 1
            projected_amount = _stable_amount_or_none(
                [o.get("amount") for _, o in entries if o.get("amount") is not None]
            )

        cursor = _add_months(latest_date, step_months)
        safety = 0
        while cursor <= end and safety < 12:
            safety += 1
            if cursor >= max(start, today):
                already_real = any(abs((cursor - ed).days) <= 5 for ed in dates)
                if not already_real:
                    projected.append(
                        {
                            "id": latest_ob["id"],
                            "title": f"Est. {latest_ob['title']}",
                            "type": ob_type,
                            "status": "projected",
                            "date": cursor.isoformat(),
                            "kind": "projected",
                            "is_projected": True,
                            "start_at": None,
                            "is_overdue": False,
                            "amount": projected_amount,
                            "currency": latest_ob.get("currency") or "CAD",
                        }
                    )
            cursor = _add_months(cursor, step_months)

    return projected
