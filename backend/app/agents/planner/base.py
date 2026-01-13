from __future__ import annotations

from abc import ABC, abstractmethod

from app.agents.base.types import Plan


class Planner(ABC):
    @abstractmethod
    async def make_plan(self, goal: str) -> Plan: ...

