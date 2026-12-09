import asyncio
from collections import defaultdict
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any

from app.core.audit import write_audit_log
from app.core.progress import set_progress
from app.services.gmail import client as gmail_client
from app.services.gmail.heuristics import (
    is_obvious_non_obligation,
    parse_sender_header,
    suggest_sender_category,
)


def _extract_headers(meta: dict[str, Any]) -> dict[str, str]:
    headers: dict[str, str] = {}
    for item in meta.get("payload", {}).get("headers", []):
        name = item.get("name", "").lower()
        if name:
            headers[name] = item.get("value", "")
    return headers


def _parse_email_date(date_header: str | None, internal_date_ms: str | None) -> str:
    if date_header:
        try:
            dt = parsedate_to_datetime(date_header)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc).isoformat()
        except Exception:
            pass
    if internal_date_ms:
        try:
            ts = int(internal_date_ms) / 1000.0
            return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
        except Exception:
            pass
    return datetime.now(timezone.utc).isoformat()


async def discover_senders_for_connection(
    *,
    user_id: str,
    connection: dict[str, Any],
    supabase_client: Any,
    max_messages: int = 150,
    search_query: str | None = None,
    gmail_api: Any = gmail_client,
) -> list[dict[str, Any]]:
    """
    Stage 1 — Metadata-Only Sender Discovery (PRD §7.2).
    Never retrieves email bodies and never sends email content to AI.
    Uses subject-targeted bill/appointment/school discovery so 90 days of real bills surface reliably,
    plus optional live Gmail search when the user looks up a specific sender.
    """
    access_token = await gmail_api.get_valid_access_token(connection, supabase_client)
    set_progress(user_id, "discover", 10, "Listing recent & bill emails...")
    if search_query and search_query.strip():
        msg_ids = await gmail_api.list_message_ids(
            access_token,
            max_results=40,
            query=f"{search_query.strip()} newer_than:365d",
        )
    else:
        recent_ids = await gmail_api.list_message_ids(
            access_token,
            max_results=max_messages,
            query="newer_than:90d -category:promotions -category:social",
        )
        # Subject-targeted query avoids footer noise ("payment") and reaches full 90 days of real bills/notices
        targeted_ids = await gmail_api.list_message_ids(
            access_token,
            max_results=150,
            query='subject:(bill OR invoice OR statement OR renewal OR appointment OR "due date" OR school OR daycare) newer_than:90d',
        )
        # Put bill/appointment/school matches FIRST so they are never starved
        msg_ids = list(dict.fromkeys([*targeted_ids, *recent_ids]))[:160]

    sem = asyncio.Semaphore(6)
    total_msgs = max(1, len(msg_ids))
    completed_msgs = 0

    async def _fetch_meta(mid: str) -> dict[str, Any] | None:
        nonlocal completed_msgs
        async with sem:
            res = None
            for attempt in range(2):
                try:
                    res = await gmail_api.fetch_message_metadata(access_token, mid)
                    break
                except Exception:
                    if attempt == 0:
                        await asyncio.sleep(0.4)
            completed_msgs += 1
            if completed_msgs % 10 == 0 or completed_msgs == total_msgs:
                pct = 15 + int((completed_msgs / total_msgs) * 65)
                set_progress(
                    user_id,
                    "discover",
                    pct,
                    f"Reading email headers ({completed_msgs}/{total_msgs})...",
                )
            return res

    set_progress(user_id, "discover", 15, f"Reading email headers (0/{len(msg_ids)})...")
    metas = await asyncio.gather(*(_fetch_meta(mid) for mid in msg_ids))

    grouped: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"count": 0, "display_name": "", "domain": "", "latest_at": None}
    )

    for meta in metas:
        if not meta:
            continue
        headers = _extract_headers(meta)
        email_addr, display_name, domain = parse_sender_header(headers.get("from", ""))
        if not email_addr:
            continue

        received_iso = _parse_email_date(headers.get("date"), meta.get("internalDate"))
        bucket = grouped[email_addr]
        bucket["count"] += 1
        bucket["domain"] = domain
        if display_name and not bucket["display_name"]:
            bucket["display_name"] = display_name
        if bucket["latest_at"] is None or received_iso > bucket["latest_at"]:
            bucket["latest_at"] = received_iso

    discovered: list[dict[str, Any]] = []
    total_senders = max(1, len(grouped))
    for idx, (email_addr, info) in enumerate(grouped.items(), start=1):
        if idx % 5 == 0 or idx == total_senders:
            set_progress(
                user_id,
                "discover",
                80 + int((idx / total_senders) * 18),
                f"Saving senders ({idx}/{total_senders})...",
            )
        suggested_cat, confidence = suggest_sender_category(email_addr, info["display_name"])
        sender_resp = (
            supabase_client.table("senders")
            .upsert(
                {
                    "user_id": user_id,
                    "connection_id": connection["id"],
                    "email_address": email_addr,
                    "domain": info["domain"],
                    "display_name": info["display_name"] or None,
                    "message_count": info["count"],
                    "latest_message_at": info["latest_at"],
                    "suggested_category": suggested_cat,
                    "suggestion_confidence": confidence,
                },
                on_conflict="connection_id,email_address",
            )
            .execute()
        )
        sender_row = sender_resp.data[0]
        discovered.append(sender_row)

        # Ensure a pending sender_permission exists if user hasn't decided yet
        existing_perm = (
            supabase_client.table("sender_permissions")
            .select("id")
            .eq("user_id", user_id)
            .eq("sender_id", sender_row["id"])
            .limit(1)
            .execute()
        )
        if not existing_perm or not existing_perm.data:
            supabase_client.table("sender_permissions").insert(
                {
                    "user_id": user_id,
                    "sender_id": sender_row["id"],
                    "status": "pending",
                    "assigned_category": suggested_cat,
                    "is_manual": False,
                    "updated_by": user_id,
                }
            ).execute()

    write_audit_log(
        actor_user_id=user_id,
        action="senders.discovered",
        resource_type="email_connection",
        resource_id=connection["id"],
        metadata={"discovered_senders": len(discovered), "scanned_messages": len(msg_ids)},
    )
    set_progress(user_id, "discover", 100, "Senders ready!")
    return discovered


