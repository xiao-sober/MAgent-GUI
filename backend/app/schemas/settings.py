from __future__ import annotations

from typing import List

from pydantic import BaseModel, Field

from app.agents.policies.permissions import Permission


class ModelSettingsResponse(BaseModel):
    llm_provider: str
    vision_provider: str


class ModelSettingsRequest(BaseModel):
    llm_provider: str
    vision_provider: str


class PermissionsSettingsResponse(BaseModel):
    sandbox_mode: bool
    allowed_permissions: List[Permission] = Field(default_factory=list)
    require_confirm_permissions: List[Permission] = Field(default_factory=list)


class PermissionsSettingsRequest(BaseModel):
    sandbox_mode: bool
    allowed_permissions: List[Permission] = Field(default_factory=list)
    require_confirm_permissions: List[Permission] = Field(default_factory=list)

