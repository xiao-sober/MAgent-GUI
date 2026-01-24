from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Dict, Optional


@dataclass(frozen=True)
class TaskRow:
    task_id: str
    goal: str
    status: str
    created_at: datetime
    updated_at: datetime
    last_error: Optional[str] = None
    metadata: Dict[str, Any] | None = None

