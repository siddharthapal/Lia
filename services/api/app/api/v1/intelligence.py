from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.security import AuthenticatedUser, get_current_user
from app.core.supabase import get_supabase_admin
from app.services.ai.pipeline import (
    find_matching_obligation,
    materialize_obligation_from_payload,
    process_queued_approved_emails,
)

router = APIRouter(tags=["intelligence"])


class ExtractionCorrection(BaseModel):
    title: str | None = Field(default=None, max_length=160)
    extraction_type: str | None = Field(default=None, pattern="^(task|event|bill|renewal)$")
    category: str | None = Field(default=None, max_length=100)
    due_date: str | None = Field(default=None, max_length=10)
    amount: float | None = Field(default=None, ge=0)
    provider_name: str | None = Field(default=None, max_length=120)
    description: str | None = Field(default=None, max_length=1000)


@router.get("/intelligence/queue-status")
async def get_queue_status(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    rows = (
        client.table("email_processing_records")
        .select("status")
        .eq("user_id", current_user.user_id)
        .in_("status", ["queued", "processing"])
        .execute()
        .data
        or []
    )
    queued_count = sum(1 for r in rows if r["status"] == "queued")
    processing_count = sum(1 for r in rows if r["status"] == "processing")
    pending = queued_count + processing_count
    return {
        "queued_count": queued_count,
        "processing_count": processing_count,
        "pending_total": pending,
        "is_running": pending > 0,
    }


@router.post("/intelligence/process")
async def process_approved_queue(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    limit: int = Query(default=40, ge=1, le=100),
) -> dict[str, Any]:
    client = get_supabase_admin()
    summary = await process_queued_approved_emails(
        user_id=current_user.user_id,
        supabase_client=client,
        limit=limit,
    )
    return {"status": "ok", **summary}


@router.get("/emails")
async def list_important_emails(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    category: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
) -> dict[str, Any]:
    client = get_supabase_admin()
    query = (
        client.table("email_processing_records")
        .select(
            "id, status, ai_summary, detected_category, action_type, processed_at, "
            "email_messages!inner(id, from_name, from_address, subject, received_at, gmail_permalink)"
        )
        .eq("user_id", current_user.user_id)
        .in_("status", ["processed", "needs_review"])
        .order("processed_at", desc=True)
        .limit(limit)
    )
    if category:
        query = query.eq("detected_category", category)

    rows = query.execute().data or []
    return {"emails": rows, "total": len(rows)}


@router.get("/review-queue")
async def get_review_queue(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    rows = (
        client.table("extracted_information")
        .select(
            "id, extraction_type, category, extracted_payload, validation_flags, "
            "confidence_score, confidence_tier, review_status, created_at, "
            "email_messages(id, from_name, from_address, subject, received_at, gmail_permalink)"
        )
        .eq("user_id", current_user.user_id)
        .eq("review_status", "needs_review")
        .order("created_at", desc=True)
        .execute()
        .data
        or []
    )
    return {"items": rows, "total": len(rows)}


@router.post("/extractions/{extraction_id}/confirm")
async def confirm_extraction(
    extraction_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    resp = (
        client.table("extracted_information")
        .select("*, email_messages(id, gmail_thread_id)")
        .eq("id", extraction_id)
        .eq("user_id", current_user.user_id)
        .limit(1)
        .execute()
    )
    if not resp or not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extraction not found")

    ext = resp.data[0]
    payload = dict(ext["extracted_payload"])
    email_msg = ext.get("email_messages") or {}

    existing_ob = find_matching_obligation(
        user_id=current_user.user_id,
        gmail_thread_id=email_msg.get("gmail_thread_id"),
        payload=payload,
        supabase_client=client,
    )
    ob_id, outcome = materialize_obligation_from_payload(
        user_id=current_user.user_id,
        email_message_id=ext.get("email_message_id"),
        payload=payload,
        action_type=payload.get("action_type", "new"),
        existing_obligation=existing_ob,
        supabase_client=client,
    )

    client.table("extracted_information").update(
        {"review_status": "confirmed", "linked_obligation_id": ob_id}
    ).eq("id", extraction_id).execute()

    return {"status": "confirmed", "obligation_id": ob_id, "outcome": outcome}


@router.post("/extractions/{extraction_id}/correct")
async def correct_extraction(
    extraction_id: str,
    correction: ExtractionCorrection,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, Any]:
    client = get_supabase_admin()
    resp = (
        client.table("extracted_information")
        .select("*, email_messages(id, gmail_thread_id)")
        .eq("id", extraction_id)
        .eq("user_id", current_user.user_id)
        .limit(1)
        .execute()
    )
    if not resp or not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extraction not found")

    ext = resp.data[0]
    payload = {**ext["extracted_payload"], **correction.model_dump(exclude_none=True)}
    email_msg = ext.get("email_messages") or {}

    existing_ob = find_matching_obligation(
        user_id=current_user.user_id,
        gmail_thread_id=email_msg.get("gmail_thread_id"),
        payload=payload,
        supabase_client=client,
    )
    ob_id, outcome = materialize_obligation_from_payload(
        user_id=current_user.user_id,
        email_message_id=ext.get("email_message_id"),
        payload=payload,
        action_type=payload.get("action_type", "new"),
        existing_obligation=existing_ob,
        supabase_client=client,
    )

    client.table("extracted_information").update(
        {
            "extracted_payload": payload,
            "extraction_type": payload.get("extraction_type", ext["extraction_type"]),
            "category": payload.get("category", ext["category"]),
            "review_status": "corrected",
            "linked_obligation_id": ob_id,
        }
    ).eq("id", extraction_id).execute()

    return {"status": "corrected", "obligation_id": ob_id, "outcome": outcome}


@router.post("/extractions/{extraction_id}/dismiss")
async def dismiss_extraction(
    extraction_id: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, str]:
    client = get_supabase_admin()
    resp = (
        client.table("extracted_information")
        .update({"review_status": "dismissed"})
        .eq("id", extraction_id)
        .eq("user_id", current_user.user_id)
        .execute()
    )
    if not resp.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extraction not found")
    return {"status": "dismissed"}
