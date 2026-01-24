from __future__ import annotations

from fastapi import APIRouter, Depends

from app.main.deps import get_permissions_store
from app.main.settings import get_settings
from app.schemas.settings import (
    ModelSettingsRequest,
    ModelSettingsResponse,
    PermissionsSettingsRequest,
    PermissionsSettingsResponse,
)
from app.state.permissions import PermissionsStore

router = APIRouter()


@router.get("/settings/model", response_model=ModelSettingsResponse)
def get_model_settings() -> ModelSettingsResponse:
    settings = get_settings()
    return ModelSettingsResponse(
        llm_provider=settings.llm_provider,
        vision_provider=settings.vision_provider,
    )


@router.put("/settings/model", response_model=ModelSettingsResponse)
def set_model_settings(payload: ModelSettingsRequest) -> ModelSettingsResponse:
    # Scaffold: runtime model switching is not wired yet.
    return ModelSettingsResponse(llm_provider=payload.llm_provider, vision_provider=payload.vision_provider)


@router.get("/settings/permissions", response_model=PermissionsSettingsResponse)
def get_permissions(permissions_store: PermissionsStore = Depends(get_permissions_store)) -> PermissionsSettingsResponse:
    return permissions_store.snapshot()


@router.put("/settings/permissions", response_model=PermissionsSettingsResponse)
def set_permissions(
    payload: PermissionsSettingsRequest,
    permissions_store: PermissionsStore = Depends(get_permissions_store),
) -> PermissionsSettingsResponse:
    permissions_store.update(payload)
    return permissions_store.snapshot()
