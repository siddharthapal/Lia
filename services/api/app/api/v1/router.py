from fastapi import APIRouter

from app.api.v1 import gmail, health, households, intelligence, me, obligations, senders

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(me.router)
api_router.include_router(households.router)
api_router.include_router(gmail.router)
api_router.include_router(senders.router)
api_router.include_router(intelligence.router)
api_router.include_router(obligations.router)
