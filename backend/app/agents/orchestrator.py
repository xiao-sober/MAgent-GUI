from __future__ import annotations

from app.agents.base.types import ExecutionResult, Plan
from app.agents.executor.base import Executor
from app.agents.memory.base import Memory
from app.agents.planner.base import Planner
from app.services.registry import ServiceRegistry


class AgentOrchestrator:
    def __init__(
        self,
        planner: Planner,
        executor: Executor,
        memory: Memory,
        services: ServiceRegistry,
    ) -> None:
        self._planner = planner
        self._executor = executor
        self._memory = memory
        self._services = services

    async def run(self, goal: str) -> tuple[Plan, list[ExecutionResult]]:
        plan = await self._planner.make_plan(goal)
        self._memory.append({"type": "plan", "goal": goal})

        results: list[ExecutionResult] = []
        for step in plan.steps:
            self._memory.append({"type": "step_started", "step_id": step.step_id, "title": step.title})
            result = await self._executor.run_step(step, self._services)
            results.append(result)
            self._memory.append({"type": "step_finished", "step_id": step.step_id, "success": result.success})

        return plan, results

