from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin

router = APIRouter(prefix="/households", tags=["households"])


class HouseholdCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    timezone: str = Field(default="America/Toronto", max_length=64)
    profile_meta: dict[str, Any] = Field(default_factory=dict)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_household(
    payload: HouseholdCreate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()

    # Create household
    hh_resp = (
        client.table("households")
        .insert(
            {
                "name": payload.name,
                "timezone": payload.timezone,
                "profile_meta": payload.profile_meta,
                "created_by": current_user.user_id,
            }
        )
        .execute()
    )
    if not hh_resp.data:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to create household")

    household = hh_resp.data[0]

    # Add creator as household owner
    client.table("household_members").insert(
        {
            "household_id": household["id"],
            "user_id": current_user.user_id,
            "role": "owner",
        }
    ).execute()

    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=household["id"],
        action="household.created",
        resource_type="household",
        resource_id=household["id"],
        metadata={"name": payload.name},
    )

    return household


@router.get("/current")
async def get_current_household(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    membership = (
        client.table("household_members")
        .select("household_id, role, joined_at, households(id, name, timezone, profile_meta, created_at)")
        .eq("user_id", current_user.user_id)
        .limit(1)
        .execute()
    )
    if not membership.data:
        return {"household": None, "role": None, "members": []}

    row = membership.data[0]
    household_id = row["household_id"]
    members_resp = (
        client.table("household_members")
        .select("user_id, role, joined_at, users(email, full_name)")
        .eq("household_id", household_id)
        .execute()
    )
    return {
        "household": row.get("households"),
        "role": row.get("role"),
        "members": members_resp.data or [],
    }
