from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
import logging
from typing import Any
from zoneinfo import ZoneInfo

import httpx

logger = logging.getLogger("lia.notifications")

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

OFFSET_DAYS: dict[str, int] = {
    "1w_before": 7,
    "2d_before": 2,
    "1d_before": 1,
    "on_due_date": 0,
}

DEFAULT_PREFS: dict[str, Any] = {
    "push_enabled": True,
    "in_app_enabled": True,
    "email_enabled": False,
    "default_reminders": ["1d_before", "on_due_date"],
}


def _safe_zone(tz_name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(tz_name or "America/Toronto")
    except Exception:
        return ZoneInfo("America/Toronto")


def _notification_type_for_obligation(ob: dict[str, Any], is_overdue: bool) -> str:
    ob_type = ob.get("type", "task")
    if ob_type == "event":
        return "upcoming_appointment"
    if ob_type in ("bill", "renewal"):
        return "upcoming_bill"
    return "overdue_task" if is_overdue else "task_deadline"


def _build_copy(ob: dict[str, Any], offset_key: str, due_d: date, today: date) -> tuple[str, str]:
    title = ob.get("title") or "Upcoming obligation"
    ob_type = ob.get("type", "task")
    provider = ob.get("provider_name")
    amount = ob.get("amount")
    currency = ob.get("currency") or "CAD"

    days_left = (due_d - today).days
    if days_left < 0:
        when = f"Overdue by {abs(days_left)} day{'s' if abs(days_left) != 1 else ''}"
    elif offset_key == "on_due_date" or days_left == 0:
        when = "Due today" if ob_type != "event" else "Today"
    elif days_left == 1:
        when = "Due tomorrow" if ob_type != "event" else "Tomorrow"
    else:
        when = f"In {days_left} days ({due_d.isoformat()})"

    parts = [when]
    if provider:
        parts.append(provider)
    if amount is not None:
        parts.append(f"${float(amount):,.2f} {currency}")
    return title, " · ".join(parts)


def compute_reminder_candidates(
    *,
    user_id: str,
    obligations: list[dict[str, Any]],
    prefs: dict[str, Any] | None,
    tz_name: str | None = "America/Toronto",
    now_utc: datetime | None = None,
) -> list[dict[str, Any]]:
    """Pure, deterministic reminder generator respecting user prefs and timezone."""
    merged_prefs = {**DEFAULT_PREFS, **(prefs or {})}
    offsets: list[str] = list(merged_prefs.get("default_reminders") or ["1d_before", "on_due_date"])
    channels: list[str] = []
    if merged_prefs.get("in_app_enabled", True):
        channels.append("in_app")
    if merged_prefs.get("push_enabled", True):
        channels.append("push")
    if not channels:
        return []

    tz = _safe_zone(tz_name)
    now = now_utc or datetime.now(timezone.utc)
    local_today = now.astimezone(tz).date()

    candidates: list[dict[str, Any]] = []
    for ob in obligations:
        if ob.get("status") not in ("pending", "in_progress"):
            continue
        due_str = ob.get("due_date")
        if not due_str:
            continue
        try:
            due_d = date.fromisoformat(str(due_str)[:10])
        except ValueError:
            continue

        days_until = (due_d - local_today).days
        # Only schedule reminders for items due within next 7 days or recently overdue (<= 14d)
        if days_until > 7 or days_until < -14:
            continue

        is_overdue = days_until < 0 and ob.get("type") != "event"
        if days_until < 0 and ob.get("type") == "event":
            # Never remind about past events
            continue

        ob_id = ob["id"]
        notif_type = _notification_type_for_obligation(ob, is_overdue)

        # If already overdue, emit a single overdue alert per day key; otherwise use configured offsets
        effective_offsets = ["overdue"] if is_overdue else [o for o in offsets if o in OFFSET_DAYS]
        for offset_key in effective_offsets:
            if offset_key == "overdue":
                target_day = local_today
            else:
                target_day = due_d - timedelta(days=OFFSET_DAYS[offset_key])
                # Skip past offsets unless it's today
                if target_day < local_today:
                    continue

            # Schedule at 09:00 local time
            scheduled_local = datetime.combine(target_day, time(9, 0), tzinfo=tz)
            scheduled_utc = scheduled_local.astimezone(timezone.utc)
            # If 09:00 local already passed today, fire immediately
            if target_day == local_today and scheduled_utc < now:
                scheduled_utc = now

            title, body = _build_copy(ob, offset_key, due_d, local_today)
            for channel in channels:
                dedup_key = f"{user_id}:{ob_id}:{offset_key}:{target_day.isoformat()}:{channel}"
                candidates.append(
                    {
                        "user_id": user_id,
                        "obligation_id": ob_id,
                        "type": notif_type,
                        "channel": channel,
                        "title": title,
                        "body": body,
                        "deep_link": f"lia://obligation/{ob_id}",
                        "scheduled_for": scheduled_utc.isoformat(),
                        "status": "pending",
                        "dedup_key": dedup_key,
                    }
                )
    return candidates


async def _send_expo_push(tokens: list[str], title: str, body: str, deep_link: str | None) -> tuple[bool, str | None]:
    if not tokens:
        return False, "No active push tokens"
    messages = [
        {
            "to": tok,
            "sound": "default",
            "title": title,
            "body": body,
            "data": {"deep_link": deep_link or ""},
        }
        for tok in tokens
    ]
    try:
        async with httpx.AsyncClient(timeout=10.0) as http:
            resp = await http.post(
                EXPO_PUSH_URL,
                json=messages,
                headers={"Accept": "application/json", "Content-Type": "application/json"},
            )
            if resp.status_code >= 400:
                return False, f"Expo Push HTTP {resp.status_code}"
            return True, None
    except Exception as exc:
        return False, str(exc)[:240]


async def sync_and_dispatch_reminders(
    supabase_client: Any,
    user_id: str | None = None,
) -> dict[str, int]:
    """Generate due reminder rows (idempotent via dedup_key) and dispatch ready notifications."""
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    # 1. Load target users
    user_query = supabase_client.table("users").select("id, timezone, notification_prefs")
    if user_id:
        user_query = user_query.eq("id", user_id)
    users = user_query.execute().data or []

    created_count = 0
    for u in users:
        uid = u["id"]
        obs = (
            supabase_client.table("obligations")
            .select("id, type, title, due_date, status, provider_name, bill_details(amount, currency)")
            .eq("owner_user_id", uid)
            .in_("status", ["pending", "in_progress"])
            .execute()
            .data
            or []
        )
        flat_obs: list[dict[str, Any]] = []
        for o in obs:
            bd = o.get("bill_details")
            if isinstance(bd, list):
                bd = bd[0] if bd else {}
            elif not isinstance(bd, dict):
                bd = {}
            flat_obs.append({**o, "amount": bd.get("amount"), "currency": bd.get("currency")})

        candidates = compute_reminder_candidates(
            user_id=uid,
            obligations=flat_obs,
            prefs=u.get("notification_prefs"),
            tz_name=u.get("timezone"),
            now_utc=now,
        )
        if not candidates:
            continue

        # Upsert with on_conflict=dedup_key so existing rows are untouched
        try:
            supabase_client.table("notifications").upsert(
                candidates,
                on_conflict="dedup_key",
                ignore_duplicates=True,
            ).execute()
            created_count += len(candidates)
        except Exception as exc:
            logger.warning("Reminder upsert failed for user %s: %s", uid, exc)

    # 2. Dispatch pending notifications whose scheduled_for <= now
    pending_q = (
        supabase_client.table("notifications")
        .select("*")
        .eq("status", "pending")
        .lte("scheduled_for", now_iso)
        .limit(50)
    )
    if user_id:
        pending_q = pending_q.eq("user_id", user_id)
    due_rows = pending_q.execute().data or []

    sent_in_app = 0
    sent_push = 0
    tokens_cache: dict[str, list[str]] = {}

    for row in due_rows:
        nid = row["id"]
        uid = row["user_id"]
        channel = row["channel"]

        if channel == "in_app":
            supabase_client.table("notifications").update(
                {"status": "sent", "sent_at": now_iso}
            ).eq("id", nid).execute()
            sent_in_app += 1
        elif channel == "push":
            if uid not in tokens_cache:
                tok_rows = (
                    supabase_client.table("device_push_tokens")
                    .select("expo_push_token")
                    .eq("user_id", uid)
                    .eq("is_active", True)
                    .execute()
                    .data
                    or []
                )
                tokens_cache[uid] = [t["expo_push_token"] for t in tok_rows if t.get("expo_push_token")]

            tokens = tokens_cache[uid]
            if not tokens:
                # No registered mobile device yet; mark cancelled so we don't retry forever
                supabase_client.table("notifications").update(
                    {"status": "cancelled", "error_message": "No active push device registered"}
                ).eq("id", nid).execute()
                continue

            ok, err = await _send_expo_push(tokens, row["title"], row["body"], row.get("deep_link"))
            if ok:
                supabase_client.table("notifications").update(
                    {"status": "sent", "sent_at": now_iso}
                ).eq("id", nid).execute()
                sent_push += 1
            else:
                supabase_client.table("notifications").update(
                    {"status": "failed", "error_message": err}
                ).eq("id", nid).execute()

    return {
        "candidates_checked": created_count,
        "sent_in_app": sent_in_app,
        "sent_push": sent_push,
    }
