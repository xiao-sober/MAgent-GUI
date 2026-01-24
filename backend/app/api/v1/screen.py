from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, Depends

from app.main.deps import get_services
from app.schemas.screen import ScreenActionRequest, ScreenActionResponse, ScreenSnapshotResponse
from app.services.registry import ServiceRegistry

router = APIRouter()


@router.get("/screen/snapshot", response_model=ScreenSnapshotResponse)
async def snapshot(services: ServiceRegistry = Depends(get_services)) -> ScreenSnapshotResponse:
    # Placeholder until a real screen capture provider is wired.
    meta: Dict[str, Any] = {"provider": "mock", "note": "screenshot capture not implemented yet"}
    return ScreenSnapshotResponse(base64_screenshot="", meta=meta)


@router.post("/screen/action", response_model=ScreenActionResponse)
async def action(
    payload: ScreenActionRequest,
    services: ServiceRegistry = Depends(get_services),
) -> ScreenActionResponse:
    result = await services.desktop.action(payload.action, payload.payload)
    return ScreenActionResponse(result=result)
