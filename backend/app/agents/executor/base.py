from __future__ import annotations

from abc import ABC, abstractmethod

from app.agents.base.types import ExecutionResult, PlanStep
from app.services.registry import ServiceRegistry


class Executor(ABC):
    @abstractmethod
    async def run_step(self, step: PlanStep, services: ServiceRegistry) -> ExecutionResult: ...

