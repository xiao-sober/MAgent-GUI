from __future__ import annotations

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

    async def create_task(self, payload: TaskCreateRequest) -> str:
        task_id = payload.task_id or new_id()
        self._state_manager.create_task(task_id, payload.goal)
        self._state_manager.update_task(task_id, status="RUNNING")

        def _on_event(event: dict) -> None:
            self._state_manager.append_event({"task_id": task_id, **event})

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
                    "plan": {"goal": plan.goal, "steps": [{"step_id": s.step_id, "title": s.title} for s in plan.steps]},
                    "results": [r.output for r in results],
                },
            )
        except Exception as exc:  # pragma: no cover (framework-level safety)
            self._state_manager.update_task(task_id, status="FAILED", last_error=str(exc))
        return task_id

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
