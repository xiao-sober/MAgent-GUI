from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, Optional

from pydantic import BaseModel, Field


class TaskCreateRequest(BaseModel):
    goal: str = Field(..., min_length=1)
    task_id: Optional[str] = None
    dangerous: bool = False
    max_steps: int = 8
    vl_high_resolution_images: bool = True
    llm_model: Optional[str] = None
    enable_thinking: Optional[bool] = None
    thinking_budget: Optional[int] = None


class TaskCreateResponse(BaseModel):
    task_id: str


class TaskStatusResponse(BaseModel):
    task_id: str
    goal: str
    status: str
    created_at: datetime
    updated_at: datetime
    last_error: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)
