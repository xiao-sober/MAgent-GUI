from __future__ import annotations

from typing import Any, Dict, Optional

from pydantic import BaseModel, Field


class ScreenSnapshotResponse(BaseModel):
    base64_screenshot: str = ""
    meta: Dict[str, Any] = Field(default_factory=dict)


class ScreenActionRequest(BaseModel):
    action: str
    payload: Dict[str, Any] = Field(default_factory=dict)
    task_id: Optional[str] = None
    dangerous: bool = False


class ScreenActionResponse(BaseModel):
    result: Dict[str, Any] = Field(default_factory=dict)
