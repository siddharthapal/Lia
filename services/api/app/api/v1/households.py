from datetime import datetime, timedelta, timezone
import hashlib
import secrets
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


class HouseholdUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    timezone: str | None = Field(default=None, max_length=64)


class InvitationCreate(BaseModel):
    invited_email: str = Field(..., min_length=3, max_length=254)
    role: str = Field(default="member", pattern="^(owner|member)$")


def _get_membership(client: Any, user_id: str) -> dict[str, Any] | None:
    resp = (
        client.table("household_members")
        .select("household_id, role, joined_at, households(id, name, timezone, profile_meta, created_at)")
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    return resp.data[0] if resp and resp.data else None


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_household(
    payload: HouseholdCreate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    if _get_membership(client, current_user.user_id):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Already in a household")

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
    membership = _get_membership(client, current_user.user_id)
    if not membership:
        return {"household": None, "role": None, "members": [], "invitations": []}

    household_id = membership["household_id"]
    members_resp = (
        client.table("household_members")
        .select("user_id, role, joined_at, users(email, full_name)")
        .eq("household_id", household_id)
        .execute()
    )
    invites_resp = (
        client.table("household_invitations")
        .select("id, invited_email, role, status, expires_at, created_at")
        .eq("household_id", household_id)
        .eq("status", "pending")
        .execute()
    )
    return {
        "household": membership.get("households"),
        "role": membership.get("role"),
        "members": members_resp.data or [],
        "invitations": invites_resp.data or [],
    }


@router.patch("/current")
async def update_current_household(
    payload: HouseholdUpdate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    membership = _get_membership(client, current_user.user_id)
    if not membership or membership.get("role") != "owner":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only household owners can edit household details")

    updates = payload.model_dump(exclude_none=True)
    if not updates:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields to update")

    resp = client.table("households").update(updates).eq("id", membership["household_id"]).execute()
    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=membership["household_id"],
        action="household.updated",
        resource_type="household",
        resource_id=membership["household_id"],
        metadata=updates,
    )
    return resp.data[0]


@router.post("/invitations", status_code=status.HTTP_201_CREATED)
async def invite_member(
    payload: InvitationCreate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    membership = _get_membership(client, current_user.user_id)
    if not membership or membership.get("role") != "owner":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only household owners can invite members")

    invited_email = payload.invited_email.strip().lower()
    raw_token = secrets.token_urlsafe(24)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()

    inv_resp = (
        client.table("household_invitations")
        .insert(
            {
                "household_id": membership["household_id"],
                "invited_by": current_user.user_id,
                "invited_email": invited_email,
                "role": payload.role,
                "status": "pending",
                "token_hash": token_hash,
                "expires_at": expires_at,
            }
        )
        .execute()
    )
    inv = inv_resp.data[0]
    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=membership["household_id"],
        action="household.member_invited",
        resource_type="household_invitation",
        resource_id=inv["id"],
        metadata={"invited_email": invited_email, "role": payload.role},
    )
    return inv


@router.get("/invitations/mine")
async def list_my_invitations(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    user_email = (current_user.email or "").lower()
    if not user_email:
        u = client.table("users").select("email").eq("id", current_user.user_id).limit(1).execute()
        user_email = (u.data[0]["email"] if u and u.data else "").lower()

    if not user_email:
        return {"invitations": []}

    rows = (
        client.table("household_invitations")
        .select("id, household_id, invited_email, role, status, expires_at, households(name)")
        .eq("invited_email", user_email)
        .eq("status", "pending")
        .execute()
        .data
        or []
    )
    return {"invitations": rows}


@router.post("/invitations/{invitation_id}/accept")
async def accept_invitation(
    invitation_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, str]:
    client = get_supabase_admin()
    u = client.table("users").select("email").eq("id", current_user.user_id).limit(1).execute()
    user_email = (u.data[0]["email"] if u and u.data else (current_user.email or "")).lower()

    inv_resp = (
        client.table("household_invitations")
        .select("*")
        .eq("id", invitation_id)
        .eq("invited_email", user_email)
        .eq("status", "pending")
        .limit(1)
        .execute()
    )
    if not inv_resp or not inv_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pending invitation not found")

    inv = inv_resp.data[0]
    client.table("household_members").upsert(
        {
            "household_id": inv["household_id"],
            "user_id": current_user.user_id,
            "role": inv["role"],
        },
        on_conflict="household_id,user_id",
    ).execute()

    client.table("household_invitations").update({"status": "accepted"}).eq("id", invitation_id).execute()

    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=inv["household_id"],
        action="household.invitation_accepted",
        resource_type="household_invitation",
        resource_id=invitation_id,
    )
    return {"status": "accepted", "household_id": inv["household_id"]}


@router.post("/invitations/{invitation_id}/reject")
async def reject_invitation(
    invitation_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, str]:
    client = get_supabase_admin()
    u = client.table("users").select("email").eq("id", current_user.user_id).limit(1).execute()
    user_email = (u.data[0]["email"] if u and u.data else (current_user.email or "")).lower()

    inv_resp = (
        client.table("household_invitations")
        .update({"status": "rejected"})
        .eq("id", invitation_id)
        .eq("invited_email", user_email)
        .eq("status", "pending")
        .execute()
    )
    if not inv_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pending invitation not found")

    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=inv_resp.data[0]["household_id"],
        action="household.invitation_rejected",
        resource_type="household_invitation",
        resource_id=invitation_id,
    )
    return {"status": "rejected"}


@router.delete("/members/{member_user_id}")
async def remove_member(
    member_user_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, str]:
    client = get_supabase_admin()
    membership = _get_membership(client, current_user.user_id)
    if not membership or membership.get("role") != "owner":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only household owners can remove members")
    if member_user_id == current_user.user_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Owner cannot remove themselves")

    client.table("household_members").delete().eq("household_id", membership["household_id"]).eq(
        "user_id", member_user_id
    ).execute()

    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=membership["household_id"],
        action="household.member_removed",
        resource_type="household_member",
        metadata={"removed_user_id": member_user_id},
    )
    return {"status": "removed"}
