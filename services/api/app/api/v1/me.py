from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin

router = APIRouter(prefix="/me", tags=["profile"])


class UserProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=120)
    timezone: str | None = Field(default=None, max_length=64)
    default_currency: str | None = Field(default=None, min_length=3, max_length=3)
    notification_prefs: dict[str, Any] | None = None


@router.get("")
async def get_my_profile(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    resp = (
        client.table("users")
        .select("id, email, full_name, timezone, default_currency, plan, notification_prefs, created_at")
        .eq("id", current_user.user_id)
        .limit(1)
        .execute()
    )
    if not resp or not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found")
    return resp.data[0]


@router.patch("")
async def update_my_profile(
    payload: UserProfileUpdate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    updates = payload.model_dump(exclude_none=True)
    if not updates:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields to update")
    client = get_supabase_admin()
    resp = (
        client.table("users")
        .update(updates)
        .eq("id", current_user.user_id)
        .execute()
    )
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User profile not found")
    return resp.data[0]