async def sync_connection_messages(
    *,
    user_id: str,
    connection: dict[str, Any],
    supabase_client: Any,
    gmail_api: Any = gmail_client,
    max_initial: int = 120,
    backfill_days: int = 90,
    sender_email: str | None = None,
) -> dict[str, int]:
    """
    Stage 2 — Backend-Enforced Sender Approval Gate (PRD §7.2).
    - Initial / per-sender backfill scans 90 days (3 months past) of approved senders.
    - Subsequent scans use incremental gmail_history_id (~1-2s).
    - Pre-AI noise filter skips obvious non-obligations before queueing for Gemini.
    """
    if connection.get("sync_status") == "disconnected":
        return {"queued": 0, "skipped_unapproved": 0, "ignored_noise": 0, "already_seen": 0}

    access_token = await gmail_api.get_valid_access_token(connection, supabase_client)
    history_id = connection.get("gmail_history_id")
    last_synced_at = connection.get("last_synced_at")
    new_history_id: str | None = None

    # Load user's sender permission map keyed by lowercase email_address (scoped to this connection)
    perms_resp = (
        supabase_client.table("sender_permissions")
        .select("status, senders!inner(id, email_address, connection_id)")
        .eq("user_id", user_id)
        .execute()
    )
    permission_by_email: dict[str, tuple[str, str]] = {}
    approved_addresses: list[str] = []
    for row in perms_resp.data or []:
        sender_info = row.get("senders") or {}
        if sender_info.get("connection_id") and sender_info.get("connection_id") != connection["id"]:
            continue
        addr = (sender_info.get("email_address") or "").lower()
        if addr:
            permission_by_email[addr] = (row["status"], sender_info["id"])
            if row["status"] == "approved":
                approved_addresses.append(addr)

    msg_ids: list[str] = []
    if sender_email:
        # Fast targeted 90-day backfill for a single newly approved sender
        target_addr = sender_email.strip().lower()
        msg_ids = await gmail_api.list_message_ids(
            access_token,
            max_results=30,
            query=f"from:{target_addr} newer_than:{backfill_days}d",
        )
    else:
        if history_id and last_synced_at:
            try:
                msg_ids, new_history_id = await gmail_api.list_history_message_ids(access_token, history_id)
            except Exception:
                msg_ids = []

        # Also backfill any approved sender that has 0 synced messages in email_messages yet
        if approved_addresses:
            synced_rows = (
                supabase_client.table("email_messages")
                .select("from_address")
                .eq("connection_id", connection["id"])
                .execute()
                .data
                or []
            )
            already_synced_addrs = {(r.get("from_address") or "").lower() for r in synced_rows}
            unbackfilled = [a for a in approved_addresses if a not in already_synced_addrs]
            if unbackfilled:
                from_clause = " OR ".join(f"from:{addr}" for addr in unbackfilled[:20])
                backfill_ids = await gmail_api.list_message_ids(
                    access_token,
                    max_results=max_initial,
                    query=f"({from_clause}) newer_than:{backfill_days}d",
                )
                msg_ids = list(dict.fromkeys([*msg_ids, *backfill_ids]))

        # Fallback backfill if nothing from history and nothing from unbackfilled senders
        if not msg_ids:
            if approved_addresses:
                from_clause = " OR ".join(f"from:{addr}" for addr in approved_addresses[:25])
                query = f"({from_clause}) newer_than:{backfill_days}d"
            else:
                query = "newer_than:14d"
            msg_ids = await gmail_api.list_message_ids(access_token, max_results=max_initial, query=query)
            profile = await gmail_api.fetch_gmail_profile(access_token)
            new_history_id = profile.get("historyId")

    counts = {"queued": 0, "skipped_unapproved": 0, "ignored_noise": 0, "already_seen": 0}

    for msg_id in msg_ids:
        existing_msg = (
            supabase_client.table("email_messages")
            .select("id, from_address")
            .eq("connection_id", connection["id"])
            .eq("gmail_message_id", msg_id)
            .limit(1)
            .execute()
        )
        if existing_msg and existing_msg.data:
            existing_row = existing_msg.data[0]
            existing_addr = (existing_row.get("from_address") or "").lower()
            if permission_by_email.get(existing_addr, ("unregistered", None))[0] == "approved":
                # Promote previously skipped_unapproved message if user just approved this sender
                promoted = (
                    supabase_client.table("email_processing_records")
                    .update({"status": "queued", "sender_permission_snapshot": "approved"})
                    .eq("email_message_id", existing_row["id"])
                    .eq("status", "skipped_unapproved")
                    .execute()
                )
                if promoted and promoted.data:
                    counts["queued"] += 1
                    continue
            counts["already_seen"] += 1
            continue

        meta = None
        for attempt in range(2):
            try:
                meta = await gmail_api.fetch_message_metadata(access_token, msg_id)
                break
            except Exception:
                if attempt == 0:
                    await asyncio.sleep(0.4)
        if not meta:
            continue
        headers = _extract_headers(meta)
        from_email, from_name, _ = parse_sender_header(headers.get("from", ""))
        received_iso = _parse_email_date(headers.get("date"), meta.get("internalDate"))

        perm_status, sender_id = permission_by_email.get(from_email, ("unregistered", None))

        # Store minimal metadata row (no body!)
        msg_resp = (
            supabase_client.table("email_messages")
            .insert(
                {
                    "user_id": user_id,
                    "connection_id": connection["id"],
                    "sender_id": sender_id,
                    "gmail_message_id": msg_id,
                    "gmail_thread_id": meta.get("threadId", msg_id),
                    "from_address": from_email or headers.get("from", "unknown"),
                    "from_name": from_name or None,
                    "subject": headers.get("subject"),
                    "snippet": meta.get("snippet"),
                    "received_at": received_iso,
                    "gmail_permalink": f"https://mail.google.com/mail/u/0/#inbox/{msg_id}",
                }
            )
            .execute()
        )
        email_msg_row = msg_resp.data[0]

        # HARD BACKEND GATE: unapproved senders are NEVER eligible for body fetch or AI processing
        if perm_status != "approved":
            supabase_client.table("email_processing_records").insert(
                {
                    "user_id": user_id,
                    "email_message_id": email_msg_row["id"],
                    "sender_permission_snapshot": perm_status,
                    "status": "skipped_unapproved",
                }
            ).execute()
            counts["skipped_unapproved"] += 1
            continue

        # Pre-AI noise filter: skip obvious non-obligations before queueing for Gemini
        if is_obvious_non_obligation(headers.get("subject"), meta.get("snippet")):
            supabase_client.table("email_processing_records").insert(
                {
                    "user_id": user_id,
                    "email_message_id": email_msg_row["id"],
                    "sender_permission_snapshot": "approved",
                    "status": "ignored",
                    "action_type": "none",
                }
            ).execute()
            counts["ignored_noise"] += 1
            continue

        supabase_client.table("email_processing_records").insert(
            {
                "user_id": user_id,
                "email_message_id": email_msg_row["id"],
                "sender_permission_snapshot": "approved",
                "status": "queued",
            }
        ).execute()
        counts["queued"] += 1

    update_payload: dict[str, Any] = {
        "last_synced_at": datetime.now(timezone.utc).isoformat(),
        "sync_status": "connected",
        "last_error": None,
    }
    if new_history_id:
        update_payload["gmail_history_id"] = str(new_history_id)

    supabase_client.table("email_connections").update(update_payload).eq("id", connection["id"]).execute()
    return counts
