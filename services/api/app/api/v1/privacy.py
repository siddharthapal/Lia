from datetime import datetime, timezone
import logging
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
import httpx
from pydantic import BaseModel

from app.core.audit import write_audit_log
from app.core.security import AuthenticatedUser, decrypt_secret, get_current_user
from app.core.supabase import get_supabase_admin

logger = logging.getLogger("lia.privacy")

router = APIRouter(tags=["privacy"])


class DeleteAccountRequest(BaseModel):
    confirm_email: str


@router.get("/privacy/export")
async def export_user_data(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    """PIPEDA Data Portability Export — returns all structured user data (never OAuth secrets or raw email bodies)."""
    client = get_supabase_admin()
    uid = current_user.user_id

    profile = (
        client.table("users")
        .select("id, email, full_name, timezone, default_currency, plan, notification_prefs, created_at, updated_at")
        .eq("id", uid)
        .limit(1)
        .execute()
        .data
        or []
    )
    households = (
        client.table("household_members")
        .select("role, joined_at, households(id, name, timezone, created_at)")
        .eq("user_id", uid)
        .execute()
        .data
        or []
    )
    connections = (
        client.table("email_connections")
        .select("id, provider, email_address, scopes, sync_status, last_synced_at, created_at")
        .eq("user_id", uid)
        .execute()
        .data
        or []
    )
    senders = (
        client.table("senders")
        .select("id, email_address, domain, display_name, message_count, suggested_category, sender_permissions(status, assigned_category, updated_at)")
        .eq("user_id", uid)
        .execute()
        .data
        or []
    )
    obligations = (
        client.table("obligations")
        .select(
            "*, task_details!task_details_obligation_id_fkey(*), event_details(*), bill_details(*), renewal_details(*)"
        )
        .eq("owner_user_id", uid)
        .execute()
        .data
        or []
    )
    notifications = (
        client.table("notifications")
        .select("id, type, channel, title, body, scheduled_for, sent_at, read_at, status, created_at")
        .eq("user_id", uid)
        .order("created_at", desc=True)
        .limit(200)
        .execute()
        .data
        or []
    )
    audit_logs = (
        client.table("audit_logs")
        .select("id, action, resource_type, resource_id, metadata, created_at")
        .eq("actor_user_id", uid)
        .order("created_at", desc=True)
        .limit(200)
        .execute()
        .data
        or []
    )

    write_audit_log(
        actor_user_id=uid,
        action="privacy.export",
        resource_type="user",
        resource_id=uid,
        metadata={"obligations_count": len(obligations), "senders_count": len(senders)},
    )

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "privacy_notice": (
            "LifeAdmin processes approved email bodies strictly in memory and never stores raw email "
            "bodies in our database. Encrypted OAuth tokens are excluded from this export."
        ),
        "profile": profile[0] if profile else None,
        "households": households,
        "gmail_connections": connections,
        "senders": senders,
        "obligations": obligations,
        "notifications": notifications,
        "audit_logs": audit_logs,
    }


@router.delete("/account")
@router.delete("/privacy/account")
async def delete_my_account(
    payload: DeleteAccountRequest,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    """PIPEDA Right to Erasure — revokes Gmail OAuth tokens, deletes all user data, and deletes Auth account."""
    client = get_supabase_admin()
    uid = current_user.user_id

    profile_rows = (
        client.table("users")
        .select("id, email")
        .eq("id", uid)
        .limit(1)
        .execute()
        .data
        or []
    )
    actual_email = (profile_rows[0]["email"] if profile_rows else (current_user.email or "")).strip().lower()
    if payload.confirm_email.strip().lower() != actual_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirmation email does not match your account email.",
        )

    # 1. Best-effort revoke all Gmail OAuth tokens at Google
    conns = (
        client.table("email_connections")
        .select("id, encrypted_refresh_token, encrypted_access_token")
        .eq("user_id", uid)
        .execute()
        .data
        or []
    )
    async with httpx.AsyncClient(timeout=8.0) as http:
        for conn in conns:
            for key in ("encrypted_refresh_token", "encrypted_access_token"):
                enc = conn.get(key)
                if not enc:
                    continue
                try:
                    raw_tok = decrypt_secret(enc)
                    await http.post(
                        "https://oauth2.googleapis.com/revoke",
                        params={"token": raw_tok},
                        headers={"content-type": "application/x-www-form-urlencoded"},
                    )
                except Exception as exc:
                    logger.warning("Best-effort Google token revoke failed: %s", exc)

    # 2. Deactivate push tokens and clean up owned empty households
    client.table("device_push_tokens").delete().eq("user_id", uid).execute()
    owned_hhs = (
        client.table("households")
        .select("id")
        .eq("created_by", uid)
        .execute()
        .data
        or []
    )
    for hh in owned_hhs:
        members = (
            client.table("household_members")
            .select("user_id")
            .eq("household_id", hh["id"])
            .neq("user_id", uid)
            .execute()
            .data
            or []
        )
        if not members:
            client.table("households").delete().eq("id", hh["id"]).execute()

    # 3. Delete public.users (cascades obligations, connections, senders, notifications, memberships)
    client.table("users").delete().eq("id", uid).execute()

    # 4. Delete Supabase Auth user
    try:
        client.auth.admin.delete_user(uid)
    except Exception as exc:
        logger.warning("Supabase auth.admin.delete_user failed for %s: %s", uid, exc)

    return {"deleted": True, "user_id": uid}
