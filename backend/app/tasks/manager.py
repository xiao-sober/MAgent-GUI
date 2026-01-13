from __future__ import annotations

import uuid

from app.agents.executor.simple import SimpleExecutor
from app.agents.memory.in_memory import InMemoryMemory
from app.agents.orchestrator import AgentOrchestrator
from app.agents.planner.simple import SimplePlanner
from app.schemas.task import TaskCreateRequest, TaskStatusResponse
from app.services.desktop.mock import MockDesktopService
from app.services.llm.mock import MockLLMService
from app.services.registry import ServiceRegistry
from app.services.tools.mock import MockToolService
from app.services.vision.mock import MockVisionService
from app.state.store import StateStore


class TaskManager:
    def __init__(self, state_store: StateStore) -> None:
        self._state_store = state_store
        self._services = ServiceRegistry(
            llm=MockLLMService(),
            vision=MockVisionService(),
            tools=MockToolService(),
            desktop=MockDesktopService(),
        )

    async def create_task(self, payload: TaskCreateRequest) -> str:
        task_id = payload.task_id or str(uuid.uuid4())
        self._state_store.create_task(task_id, payload.goal)
        self._state_store.update_task(task_id, status="running")

        orchestrator = AgentOrchestrator(
            planner=SimplePlanner(),
            executor=SimpleExecutor(),
            memory=InMemoryMemory(),
            services=self._services,
        )
        try:
            plan, results = await orchestrator.run(payload.goal)
            self._state_store.update_task(
                task_id,
                status="succeeded",
                metadata={
                    "plan": {"goal": plan.goal, "steps": [{"step_id": s.step_id, "title": s.title} for s in plan.steps]},
                    "results": [r.output for r in results],
                },
            )
        except Exception as exc:  # pragma: no cover (framework-level safety)
            self._state_store.update_task(task_id, status="failed", last_error=str(exc))
        return task_id

    def get_task(self, task_id: str) -> TaskStatusResponse:
        record = self._state_store.get_task(task_id)
        return TaskStatusResponse(
            task_id=record.task_id,
            goal=record.goal,
            status=record.status,
            created_at=record.created_at,
            updated_at=record.updated_at,
            last_error=record.last_error,
            metadata=record.metadata,
        )

