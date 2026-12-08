from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.core.config import settings
from app.core.security import decrypt_secret, encrypt_secret

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"

GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/userinfo.email",
]


def create_oauth_state(user_id: str) -> str:
    secret = settings.token_encryption_key or settings.supabase_jwt_secret or "dev-oauth-state-secret"
    return jwt.encode(
        {
            "sub": user_id,
            "purpose": "gmail_oauth",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
        },
        secret,
        algorithm="HS256",
    )


def verify_oauth_state(state: str) -> str:
    secret = settings.token_encryption_key or settings.supabase_jwt_secret or "dev-oauth-state-secret"
    payload = jwt.decode(state, secret, algorithms=["HS256"])
    if payload.get("purpose") != "gmail_oauth" or not payload.get("sub"):
        raise ValueError("Invalid OAuth state")
    return str(payload["sub"])


def build_gmail_auth_url(user_id: str) -> str:
    if not settings.google_client_id:
        raise RuntimeError("GOOGLE_CLIENT_ID is not configured")
    params = {
        "client_id": settings.google_client_id,
        "redirect_uri": settings.google_redirect_uri,
        "response_type": "code",
        "scope": " ".join(GMAIL_SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": create_oauth_state(user_id),
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


async def exchange_code_for_tokens(code: str) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": settings.google_redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        resp.raise_for_status()
        return resp.json()


async def refresh_access_token(refresh_token: str) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
        resp.raise_for_status()
        return resp.json()


async def revoke_google_token(token: str) -> None:
    async with httpx.AsyncClient(timeout=10) as client:
        await client.post(GOOGLE_REVOKE_URL, params={"token": token})


async def get_valid_access_token(connection: dict[str, Any], supabase_client: Any) -> str:
    """Decrypt access token, refreshing with Google if expired or expiring within 2 minutes."""
    access_token = decrypt_secret(connection["access_token_enc"])
    expires_raw = connection.get("token_expires_at")
    needs_refresh = False

    if expires_raw:
        expires_at = datetime.fromisoformat(expires_raw.replace("Z", "+00:00"))
        if expires_at <= datetime.now(timezone.utc) + timedelta(minutes=2):
            needs_refresh = True

    if not needs_refresh:
        return access_token

    refresh_tok = decrypt_secret(connection["refresh_token_enc"])
    refreshed = await refresh_access_token(refresh_tok)
    new_access = refreshed["access_token"]
    expires_in = int(refreshed.get("expires_in", 3600))
    new_expiry = (datetime.now(timezone.utc) + timedelta(seconds=expires_in)).isoformat()

    supabase_client.table("email_connections").update(
        {
            "access_token_enc": encrypt_secret(new_access),
            "token_expires_at": new_expiry,
        }
    ).eq("id", connection["id"]).execute()

    return new_access


async def fetch_gmail_profile(access_token: str) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            f"{GMAIL_API_BASE}/profile",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        resp.raise_for_status()
        return resp.json()


async def list_message_ids(
    access_token: str,
    *,
    max_results: int = 100,
    query: str = "newer_than:90d",
) -> list[str]:
    async with httpx.AsyncClient(timeout=20) as client:
        resp = await client.get(
            f"{GMAIL_API_BASE}/messages",
            headers={"Authorization": f"Bearer {access_token}"},
            params={"maxResults": max_results, "q": query},
        )
        resp.raise_for_status()
        return [m["id"] for m in resp.json().get("messages", [])]


async def fetch_message_metadata(access_token: str, message_id: str) -> dict[str, Any]:
    """Stage 1 & Stage 2 Gate: Fetch headers/metadata ONLY (never email body)."""
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            f"{GMAIL_API_BASE}/messages/{message_id}",
            headers={"Authorization": f"Bearer {access_token}"},
            params=[
                ("format", "metadata"),
                ("metadataHeaders", "From"),
                ("metadataHeaders", "Subject"),
                ("metadataHeaders", "Date"),
            ],
        )
        resp.raise_for_status()
        return resp.json()


async def fetch_message_full(access_token: str, message_id: str) -> dict[str, Any]:
    """
    Stage 2 Approved-Only Body Retrieval (PRD §7.2).
    MUST ONLY be called after verifying sender_permissions.status == 'approved'.
    """
    async with httpx.AsyncClient(timeout=20) as client:
        resp = await client.get(
            f"{GMAIL_API_BASE}/messages/{message_id}",
            headers={"Authorization": f"Bearer {access_token}"},
            params={"format": "full"},
        )
        resp.raise_for_status()
        return resp.json()


async def list_history_message_ids(
    access_token: str,
    start_history_id: str,
) -> tuple[list[str], str | None]:
    async with httpx.AsyncClient(timeout=20) as client:
        resp = await client.get(
            f"{GMAIL_API_BASE}/history",
            headers={"Authorization": f"Bearer {access_token}"},
            params={"startHistoryId": start_history_id, "historyTypes": "messageAdded"},
        )
        resp.raise_for_status()
        data = resp.json()
        msg_ids: list[str] = []
        for entry in data.get("history", []):
            for added in entry.get("messagesAdded", []):
                msg_id = added.get("message", {}).get("id")
                if msg_id:
                    msg_ids.append(msg_id)
        return list(dict.fromkeys(msg_ids)), data.get("historyId")
