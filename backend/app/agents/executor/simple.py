from __future__ import annotations

from app.agents.base.types import ExecutionResult, PlanStep
from app.agents.executor.base import Executor
from app.services.registry import ServiceRegistry


class SimpleExecutor(Executor):
    async def run_step(self, step: PlanStep, services: ServiceRegistry) -> ExecutionResult:
        # Placeholder: real implementation should call services.desktop/tools/llm/vision as needed.
        return ExecutionResult(success=True, output={"step_id": step.step_id, "title": step.title})

