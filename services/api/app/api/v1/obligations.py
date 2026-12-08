from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.audit import write_audit_log
from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin
from app.services.ai.pipeline import _cancel_pending_notifications
from app.services.obligations import (
    build_summary,
    is_valid_transition,
    normalize_obligation,
    project_recurring_calendar_items,
    today_in_timezone,
)

router = APIRouter(prefix="/obligations", tags=["obligations"])

SELECT_WITH_DETAILS = (
    "*, bill_details(*), event_details(*), "
    "task_details!task_details_obligation_id_fkey(*), renewal_details(*)"
)


class ObligationStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(pending|in_progress|completed|paid|handled|dismissed|cancelled)$")


class ObligationEdit(BaseModel):
    title: str | None = Field(default=None, max_length=160)
    due_date: str | None = Field(default=None, max_length=10)
    priority: str | None = Field(default=None, pattern="^(low|medium|high|urgent)$")
    notes: str | None = Field(default=None, max_length=2000)
    amount: float | None = Field(default=None, ge=0)


class ManualObligationCreate(BaseModel):
    type: str = Field(..., pattern="^(task|event|bill|renewal)$")
    title: str = Field(..., min_length=1, max_length=160)
    category: str = Field(default="Other important administrative responsibilities", max_length=100)
    due_date: str | None = Field(default=None, max_length=10)
    amount: float | None = Field(default=None, ge=0)
    provider_name: str | None = Field(default=None, max_length=120)


def _user_today(client: Any, user_id: str):
    prof = client.table("users").select("timezone").eq("id", user_id).limit(1).execute()
    tz = prof.data[0]["timezone"] if prof and prof.data else "America/Toronto"
    return today_in_timezone(tz)


def _load_accessible_obligations(
    client: Any,
    user_id: str,
    *,
    ob_type: str | None = None,
    scope: str = "all",
) -> list[dict[str, Any]]:
    """
    Enforce PRD §7 household privacy on the backend:
    - 'mine': obligations owned by user_id
    - 'shared': obligations explicitly shared in user_id's household via sharing_permissions
    - 'all': union of mine + shared (never another member's private records)
    """
    by_id: dict[str, dict[str, Any]] = {}

    if scope in ("all", "mine"):
        q = (
            client.table("obligations")
            .select(SELECT_WITH_DETAILS)
            .eq("owner_user_id", user_id)
            .neq("status", "dismissed")
        )
        if ob_type:
            q = q.eq("type", ob_type)
        for row in q.execute().data or []:
            by_id[row["id"]] = row

    if scope in ("all", "shared"):
        mem = (
            client.table("household_members")
            .select("household_id")
            .eq("user_id", user_id)
            .limit(1)
            .execute()
        )
        if mem and mem.data:
            hid = mem.data[0]["household_id"]
            perms = (
                client.table("sharing_permissions")
                .select("obligation_id, shared_with_user_id")
                .eq("household_id", hid)
                .execute()
                .data
                or []
            )
            shared_ids = [
                p["obligation_id"]
                for p in perms
                if p.get("shared_with_user_id") is None or p.get("shared_with_user_id") == user_id
            ]
            if shared_ids:
                sq = (
                    client.table("obligations")
                    .select(SELECT_WITH_DETAILS)
                    .in_("id", shared_ids)
                    .eq("visibility", "shared")
                    .neq("status", "dismissed")
                )
                if ob_type:
                    sq = sq.eq("type", ob_type)
                for row in sq.execute().data or []:
                    by_id[row["id"]] = row

    return list(by_id.values())


def _load_obligation(client: Any, user_id: str, obligation_id: str) -> dict[str, Any]:
    accessible = _load_accessible_obligations(client, user_id, scope="all")
    for row in accessible:
        if row["id"] == obligation_id:
            return row
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Obligation not found")


@router.get("")
async def list_obligations(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    type: str | None = Query(default=None, pattern="^(task|event|bill|renewal)$"),
    view: str | None = Query(
        default=None,
        pattern="^(upcoming|overdue|completed|all)$",
    ),
    scope: str = Query(default="all", pattern="^(all|mine|shared)$"),
) -> dict[str, Any]:
    client = get_supabase_admin()
    today = _user_today(client, current_user.user_id)

    rows = _load_accessible_obligations(client, current_user.user_id, ob_type=type, scope=scope)
    normalized = [normalize_obligation(r, today) for r in rows]

    if view == "upcoming":
        normalized = [o for o in normalized if o["status"] in ("pending", "in_progress") and not o["is_overdue"]]
    elif view == "overdue":
        normalized = [o for o in normalized if o["is_overdue"]]
    elif view == "completed":
        normalized = [o for o in normalized if o["status"] in ("completed", "paid", "handled")]

    def sort_key(o: dict[str, Any]):
        return (
            0 if o["is_overdue"] else 1,
            o.get("due_date") or "9999-12-31",
        )

    normalized.sort(key=sort_key)
    summary = build_summary([normalize_obligation(r, today) for r in rows], today)
    return {"obligations": normalized, "total": len(normalized), "summary": summary}


