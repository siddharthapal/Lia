import asyncio
from datetime import date, datetime, timezone
import re
from typing import Any

from app.core.progress import set_progress
from app.services.ai.extractor import GEMINI_MODEL, extract_from_email_with_gemini
from app.services.ai.parser import extract_clean_body_from_gmail_payload
from app.services.ai.validator import validate_and_score_extraction
from app.services.gmail import client as gmail_client

_VENDOR_STOPWORDS = {
    "the", "for", "from", "your", "with", "into", "bill", "bills", "monthly",
    "payment", "payments", "statement", "invoice", "utility", "utilities",
    "wireless", "internet", "account", "accounts", "auto", "autopay", "pay",
    "paid", "received", "confirmed", "confirmation", "processed", "thank",
    "you", "canada", "inc", "ltd", "corp", "communications", "services",
    "service", "online", "banking", "credit", "card", "electricity", "hydro",
    "energy", "water", "sewer", "transfer", "etransfer", "sent", "due", "new",
}
_KEEP_SHORT_VENDORS = {"nb", "td", "rbc", "bmo", "cibc", "hsbc", "bell", "fido"}
_PAYMENT_CONFIRM_PHRASES = (
    "payment received",
    "payment confirmed",
    "payment confirmation",
    "thank you for your payment",
    "payment processed",
    "bill payment",
    "autopay processed",
    "auto-pay processed",
    "e-transfer sent",
    "payment to ",
)
_NEW_STATEMENT_PHRASES = (
    "statement is ready",
    "bill is ready",
    "amount due",
    "balance due",
    "minimum payment due",
)


def _dates_within_window(d1: str | None, d2: str | None, days: int = 14) -> bool:
    if not d1 or not d2:
        return True
    try:
        delta = abs((date.fromisoformat(d1[:10]) - date.fromisoformat(d2[:10])).days)
        return delta <= days
    except ValueError:
        return False


def _vendor_tokens(*texts: str | None) -> set[str]:
    tokens: set[str] = set()
    for text in texts:
        if not text:
            continue
        for tok in re.findall(r"[a-z0-9]+", text.lower()):
            if tok in _VENDOR_STOPWORDS:
                continue
            if len(tok) >= 3 or tok in _KEEP_SHORT_VENDORS:
                tokens.add(tok)
    return tokens


def is_payment_confirmation_extraction(payload: dict[str, Any], action_type: str) -> bool:
    if payload.get("extraction_type") != "bill":
        return False
    if action_type == "complete":
        return True
    blob = f"{payload.get('title') or ''} {payload.get('description') or ''}".lower()
    if any(p in blob for p in _NEW_STATEMENT_PHRASES):
        return False
    return any(p in blob for p in _PAYMENT_CONFIRM_PHRASES)


def match_unpaid_bill_for_payment(
    candidates: list[dict[str, Any]],
    payload: dict[str, Any],
    payment_date_str: str | None = None,
) -> dict[str, Any] | None:
    """
    Reconcile a bill payment confirmation against an open unpaid bill:
    - Exact amount match within $0.01
    - Vendor token overlap (handles bank bill-payment receipts like 'Bill payment to Rogers')
    - Payment date within [-5, +35] days of the open bill's due_date (or created_at fallback)
    - FIFO tie-breaker: oldest unpaid bill first when multiple cycles share the same amount
    """
    new_amount = payload.get("amount")
    if new_amount is None:
        return None
    try:
        pay_amt = float(new_amount)
    except (TypeError, ValueError):
        return None

    pay_date_raw = payment_date_str or payload.get("due_date")
    pay_date: date | None = None
    if pay_date_raw:
        try:
            pay_date = date.fromisoformat(str(pay_date_raw)[:10])
        except ValueError:
            pay_date = None

    pay_tokens = _vendor_tokens(
        payload.get("provider_name"),
        payload.get("title"),
        payload.get("description"),
    )
    if not pay_tokens:
        return None

    matches: list[tuple[str, dict[str, Any]]] = []
    for ob in candidates:
        if ob.get("type") != "bill" or ob.get("status") not in ("pending", "in_progress"):
            continue

        bd = ob.get("bill_details")
        existing_amt = (bd[0] if isinstance(bd, list) and bd else (bd or {})).get("amount")
        if existing_amt is None:
            continue
        try:
            if abs(float(existing_amt) - pay_amt) > 0.01:
                continue
        except (TypeError, ValueError):
            continue

        ob_tokens = _vendor_tokens(ob.get("provider_name"), ob.get("title"))
        if not (pay_tokens & ob_tokens):
            continue

        bill_ref_raw = ob.get("due_date") or ob.get("created_at")
        if pay_date and bill_ref_raw:
            try:
                bill_d = date.fromisoformat(str(bill_ref_raw)[:10])
                delta_days = (pay_date - bill_d).days
                # Allow paying up to 15 days before due date and up to 35 days after due date
                if delta_days < -15 or delta_days > 35:
                    continue
            except ValueError:
                pass

        sort_key = str(ob.get("due_date") or ob.get("created_at") or "9999-12-31")[:10]
        matches.append((sort_key, ob))

    if not matches:
        return None
    matches.sort(key=lambda item: item[0])
    return matches[0][1]


