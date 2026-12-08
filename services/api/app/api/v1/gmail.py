import base64
import json
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse

from app.core.audit import write_audit_log
from app.core.config import settings
from app.core.security import AuthenticatedUser, decrypt_secret, encrypt_secret, get_current_user
from app.core.supabase import get_supabase_admin
from app.services.gmail.client import (
    GMAIL_SCOPES,
    build_gmail_auth_url,
    exchange_code_for_tokens,
    fetch_gmail_profile,
    revoke_google_token,
)
from app.services.gmail.sync import sync_connection_messages

router = APIRouter(prefix="/gmail", tags=["gmail"])


@router.post("/oauth/start")
async def start_gmail_oauth(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, str]:
    try:
        auth_url = build_gmail_auth_url(current_user.user_id)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    return {"auth_url": auth_url}


@router.get("/oauth/callback")
async def gmail_oauth_callback(
    code: str = Query(...),
    state: str = Query(...),
):
    from app.services.gmail.client import verify_oauth_state

    try:
        user_id = verify_oauth_state(state)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid OAuth state") from exc

    tokens = await exchange_code_for_tokens(code)
    access_token = tokens["access_token"]
    refresh_token = tokens.get("refresh_token", "")
    expires_in = int(tokens.get("expires_in", 3600))
    expires_at = (datetime.now(timezone.utc) + timedelta(seconds=expires_in)).isoformat()

    profile = await fetch_gmail_profile(access_token)
    gmail_email = profile.get("emailAddress", "").lower()
    history_id = str(profile.get("historyId", "")) or None

    client = get_supabase_admin()
    existing = (
        client.table("email_connections")
        .select("id, refresh_token_enc")
        .eq("user_id", user_id)
        .eq("email_address", gmail_email)
        .limit(1)
        .execute()
    )
    existing_row = existing.data[0] if existing and existing.data else None

    refresh_enc = (
        encrypt_secret(refresh_token)
        if refresh_token
        else (existing_row["refresh_token_enc"] if existing_row else encrypt_secret(""))
    )

    conn_resp = (
        client.table("email_connections")
        .upsert(
            {
                "user_id": user_id,
                "provider": "gmail",
                "email_address": gmail_email,
                "access_token_enc": encrypt_secret(access_token),
                "refresh_token_enc": refresh_enc,
                "token_expires_at": expires_at,
                "scopes": GMAIL_SCOPES,
                "gmail_history_id": history_id,
                "sync_status": "connected",
                "last_error": None,
            },
            on_conflict="user_id,email_address",
        )
        .execute()
    )
    conn = conn_resp.data[0]

    write_audit_log(
        actor_user_id=user_id,
        action="gmail.connected",
        resource_type="email_connection",
        resource_id=conn["id"],
        metadata={"email_address": gmail_email},
    )

    return RedirectResponse(url=f"{settings.mobile_oauth_redirect_uri}?status=connected&email={gmail_email}")


@router.get("/status")
async def get_gmail_status(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    resp = (
        client.table("email_connections")
        .select("id, provider, email_address, sync_status, last_synced_at, last_error, created_at")
        .eq("user_id", current_user.user_id)
        .neq("sync_status", "disconnected")
        .order("created_at")
        .execute()
    )
    connections = resp.data or []
    return {
        "connected": len(connections) > 0,
        "connection": connections[0] if connections else None,
        "connections": connections,
    }


@router.post("/sync")
async def trigger_gmail_sync(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    connection_id: str | None = Query(default=None),
) -> dict[str, Any]:
    client = get_supabase_admin()
    query = (
        client.table("email_connections")
        .select("*")
        .eq("user_id", current_user.user_id)
        .neq("sync_status", "disconnected")
    )
    if connection_id:
        query = query.eq("id", connection_id)
    conns = query.execute().data or []
    if not conns:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No active Gmail connection")

    totals = {"queued": 0, "skipped_unapproved": 0, "ignored_noise": 0, "already_seen": 0}
    for conn in conns:
        counts = await sync_connection_messages(
            user_id=current_user.user_id,
            connection=conn,
            supabase_client=client,
        )
        for k in totals:
            totals[k] += counts.get(k, 0)
    return {"status": "ok", "accounts_synced": len(conns), **totals}


@router.delete("/disconnect")
async def disconnect_gmail(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    connection_id: str | None = Query(default=None),
) -> dict[str, str]:
    client = get_supabase_admin()
    query = (
        client.table("email_connections")
        .select("*")
        .eq("user_id", current_user.user_id)
        .neq("sync_status", "disconnected")
    )
    if connection_id:
        query = query.eq("id", connection_id)
    resp = query.execute()
    for conn in resp.data or []:
        try:
            await revoke_google_token(decrypt_secret(conn["access_token_enc"]))
        except Exception:
            pass
        client.table("email_connections").update(
            {
                "sync_status": "disconnected",
                "access_token_enc": "",
                "refresh_token_enc": "",
            }
        ).eq("id", conn["id"]).execute()

        write_audit_log(
            actor_user_id=current_user.user_id,
            action="gmail.disconnected",
            resource_type="email_connection",
            resource_id=conn["id"],
            metadata={"email_address": conn.get("email_address")},
        )

    return {"status": "disconnected"}


@router.post("/webhook")
async def gmail_pubsub_webhook(request: Request) -> dict[str, str]:
    """Handle Google Cloud Pub/Sub push notifications for Gmail mailbox updates."""
    body = await request.json()
    raw_data = body.get("message", {}).get("data")
    if not raw_data:
        return {"status": "ignored"}

    decoded = json.loads(base64.b64decode(raw_data).decode("utf-8"))
    email_address = (decoded.get("emailAddress") or "").lower()
    if not email_address:
        return {"status": "ignored"}

    client = get_supabase_admin()
    conn_resp = (
        client.table("email_connections")
        .select("*")
        .eq("email_address", email_address)
        .neq("sync_status", "disconnected")
        .limit(1)
        .execute()
    )
    if not conn_resp.data:
        return {"status": "no_active_connection"}

    conn = conn_resp.data[0]
    await sync_connection_messages(
        user_id=conn["user_id"],
        connection=conn,
        supabase_client=client,
    )
    return {"status": "processed"}
