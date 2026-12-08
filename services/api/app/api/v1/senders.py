from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin
from app.services.gmail.heuristics import suggest_sender_category
from app.services.gmail.sync import discover_senders_for_connection, sync_connection_messages

router = APIRouter(prefix="/senders", tags=["senders"])


class ManualSenderCreate(BaseModel):
    email_address: str = Field(..., min_length=3, max_length=254)
    display_name: str | None = Field(default=None, max_length=120)
    category: str | None = Field(default=None, max_length=100)
    status: str = Field(default="approved", pattern="^(approved|excluded|pending)$")


class SenderPermissionUpdate(BaseModel):
    status: str = Field(..., pattern="^(approved|excluded|removed|pending)$")
    assigned_category: str | None = Field(default=None, max_length=100)


@router.post("/discover")
async def discover_senders(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    q: str | None = Query(default=None, max_length=100),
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
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connect Gmail before discovering senders")

    all_discovered: list[dict[str, Any]] = []
    for conn in conns:
        discovered = await discover_senders_for_connection(
            user_id=current_user.user_id,
            connection=conn,
            supabase_client=client,
            search_query=q,
        )
        all_discovered.extend(discovered)
    return {"discovered_count": len(all_discovered), "accounts_scanned": len(conns), "senders": all_discovered}


@router.get("")
async def list_senders(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    status_filter: str | None = Query(default=None, alias="status"),
    connection_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
) -> dict[str, Any]:
    client = get_supabase_admin()
    query = (
        client.table("senders")
        .select(
            "id, connection_id, email_address, domain, display_name, message_count, latest_message_at, "
            "suggested_category, suggestion_confidence, "
            "email_connections(email_address), "
            "sender_permissions(id, status, assigned_category, is_manual, updated_at)"
        )
        .eq("user_id", current_user.user_id)
        .order("message_count", desc=True)
    )
    if connection_id:
        query = query.eq("connection_id", connection_id)
    if q:
        query = query.or_(f"email_address.ilike.%{q}%,display_name.ilike.%{q}%")

    rows = query.execute().data or []
    items: list[dict[str, Any]] = []
    for row in rows:
        perms = row.pop("sender_permissions", []) or []
        conn_info = row.pop("email_connections", None) or {}
        if isinstance(conn_info, list):
            conn_info = conn_info[0] if conn_info else {}
        perm = perms[0] if perms else {"status": "pending", "assigned_category": row.get("suggested_category")}
        if status_filter and perm.get("status") != status_filter:
            continue
        items.append({**row, "inbox_email": conn_info.get("email_address"), "permission": perm})

    return {"senders": items, "total": len(items)}


@router.post("", status_code=status.HTTP_201_CREATED)
async def add_sender_manually(
    payload: ManualSenderCreate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    conn_resp = (
        client.table("email_connections")
        .select("id")
        .eq("user_id", current_user.user_id)
        .neq("sync_status", "disconnected")
        .limit(1)
        .execute()
    )
    if not conn_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Connect Gmail before adding senders")

    email_addr = payload.email_address.strip().lower()
    domain = email_addr.split("@", 1)[1] if "@" in email_addr else ""
    suggested_cat, confidence = suggest_sender_category(email_addr, payload.display_name or "")
    category = payload.category or suggested_cat

    sender_resp = (
        client.table("senders")
        .upsert(
            {
                "user_id": current_user.user_id,
                "connection_id": conn_resp.data[0]["id"],
                "email_address": email_addr,
                "domain": domain,
                "display_name": payload.display_name,
                "suggested_category": category,
                "suggestion_confidence": confidence,
            },
            on_conflict="connection_id,email_address",
        )
        .execute()
    )
    sender = sender_resp.data[0]

    perm_resp = (
        client.table("sender_permissions")
        .upsert(
            {
                "user_id": current_user.user_id,
                "sender_id": sender["id"],
                "status": payload.status,
                "assigned_category": category,
                "is_manual": True,
                "updated_by": current_user.user_id,
            },
            on_conflict="user_id,sender_id",
        )
        .execute()
    )

    write_audit_log(
        actor_user_id=current_user.user_id,
        action=f"sender.manual_{payload.status}",
        resource_type="sender",
        resource_id=sender["id"],
        metadata={"email_address": email_addr, "category": category},
    )
    return {**sender, "permission": perm_resp.data[0]}


@router.patch("/{sender_id}/permission")
async def update_sender_permission(
    sender_id: str,
    payload: SenderPermissionUpdate,
    background_tasks: BackgroundTasks,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    sender_resp = (
        client.table("senders")
        .select("id, email_address, connection_id")
        .eq("id", sender_id)
        .eq("user_id", current_user.user_id)
        .limit(1)
        .execute()
    )
    if not sender_resp or not sender_resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sender not found")
    sender_row = sender_resp.data[0]

    update_fields: dict[str, Any] = {
        "user_id": current_user.user_id,
        "sender_id": sender_id,
        "status": payload.status,
        "updated_by": current_user.user_id,
    }
    if payload.assigned_category is not None:
        update_fields["assigned_category"] = payload.assigned_category

    perm_resp = (
        client.table("sender_permissions")
        .upsert(update_fields, on_conflict="user_id,sender_id")
        .execute()
    )

    write_audit_log(
        actor_user_id=current_user.user_id,
        action=f"sender.{payload.status}",
        resource_type="sender",
        resource_id=sender_id,
        metadata={
            "email_address": sender_row["email_address"],
            "assigned_category": payload.assigned_category,
        },
    )

    # Trigger fast per-sender 90-day background backfill when newly approved
    if payload.status == "approved" and sender_row.get("connection_id"):
        conn_resp = (
            client.table("email_connections")
            .select("*")
            .eq("id", sender_row["connection_id"])
            .neq("sync_status", "disconnected")
            .limit(1)
            .execute()
        )
        if conn_resp and conn_resp.data:
            background_tasks.add_task(
                sync_connection_messages,
                user_id=current_user.user_id,
                connection=conn_resp.data[0],
                supabase_client=client,
                sender_email=sender_row["email_address"],
            )

    return perm_resp.data[0]
