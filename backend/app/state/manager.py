from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from time import monotonic
from typing import Any, AsyncIterator

from app.schemas.state import AgentStateSnapshot
from app.state.events import encode_sse
from app.state.models import AgentRuntimeState, TaskRecord


class StateManager:
    def __init__(self) -> None:
        self._state = AgentRuntimeState()
        self._next_event_id = 1

    def _append_event(self, event: dict[str, Any]) -> None:
        event["event_id"] = self._next_event_id
        self._next_event_id += 1
        event.setdefault("ts", datetime.now(timezone.utc).isoformat())
        self._state.events.append(event)

    def append_event(self, event: dict[str, Any]) -> None:
        self._append_event(event)

    def create_task(self, task_id: str, goal: str) -> TaskRecord:
        record = TaskRecord(task_id=task_id, goal=goal)
        self._state.tasks[task_id] = record
        self._state.active_task_id = task_id
        self._append_event({"type": "task_created", "task_id": task_id, "goal": goal})
        return record

    def update_task(
        self,
        task_id: str,
        *,
        status: str | None = None,
        last_error: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        record = self._state.tasks[task_id]
        if status is not None:
            record.status = status
        if last_error is not None:
            record.last_error = last_error
        if metadata is not None:
            record.metadata.update(metadata)
        record.updated_at = datetime.now(timezone.utc)
        self._append_event({"type": "task_updated", "task_id": task_id, "status": record.status})

    def get_task(self, task_id: str) -> TaskRecord:
        return self._state.tasks[task_id]

    def list_events(self, *, task_id: str | None = None, after: int = 0) -> list[dict[str, Any]]:
        events: list[dict[str, Any]] = []
        for event in self._state.events:
            event_id = int(event.get("event_id", 0))
            if event_id <= after:
                continue
            if task_id is not None and event.get("task_id") != task_id:
                continue
            events.append(event)
        return events

    async def iter_sse(self, *, task_id: str | None = None, after: int = 0) -> AsyncIterator[bytes]:
        last_id = after
        last_keepalive = monotonic()

        while True:
            events = self.list_events(task_id=task_id, after=last_id)
            if events:
                for event in events:
                    last_id = int(event.get("event_id", last_id))
                    yield encode_sse(event)
                continue

            now = monotonic()
            if now - last_keepalive >= 15:
                # SSE comment line as keep-alive.
                yield b": keep-alive\n\n"
                last_keepalive = now

            await asyncio.sleep(0.5)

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


__all__ = ["StateManager"]
