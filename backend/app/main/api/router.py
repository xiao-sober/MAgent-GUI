from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.router import router as v1_router
from app.main.api.routes.health import router as health_router
from app.main.api.routes.state import router as state_router

root_router = APIRouter()
root_router.include_router(health_router, tags=["health"])

api_router = APIRouter()
api_router.include_router(state_router, tags=["state"])
api_router.include_router(v1_router, prefix="/v1", tags=["v1"])
