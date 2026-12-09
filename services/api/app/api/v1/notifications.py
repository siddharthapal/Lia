from datetime import datetime, timezone
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin
from app.services.notifications import sync_and_dispatch_reminders

router = APIRouter(prefix="/notifications", tags=["notifications"])


class DeviceTokenCreate(BaseModel):
    platform: Literal["ios", "android"]
    expo_push_token: str = Field(min_length=10, max_length=255)


@router.post("/devices", status_code=status.HTTP_201_CREATED)
async def register_device_token(
    payload: DeviceTokenCreate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    now_iso = datetime.now(timezone.utc).isoformat()
    row = {
        "user_id": current_user.user_id,
        "platform": payload.platform,
        "expo_push_token": payload.expo_push_token.strip(),
        "is_active": True,
        "last_used_at": now_iso,
    }
    resp = (
        client.table("device_push_tokens")
        .upsert(row, on_conflict="user_id,expo_push_token")
        .execute()
    )
    write_audit_log(
        actor_user_id=current_user.user_id,
        action="notifications.device_registered",
        resource_type="device_push_token",
        metadata={"platform": payload.platform},
    )
    return {"registered": True, "device": (resp.data or [row])[0]}


@router.delete("/devices/{token}")
async def unregister_device_token(
    token: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    client.table("device_push_tokens").update({"is_active": False}).eq(
        "user_id", current_user.user_id
    ).eq("expo_push_token", token).execute()
    return {"unregistered": True}


@router.get("")
async def list_notifications(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    limit: int = 50,
) -> dict[str, Any]:
    client = get_supabase_admin()
    # Keep in-app feed fresh on demand
    await sync_and_dispatch_reminders(client, user_id=current_user.user_id)

    rows = (
        client.table("notifications")
        .select("*")
        .eq("user_id", current_user.user_id)
        .eq("channel", "in_app")
        .eq("status", "sent")
        .order("sent_at", desc=True)
        .limit(min(limit, 100))
        .execute()
        .data
        or []
    )
    unread_count = sum(1 for r in rows if not r.get("read_at"))
    return {
        "notifications": rows,
        "unread_count": unread_count,
        "total": len(rows),
    }


@router.patch("/{notification_id}/read")
async def mark_notification_read(
    notification_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    now_iso = datetime.now(timezone.utc).isoformat()
    resp = (
        client.table("notifications")
        .update({"read_at": now_iso})
        .eq("id", notification_id)
        .eq("user_id", current_user.user_id)
        .execute()
    )
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    return resp.data[0]


@router.post("/read-all")
async def mark_all_notifications_read(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    now_iso = datetime.now(timezone.utc).isoformat()
    client.table("notifications").update({"read_at": now_iso}).eq(
        "user_id", current_user.user_id
    ).eq("channel", "in_app").is_("read_at", "null").execute()
    return {"ok": True}


@router.post("/dispatch")
async def trigger_reminder_dispatch(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    return await sync_and_dispatch_reminders(client, user_id=current_user.user_id)