@router.get("/summary")
async def get_dashboard_summary(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    today = _user_today(client, current_user.user_id)
    rows = (
        client.table("obligations")
        .select(SELECT_WITH_DETAILS)
        .eq("owner_user_id", current_user.user_id)
        .neq("status", "dismissed")
        .execute()
        .data
        or []
    )
    return build_summary([normalize_obligation(r, today) for r in rows], today)


@router.get("/calendar")
async def get_calendar_items(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    start: str = Query(..., min_length=10, max_length=10),
    end: str = Query(..., min_length=10, max_length=10),
) -> dict[str, Any]:
    """Return scheduled events, obligation deadline markers, and projected future recurring items."""
    client = get_supabase_admin()
    today = _user_today(client, current_user.user_id)
    start_d = date.fromisoformat(start)
    end_d = date.fromisoformat(end)

    all_rows = _load_accessible_obligations(client, current_user.user_id, scope="all")
    all_normalized = [normalize_obligation(r, today) for r in all_rows]

    items = []
    for ob in all_normalized:
        due = ob.get("due_date")
        if due and start <= due <= end:
            items.append(
                {
                    "id": ob["id"],
                    "title": ob["title"],
                    "type": ob["type"],
                    "status": ob["status"],
                    "date": due,
                    "kind": "event" if ob["type"] == "event" else "deadline",
                    "is_projected": False,
                    "start_at": ob.get("start_at"),
                    "is_overdue": ob["is_overdue"],
                    "amount": ob.get("amount"),
                    "currency": ob.get("currency"),
                }
            )

    projected = project_recurring_calendar_items(all_normalized, start_d, end_d, today)
    items.extend(projected)
    items.sort(key=lambda i: (i["date"] or "", 1 if i.get("is_projected") else 0, i["start_at"] or ""))
    return {"items": items, "total": len(items)}


@router.get("/{obligation_id}")
async def get_obligation_detail(
    obligation_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    today = _user_today(client, current_user.user_id)
    raw = _load_obligation(client, current_user.user_id, obligation_id)
    ob = normalize_obligation(raw, today)

    sources = (
        client.table("obligation_sources")
        .select("relationship, email_messages(id, from_name, from_address, subject, received_at, gmail_permalink)")
        .eq("obligation_id", obligation_id)
        .execute()
        .data
        or []
    )
    ob["sources"] = sources
    return ob


@router.patch("/{obligation_id}/status")
async def update_obligation_status(
    obligation_id: str,
    payload: ObligationStatusUpdate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    raw = _load_obligation(client, current_user.user_id, obligation_id)

    if not is_valid_transition(raw["status"], payload.status, raw["type"]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot change {raw['type']} from {raw['status']} to {payload.status}",
        )

    client.table("obligations").update({"status": payload.status}).eq("id", obligation_id).execute()

    now_iso = __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat()
    if raw["type"] == "bill":
        if payload.status == "paid":
            client.table("bill_details").update(
                {"payment_status": "paid", "paid_at": now_iso, "paid_by": current_user.user_id}
            ).eq("obligation_id", obligation_id).execute()
        elif payload.status in ("pending", "in_progress"):
            client.table("bill_details").update(
                {"payment_status": "unpaid", "paid_at": None, "paid_by": None}
            ).eq("obligation_id", obligation_id).execute()
    elif raw["type"] == "task" and payload.status == "completed":
        client.table("task_details").update(
            {"completed_at": now_iso, "completed_by": current_user.user_id}
        ).eq("obligation_id", obligation_id).execute()

    if payload.status in ("completed", "paid", "handled", "dismissed", "cancelled"):
        _cancel_pending_notifications(client, obligation_id)

    write_audit_log(
        actor_user_id=current_user.user_id,
        action=f"obligation.{payload.status}",
        resource_type="obligation",
        resource_id=obligation_id,
        metadata={"from": raw["status"], "to": payload.status, "type": raw["type"]},
    )

    today = _user_today(client, current_user.user_id)
    return normalize_obligation(_load_obligation(client, current_user.user_id, obligation_id), today)


@router.patch("/{obligation_id}")
async def edit_obligation(
    obligation_id: str,
    payload: ObligationEdit,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    raw = _load_obligation(client, current_user.user_id, obligation_id)

    ob_updates = {
        k: v
        for k, v in payload.model_dump(exclude_none=True).items()
        if k in ("title", "due_date", "priority", "notes")
    }
    if ob_updates:
        client.table("obligations").update(ob_updates).eq("id", obligation_id).execute()

    if payload.amount is not None:
        if raw["type"] == "bill":
            client.table("bill_details").update({"amount": payload.amount}).eq("obligation_id", obligation_id).execute()
        elif raw["type"] == "renewal":
            client.table("renewal_details").update({"amount": payload.amount}).eq("obligation_id", obligation_id).execute()

    write_audit_log(
        actor_user_id=current_user.user_id,
        action="obligation.edited",
        resource_type="obligation",
        resource_id=obligation_id,
        metadata=payload.model_dump(exclude_none=True),
    )
    today = _user_today(client, current_user.user_id)
    return normalize_obligation(_load_obligation(client, current_user.user_id, obligation_id), today)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_manual_obligation(
    payload: ManualObligationCreate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    ob_resp = (
        client.table("obligations")
        .insert(
            {
                "owner_user_id": current_user.user_id,
                "assigned_user_id": current_user.user_id,
                "type": payload.type,
                "category": payload.category,
                "title": payload.title,
                "status": "pending",
                "priority": "medium",
                "due_date": payload.due_date,
                "visibility": "private",
                "created_via": "manual",
            }
        )
        .execute()
    )
    ob_id = ob_resp.data[0]["id"]

    if payload.type == "bill":
        client.table("bill_details").insert(
            {
                "obligation_id": ob_id,
                "provider_name": payload.provider_name or payload.title,
                "amount": payload.amount,
                "currency": "CAD",
                "payment_status": "unpaid",
            }
        ).execute()
    elif payload.type == "task":
        client.table("task_details").insert({"obligation_id": ob_id, "action_description": payload.title}).execute()
    elif payload.type == "event":
        start = f"{payload.due_date}T09:00:00+00:00" if payload.due_date else None
        if start:
            client.table("event_details").insert(
                {"obligation_id": ob_id, "start_at": start, "provider_name": payload.provider_name}
            ).execute()
    elif payload.type == "renewal":
        client.table("renewal_details").insert(
            {
                "obligation_id": ob_id,
                "provider_name": payload.provider_name or payload.title,
                "service_name": payload.title,
                "amount": payload.amount,
                "renewal_date": payload.due_date or __import__("datetime").date.today().isoformat(),
            }
        ).execute()

    write_audit_log(
        actor_user_id=current_user.user_id,
        action="obligation.created_manual",
        resource_type="obligation",
        resource_id=ob_id,
        metadata={"type": payload.type, "title": payload.title},
    )
    today = _user_today(client, current_user.user_id)
    return normalize_obligation(_load_obligation(client, current_user.user_id, ob_id), today)


@router.post("/{obligation_id}/share")
async def share_obligation(
    obligation_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    """Explicitly share a private obligation with the user's household (PRD Page 7)."""
    client = get_supabase_admin()
    raw = _load_obligation(client, current_user.user_id, obligation_id)
    if raw["owner_user_id"] != current_user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the owner can share this item")

    mem = (
        client.table("household_members")
        .select("household_id")
        .eq("user_id", current_user.user_id)
        .limit(1)
        .execute()
    )
    if not mem or not mem.data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Create or join a household first")
    hid = mem.data[0]["household_id"]

    client.table("obligations").update({"visibility": "shared", "household_id": hid}).eq(
        "id", obligation_id
    ).execute()
    client.table("sharing_permissions").upsert(
        {
            "obligation_id": obligation_id,
            "household_id": hid,
            "shared_by": current_user.user_id,
            "shared_with_user_id": None,
            "access_level": "edit",
        },
        on_conflict="obligation_id,household_id,shared_with_user_id",
    ).execute()

    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=hid,
        action="obligation.shared",
        resource_type="obligation",
        resource_id=obligation_id,
    )
    today = _user_today(client, current_user.user_id)
    return normalize_obligation(_load_obligation(client, current_user.user_id, obligation_id), today)


@router.delete("/{obligation_id}/share")
async def unshare_obligation(
    obligation_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    """Revert a shared obligation back to private."""
    client = get_supabase_admin()
    raw = _load_obligation(client, current_user.user_id, obligation_id)
    if raw["owner_user_id"] != current_user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the owner can change visibility")

    client.table("sharing_permissions").delete().eq("obligation_id", obligation_id).execute()
    client.table("obligations").update({"visibility": "private"}).eq("id", obligation_id).execute()

    write_audit_log(
        actor_user_id=current_user.user_id,
        household_id=raw.get("household_id"),
        action="obligation.unshared",
        resource_type="obligation",
        resource_id=obligation_id,
    )
    today = _user_today(client, current_user.user_id)
    return normalize_obligation(_load_obligation(client, current_user.user_id, obligation_id), today)
