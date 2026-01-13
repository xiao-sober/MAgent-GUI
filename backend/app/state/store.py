from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.schemas.state import AgentStateSnapshot
from app.state.models import AgentRuntimeState, TaskRecord


class StateStore:
    def __init__(self) -> None:
        self._state = AgentRuntimeState()

    def create_task(self, task_id: str, goal: str) -> TaskRecord:
        record = TaskRecord(task_id=task_id, goal=goal)
        self._state.tasks[task_id] = record
        self._state.active_task_id = task_id
        self._state.events.append({"type": "task_created", "task_id": task_id, "goal": goal})
        return record

    def update_task(
        self,
        task_id: str,
        *,
        status: Optional[str] = None,
        last_error: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        record = self._state.tasks[task_id]
        if status is not None:
            record.status = status
        if last_error is not None:
            record.last_error = last_error
        if metadata is not None:
            record.metadata.update(metadata)
        record.updated_at = datetime.now(timezone.utc)
        self._state.events.append({"type": "task_updated", "task_id": task_id, "status": record.status})

    def get_task(self, task_id: str) -> TaskRecord:
        return self._state.tasks[task_id]

    def snapshot(self) -> AgentStateSnapshot:
        tasks = {
            task_id: {
                "task_id": record.task_id,
                "goal": record.goal,
                "status": record.status,
                "created_at": record.created_at,
                "updated_at": record.updated_at,
                "last_error": record.last_error,
                "metadata": record.metadata,
            }
            for task_id, record in self._state.tasks.items()
        }
        return AgentStateSnapshot(active_task_id=self._state.active_task_id, tasks=tasks, events=self._state.events)

