from __future__ import annotations

from typing import Any, Callable, Dict

from app.agents.base.types import ExecutionResult, Plan
from app.agents.executor.base import Executor
from app.agents.memory.base import Memory
from app.agents.planner.base import Planner
from app.services.registry import ServiceRegistry


EventCallback = Callable[[Dict[str, Any]], None]


class AgentOrchestrator:
    def __init__(
        self,
        planner: Planner,
        executor: Executor,
        memory: Memory,
        services: ServiceRegistry,
        *,
        on_event: EventCallback | None = None,
    ) -> None:
        self._planner = planner
        self._executor = executor
        self._memory = memory
        self._services = services
        self._on_event = on_event

    def _emit(self, event: Dict[str, Any]) -> None:
        if self._on_event is not None:
            self._on_event(event)

    async def run(self, goal: str) -> tuple[Plan, list[ExecutionResult]]:
        plan = await self._planner.make_plan(goal)
        plan_event = {
            "type": "plan_created",
            "goal": goal,
            "plan": {
                "goal": plan.goal,
                "steps": [{"step_id": s.step_id, "title": s.title, "details": s.details} for s in plan.steps],
            },
        }
        self._memory.append(plan_event)
        self._emit(plan_event)

        results: list[ExecutionResult] = []
        for step in plan.steps:
            started_event = {"type": "step_started", "step_id": step.step_id, "title": step.title}
            self._memory.append(started_event)
            self._emit(started_event)
            result = await self._executor.run_step(step, self._services)
            results.append(result)
            finished_event = {
                "type": "step_finished",
                "step_id": step.step_id,
                "success": result.success,
                "output": result.output,
                "error": result.error,
            }
            self._memory.append(finished_event)
            self._emit(finished_event)

        return plan, results