def find_matching_obligation(
    *,
    user_id: str,
    gmail_thread_id: str | None,
    payload: dict[str, Any],
    supabase_client: Any,
    action_type: str = "create",
    email_received_at: str | None = None,
) -> dict[str, Any] | None:
    """
    Duplicate & Change Detection (PRD §6.4–§6.5) + 35-Day Bill-to-Payment Reconciliation.
    Matches existing active obligations by thread ID, payment reconciliation, or type+provider+date window.
    """
    # 1. Thread match via email_messages -> obligation_sources
    if gmail_thread_id:
        thread_msgs = (
            supabase_client.table("email_messages")
            .select("id")
            .eq("user_id", user_id)
            .eq("gmail_thread_id", gmail_thread_id)
            .execute()
        )
        msg_ids = [m["id"] for m in (thread_msgs.data or [])]
        if msg_ids:
            sources = (
                supabase_client.table("obligation_sources")
                .select("obligation_id")
                .in_("email_message_id", msg_ids)
                .limit(1)
                .execute()
            )
            if sources and sources.data:
                ob_resp = (
                    supabase_client.table("obligations")
                    .select("*")
                    .eq("id", sources.data[0]["obligation_id"])
                    .eq("owner_user_id", user_id)
                    .limit(1)
                    .execute()
                )
                if ob_resp and ob_resp.data:
                    return ob_resp.data[0]

    # 2. Attribute match: same type + provider/title overlap + date window
    ext_type = payload.get("extraction_type")
    if ext_type not in ("task", "event", "bill", "renewal"):
        return None

    candidates = (
        supabase_client.table("obligations")
        .select("*, bill_details(amount)")
        .eq("owner_user_id", user_id)
        .eq("type", ext_type)
        .execute()
    )
    candidate_rows = candidates.data or []

    # 2a. Bill-to-Payment Reconciliation (up to 35 days after due date, exact amount + vendor tokens, FIFO)
    if is_payment_confirmation_extraction(payload, action_type):
        reconciled = match_unpaid_bill_for_payment(
            candidate_rows,
            payload,
            payment_date_str=email_received_at or payload.get("due_date"),
        )
        if reconciled:
            return reconciled

    provider = (payload.get("provider_name") or "").lower().strip()
    title = (payload.get("title") or "").lower().strip()
    due_date = payload.get("due_date")
    new_amount = payload.get("amount")

    for ob in candidate_rows:
        if ob.get("status") in ("dismissed",):
            continue
        ob_title = (ob.get("title") or "").lower()
        name_match = (provider and provider in ob_title) or (title and title == ob_title)
        if not (name_match and _dates_within_window(ob.get("due_date"), due_date, days=14)):
            continue

        # An already-paid bill on a different date is a separate payment (even if same amount)
        if ext_type == "bill" and ob.get("status") == "paid":
            different_date = bool(ob.get("due_date") and due_date and str(ob.get("due_date"))[:10] != str(due_date)[:10])
            bd = ob.get("bill_details")
            existing_amt = (bd[0] if isinstance(bd, list) and bd else (bd or {})).get("amount")
            different_amount = (
                existing_amt is not None
                and new_amount is not None
                and abs(float(existing_amt) - float(new_amount)) > 0.01
            )
            if different_date or different_amount:
                continue

        return ob

    return None


def _link_obligation_source(
    supabase_client: Any,
    obligation_id: str,
    email_message_id: str,
    relationship: str,
) -> None:
    supabase_client.table("obligation_sources").upsert(
        {
            "obligation_id": obligation_id,
            "email_message_id": email_message_id,
            "relationship": relationship,
        },
        on_conflict="obligation_id,email_message_id",
    ).execute()


def _cancel_pending_notifications(supabase_client: Any, obligation_id: str) -> None:
    supabase_client.table("notifications").update({"status": "cancelled"}).eq(
        "obligation_id", obligation_id
    ).eq("status", "pending").execute()


