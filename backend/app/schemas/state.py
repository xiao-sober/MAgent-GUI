from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class TaskSnapshot(BaseModel):
    task_id: str
    goal: str
    status: str
    created_at: datetime
    updated_at: datetime
    last_error: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class AgentStateSnapshot(BaseModel):
    active_task_id: Optional[str] = None
    tasks: Dict[str, TaskSnapshot] = Field(default_factory=dict)
    events: List[Dict[str, Any]] = Field(default_factory=list)

