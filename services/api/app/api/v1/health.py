from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.config import settings
from app.core.progress import get_progress
from app.core.security import AuthenticatedUser, get_current_user

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check() -> dict[str, str | bool]:
    return {
        "status": "ok",
        "service": settings.app_name,
        "env": settings.app_env,
        "supabase_configured": bool(settings.supabase_url and settings.supabase_service_role_key),
        "gemini_configured": bool(settings.gemini_api_key),
    }


@router.get("/progress/{action}")
async def read_action_progress(
    action: str,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> dict[str, int | str]:
    return get_progress(current_user.user_id, action)