def materialize_obligation_from_payload(
    *,
    user_id: str,
    email_message_id: str | None,
    payload: dict[str, Any],
    action_type: str,
    existing_obligation: dict[str, Any] | None,
    supabase_client: Any,
) -> tuple[str | None, str]:
    """
    Apply an extraction to the Central Obligation model.
    Returns (obligation_id, outcome) where outcome is created|updated|cancelled|completed|duplicate|skipped.
    """
    ext_type = payload.get("extraction_type")
    if ext_type not in ("task", "event", "bill", "renewal"):
        return None, "skipped"

    # Handle changes to an existing obligation (PRD §6.5)
    if existing_obligation:
        ob_id = existing_obligation["id"]
        if action_type == "duplicate":
            if email_message_id:
                _link_obligation_source(supabase_client, ob_id, email_message_id, "reminder")
            return ob_id, "duplicate"

        if action_type == "cancel":
            supabase_client.table("obligations").update({"status": "cancelled"}).eq("id", ob_id).execute()
            if ext_type == "event":
                supabase_client.table("event_details").update({"event_status": "cancelled"}).eq(
                    "obligation_id", ob_id
                ).execute()
            elif ext_type == "renewal":
                supabase_client.table("renewal_details").update({"renewal_status": "cancelled"}).eq(
                    "obligation_id", ob_id
                ).execute()
            _cancel_pending_notifications(supabase_client, ob_id)
            if email_message_id:
                _link_obligation_source(supabase_client, ob_id, email_message_id, "cancelled_by")
            return ob_id, "cancelled"

        if action_type == "complete" or is_payment_confirmation_extraction(payload, action_type):
            new_status = "paid" if ext_type == "bill" else "completed"
            supabase_client.table("obligations").update({"status": new_status}).eq("id", ob_id).execute()
            if ext_type == "bill":
                supabase_client.table("bill_details").update(
                    {"payment_status": "paid", "paid_at": datetime.now(timezone.utc).isoformat()}
                ).eq("obligation_id", ob_id).execute()
            _cancel_pending_notifications(supabase_client, ob_id)
            if email_message_id:
                _link_obligation_source(supabase_client, ob_id, email_message_id, "confirmed_by")
            return ob_id, "completed"

        # Default: update existing obligation (e.g., dentist reschedule or updated bill amount)
        ob_updates: dict[str, Any] = {}
        if payload.get("due_date"):
            ob_updates["due_date"] = payload["due_date"]
        if payload.get("title"):
            ob_updates["title"] = payload["title"]
        if payload.get("description"):
            ob_updates["description"] = payload["description"]
        if ob_updates:
            supabase_client.table("obligations").update(ob_updates).eq("id", ob_id).execute()

        if ext_type == "event" and payload.get("start_at"):
            ev_upd: dict[str, Any] = {"start_at": payload["start_at"], "event_status": "rescheduled"}
            if payload.get("end_at"):
                ev_upd["end_at"] = payload["end_at"]
            if payload.get("location"):
                ev_upd["location"] = payload["location"]
            supabase_client.table("event_details").update(ev_upd).eq("obligation_id", ob_id).execute()
        elif ext_type == "bill" and payload.get("amount") is not None:
            supabase_client.table("bill_details").update({"amount": payload["amount"]}).eq(
                "obligation_id", ob_id
            ).execute()

        if email_message_id:
            _link_obligation_source(supabase_client, ob_id, email_message_id, "updated_by")
        return ob_id, "updated"

    # Create brand-new Obligation + matching type detail row (PRD §8.2)
    initial_status = "pending"
    if action_type == "complete":
        initial_status = "paid" if ext_type == "bill" else "completed"
    elif action_type == "cancel":
        initial_status = "cancelled"

    ob_resp = (
        supabase_client.table("obligations")
        .insert(
            {
                "owner_user_id": user_id,
                "assigned_user_id": user_id,
                "type": ext_type,
                "category": payload["category"],
                "title": payload["title"],
                "description": payload.get("description"),
                "status": initial_status,
                "priority": payload.get("priority", "medium"),
                "due_date": payload.get("due_date"),
                "visibility": "private",
                "created_via": "ai",
            }
        )
        .execute()
    )
    ob_id = ob_resp.data[0]["id"]

    if ext_type == "task":
        supabase_client.table("task_details").insert(
            {
                "obligation_id": ob_id,
                "action_description": payload.get("description") or payload["title"],
            }
        ).execute()
    elif ext_type == "event":
        start_at = payload.get("start_at") or (
            f"{payload['due_date']}T09:00:00+00:00" if payload.get("due_date") else datetime.now(timezone.utc).isoformat()
        )
        supabase_client.table("event_details").insert(
            {
                "obligation_id": ob_id,
                "start_at": start_at,
                "end_at": payload.get("end_at"),
                "location": payload.get("location"),
                "provider_name": payload.get("provider_name"),
                "booking_ref": payload.get("booking_ref"),
                "event_status": "scheduled",
            }
        ).execute()
    elif ext_type == "bill":
        supabase_client.table("bill_details").insert(
            {
                "obligation_id": ob_id,
                "provider_name": payload.get("provider_name") or payload["title"],
                "amount": payload.get("amount"),
                "currency": payload.get("currency", "CAD"),
                "account_ref": payload.get("account_ref"),
                "payment_status": "paid" if initial_status == "paid" else "unpaid",
            }
        ).execute()
    elif ext_type == "renewal":
        supabase_client.table("renewal_details").insert(
            {
                "obligation_id": ob_id,
                "provider_name": payload.get("provider_name") or payload["title"],
                "service_name": payload["title"],
                "amount": payload.get("amount"),
                "currency": payload.get("currency", "CAD"),
                "renewal_date": payload.get("due_date") or date.today().isoformat(),
                "recurrence_rule": payload.get("recurrence_rule"),
                "renewal_status": "active",
            }
        ).execute()

    if email_message_id:
        _link_obligation_source(supabase_client, ob_id, email_message_id, "created_by")

    return ob_id, "created"


