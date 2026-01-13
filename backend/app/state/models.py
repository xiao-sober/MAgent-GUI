from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


@dataclass
class TaskRecord:
    task_id: str
    goal: str
    status: str = "created"
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    last_error: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class AgentRuntimeState:
    active_task_id: Optional[str] = None
    tasks: Dict[str, TaskRecord] = field(default_factory=dict)
    events: List[Dict[str, Any]] = field(default_factory=list)

