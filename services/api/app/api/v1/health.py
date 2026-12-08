from fastapi import APIRouter
from app.core.config import settings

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