async def process_queued_approved_emails(
    *,
    user_id: str,
    supabase_client: Any,
    gmail_api: Any = gmail_client,
    extractor_fn: Any = extract_from_email_with_gemini,
    limit: int = 15,
) -> dict[str, int]:
    """
    Process queued approved emails through the AI Intelligence pipeline.
    Re-verifies sender approval on the backend before fetching any email body.
    """
    summary = {
        "processed": 0,
        "obligations_created": 0,
        "obligations_updated": 0,
        "needs_review": 0,
        "duplicates": 0,
        "skipped_unapproved": 0,
        "failed": 0,
    }

    queued_resp = (
        supabase_client.table("email_processing_records")
        .select("*, email_messages!inner(*)")
        .eq("user_id", user_id)
        .in_("status", ["queued", "failed"])
        .lt("retry_count", 3)
        .limit(limit)
        .execute()
    )
    records = queued_resp.data or []
    if not records:
        return summary

    conn_resp = (
        supabase_client.table("email_connections")
        .select("*")
        .eq("user_id", user_id)
        .neq("sync_status", "disconnected")
        .execute()
    )
    conns = conn_resp.data or []
    if not conns:
        return summary

    tokens_by_conn_id: dict[str, str] = {}
    for c in conns:
        try:
            tokens_by_conn_id[c["id"]] = await gmail_api.get_valid_access_token(c, supabase_client)
        except Exception:
            continue
    if not tokens_by_conn_id:
        return summary
    fallback_token = next(iter(tokens_by_conn_id.values()))

    # Re-verify current approved sender list (PRD §7.2 Stage 2 rule #3)
    perms_resp = (
        supabase_client.table("sender_permissions")
        .select("status, senders!inner(email_address)")
        .eq("user_id", user_id)
        .eq("status", "approved")
        .execute()
    )
    approved_emails = {
        (row.get("senders") or {}).get("email_address", "").lower()
        for row in (perms_resp.data or [])
    }

    sem = asyncio.Semaphore(5)
    total_recs = max(1, len(records))
    completed_recs = 0
    set_progress(user_id, "scan", 35, f"Analyzing approved emails (0/{len(records)})...")

    async def _fetch_and_extract(rec: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None, dict[str, Any] | None, Exception | None]:
        nonlocal completed_recs
        email_msg = rec["email_messages"]
        from_addr = (email_msg.get("from_address") or "").lower()
        if from_addr not in approved_emails:
            return rec, None, None, PermissionError("revoked")
        async with sem:
            try:
                msg_token = tokens_by_conn_id.get(email_msg.get("connection_id") or "", fallback_token)
                full_msg = await gmail_api.fetch_message_full(msg_token, email_msg["gmail_message_id"])
                body_text = extract_clean_body_from_gmail_payload(full_msg)
                ai_result, token_usage = await extractor_fn(
                    from_address=from_addr,
                    from_name=email_msg.get("from_name"),
                    subject=email_msg.get("subject"),
                    received_at=email_msg.get("received_at", datetime.now(timezone.utc).isoformat()),
                    body_text=body_text,
                )
                del body_text
                del full_msg
                completed_recs += 1
                set_progress(
                    user_id,
                    "scan",
                    35 + int((completed_recs / total_recs) * 55),
                    f"Analyzing approved emails ({completed_recs}/{total_recs})...",
                )
                return rec, ai_result, token_usage, None
            except Exception as exc:
                completed_recs += 1
                return rec, None, None, exc

    # Run Gmail body fetch + Gemini extraction concurrently (5 in flight), then apply DB updates sequentially for dedup safety
    results = await asyncio.gather(*(_fetch_and_extract(rec) for rec in records))

    for rec, ai_result, token_usage, err in results:
        email_msg = rec["email_messages"]

        if isinstance(err, PermissionError):
            supabase_client.table("email_processing_records").update(
                {"status": "skipped_unapproved", "sender_permission_snapshot": "revoked"}
            ).eq("id", rec["id"]).execute()
            summary["skipped_unapproved"] += 1
            continue

        if err is not None or ai_result is None:
            supabase_client.table("email_processing_records").update(
                {
                    "status": "failed",
                    "error_message": str(err)[:500],
                    "retry_count": int(rec.get("retry_count", 0)) + 1,
                }
            ).eq("id", rec["id"]).execute()
            summary["failed"] += 1
            continue

        try:
            action_type = ai_result.get("action_type", "info_only")
            ai_summary = ai_result.get("ai_summary", "")
            detected_category = ai_result.get("detected_category")
            raw_extractions = ai_result.get("extractions") or []

            record_final_status = "processed" if raw_extractions else "ignored"

            for raw_ext in raw_extractions:
                sanitized, flags, conf_score, conf_tier = validate_and_score_extraction(
                    raw_ext, sender_approved=True
                )

                existing_ob = find_matching_obligation(
                    user_id=user_id,
                    gmail_thread_id=email_msg.get("gmail_thread_id"),
                    payload=sanitized,
                    supabase_client=supabase_client,
                    action_type=action_type,
                    email_received_at=email_msg.get("received_at"),
                )

                linked_ob_id: str | None = None
                review_status = "needs_review"

                if action_type in ("info_only", "none"):
                    # Promotional/informational notices (e.g. webinars, newsletters) must NOT create obligations
                    review_status = "dismissed"
                elif conf_tier == "high" and sanitized["extraction_type"] != "info":
                    linked_ob_id, outcome = materialize_obligation_from_payload(
                        user_id=user_id,
                        email_message_id=email_msg["id"],
                        payload=sanitized,
                        action_type=action_type,
                        existing_obligation=existing_ob,
                        supabase_client=supabase_client,
                    )
                    review_status = "auto_applied"
                    if outcome == "created":
                        summary["obligations_created"] += 1
                    elif outcome in ("updated", "cancelled", "completed"):
                        summary["obligations_updated"] += 1
                    elif outcome == "duplicate":
                        summary["duplicates"] += 1
                elif conf_tier == "medium" or (
                    conf_tier == "low" and sanitized["extraction_type"] != "info" and sanitized.get("due_date")
                ):
                    review_status = "needs_review"
                    record_final_status = "needs_review"
                    summary["needs_review"] += 1
                else:
                    review_status = "dismissed"

                supabase_client.table("extracted_information").insert(
                    {
                        "user_id": user_id,
                        "email_message_id": email_msg["id"],
                        "processing_record_id": rec["id"],
                        "extraction_type": sanitized["extraction_type"],
                        "category": sanitized["category"],
                        "extracted_payload": {**sanitized, "action_type": action_type},
                        "validation_flags": flags,
                        "confidence_score": conf_score,
                        "confidence_tier": conf_tier,
                        "review_status": review_status,
                        "linked_obligation_id": linked_ob_id,
                    }
                ).execute()

            supabase_client.table("email_processing_records").update(
                {
                    "status": record_final_status,
                    "ai_summary": ai_summary,
                    "detected_category": detected_category,
                    "action_type": action_type,
                    "model_used": GEMINI_MODEL,
                    "token_usage": token_usage,
                    "processed_at": datetime.now(timezone.utc).isoformat(),
                    "error_message": None,
                }
            ).eq("id", rec["id"]).execute()
            summary["processed"] += 1

        except Exception as exc:
            supabase_client.table("email_processing_records").update(
                {
                    "status": "failed",
                    "error_message": str(exc)[:500],
                    "retry_count": int(rec.get("retry_count", 0)) + 1,
                }
            ).eq("id", rec["id"]).execute()
            summary["failed"] += 1

    set_progress(user_id, "scan", 100, "Scan complete!")
    return summary
