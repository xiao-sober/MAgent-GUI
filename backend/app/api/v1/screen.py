from __future__ import annotations

from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException

from app.agents.policies import Permission, PolicyEngine, RiskLevel
from app.main.deps import get_permissions_store, get_services
from app.schemas.screen import ScreenActionRequest, ScreenActionResponse, ScreenSnapshotResponse
from app.services.registry import ServiceRegistry
from app.state.permissions import PermissionsStore

router = APIRouter()


@router.get("/screen/snapshot", response_model=ScreenSnapshotResponse)
async def snapshot(
    services: ServiceRegistry = Depends(get_services),
    permissions_store: PermissionsStore = Depends(get_permissions_store),
) -> ScreenSnapshotResponse:
    engine = PolicyEngine(
        allowed_permissions=permissions_store.allowed_permissions,
        require_confirm_permissions=permissions_store.require_confirm_permissions,
    )
    decision = engine.evaluate(required=[Permission.READ_SCREEN], risk_level=RiskLevel.LOW, action_summary="screen.snapshot")
    if not decision.allowed:
        raise HTTPException(status_code=403, detail=decision.reason or "Permission denied")

    result = await services.desktop.snapshot()
    meta: Dict[str, Any] = dict(result.get("meta") or {})
    meta.setdefault("provider", meta.get("provider") or "unknown")
    return ScreenSnapshotResponse(base64_screenshot=str(result.get("base64_screenshot") or ""), meta=meta)


@router.post("/screen/action", response_model=ScreenActionResponse)
async def action(
    payload: ScreenActionRequest,
    services: ServiceRegistry = Depends(get_services),
    permissions_store: PermissionsStore = Depends(get_permissions_store),
) -> ScreenActionResponse:
    engine = PolicyEngine(
        allowed_permissions=permissions_store.allowed_permissions,
        require_confirm_permissions=permissions_store.require_confirm_permissions,
    )
    decision = engine.evaluate(
        required=[Permission.CONTROL_SCREEN],
        risk_level=RiskLevel.MEDIUM,
        action_summary=f"screen.action({payload.action})",
    )
    if not decision.allowed:
        raise HTTPException(status_code=403, detail=decision.reason or "Permission denied")

    if decision.need_user_confirm and not payload.dangerous:
        return ScreenActionResponse(
            result={
                "need_user_confirm": True,
                "confirm_prompt": decision.confirm_prompt,
                "risk_level": decision.risk_level,
            }
        )

    result = await services.desktop.action(payload.action, payload.payload)
    return ScreenActionResponse(result=result)
