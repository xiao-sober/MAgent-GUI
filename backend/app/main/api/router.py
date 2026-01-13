from __future__ import annotations

from fastapi import APIRouter

from app.main.api.routes.health import router as health_router
from app.main.api.routes.state import router as state_router
from app.main.api.routes.tasks import router as tasks_router

root_router = APIRouter()
root_router.include_router(health_router, tags=["health"])

api_router = APIRouter()
api_router.include_router(state_router, tags=["state"])
api_router.include_router(tasks_router, tags=["tasks"])
