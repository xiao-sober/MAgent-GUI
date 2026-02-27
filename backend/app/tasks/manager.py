from __future__ import annotations

import asyncio
from typing import Any, Coroutine

from app.agents.gui.text_chat import TextChatAgent
from app.agents.executor.simple import SimpleExecutor
from app.agents.memory.in_memory import InMemoryMemory
from app.agents.orchestrator import AgentOrchestrator
from app.agents.planner.simple import SimplePlanner
from app.schemas.task import TaskCreateRequest, TaskStatusResponse
from app.services.registry import ServiceRegistry
from app.state.manager import StateManager
from app.utils.ids import new_id


class TaskManager:
    def __init__(self, state_manager: StateManager, *, services: ServiceRegistry) -> None:
        self._state_manager = state_manager
        self._services = services
        self._background_tasks: set[asyncio.Task[None]] = set()

    def _start_background(self, coro: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(coro)
        self._background_tasks.add(task)

        def _cleanup(done: asyncio.Task[None]) -> None:
            self._background_tasks.discard(done)

        task.add_done_callback(_cleanup)

    async def create_task(self, payload: TaskCreateRequest) -> str:
        task_id = payload.task_id or new_id()
        self._state_manager.create_task(task_id, payload.goal)
        self._state_manager.update_task(task_id, status="RUNNING")

        def _on_event(event: dict) -> None:
            self._state_manager.append_event({"task_id": task_id, **event})

        async def _run() -> None:
            orchestrator = AgentOrchestrator(
                planner=SimplePlanner(),
                executor=SimpleExecutor(),
                memory=InMemoryMemory(),
                services=self._services,
                on_event=_on_event,
            )
            try:
                plan, results = await orchestrator.run(payload.goal)
                self._state_manager.update_task(
                    task_id,
                    status="DONE",
                    metadata={
                        "plan": {
                            "goal": plan.goal,
                            "steps": [{"step_id": s.step_id, "title": s.title} for s in plan.steps],
                        },
                        "results": [r.output for r in results],
                    },
                )
            except Exception as exc:  # pragma: no cover (framework-level safety)
                self._state_manager.update_task(task_id, status="FAILED", last_error=str(exc))

        self._start_background(_run())
        return task_id

    async def create_chat_task(self, message: str, *, task_id: str | None = None) -> str:
        resolved_task_id = task_id or new_id()
        self._state_manager.create_task(resolved_task_id, message)
        self._state_manager.update_task(resolved_task_id, status="RUNNING")

        def _on_event(event: dict) -> None:
            self._state_manager.append_event({"task_id": resolved_task_id, **event})

        agent = TextChatAgent(services=self._services, on_event=_on_event)

        async def _run() -> None:
            try:
                out = await agent.run(message)
                self._state_manager.update_task(
                    resolved_task_id,
                    status="DONE",
                    metadata={"assistant_text": out.assistant_text},
                )
            except Exception as exc:  # pragma: no cover (framework-level safety)
                self._state_manager.update_task(resolved_task_id, status="FAILED", last_error=str(exc))

        self._start_background(_run())
        return resolved_task_id

    def get_task(self, task_id: str) -> TaskStatusResponse:
        record = self._state_manager.get_task(task_id)
        return TaskStatusResponse(
            task_id=record.task_id,
            goal=record.goal,
            status=record.status,
            created_at=record.created_at,
            updated_at=record.updated_at,
            last_error=record.last_error,
            metadata=record.metadata,
        )
