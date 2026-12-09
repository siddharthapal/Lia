import asyncio
from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.supabase import get_supabase_admin
from app.services.ai.pipeline import process_queued_approved_emails
from app.services.notifications import sync_and_dispatch_reminders

logger = logging.getLogger("lia.worker")


async def _background_queue_worker() -> None:
    """Continuously drain queued approved emails (every 6s) and dispatch reminders (every ~60s)."""
    await asyncio.sleep(2)
    tick = 0
    while True:
        try:
            if settings.supabase_url and settings.supabase_service_role_key:
                sb = get_supabase_admin()
                if settings.gemini_api_key:
                    queued = (
                        sb.table("email_processing_records")
                        .select("user_id")
                        .eq("status", "queued")
                        .limit(10)
                        .execute()
                        .data
                        or []
                    )
                    user_ids = list({row["user_id"] for row in queued if row.get("user_id")})
                    for uid in user_ids:
                        await process_queued_approved_emails(
                            user_id=uid,
                            supabase_client=sb,
                            limit=10,
                        )
                if tick % 10 == 0:
                    await sync_and_dispatch_reminders(sb)
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.warning("Background worker tick error: %s", exc)
        tick += 1
        await asyncio.sleep(6)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    worker_task = asyncio.create_task(_background_queue_worker())
    try:
        yield
    finally:
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix=settings.api_v1_prefix)


@app.get("/")
async def root() -> dict[str, str]:
    return {"service": settings.app_name, "docs": "/docs", "health": f"{settings.api_v1_prefix}/health"}
