from __future__ import annotations

import uuid

from app.agents.base.types import Plan, PlanStep
from app.agents.planner.base import Planner


class SimplePlanner(Planner):
    async def make_plan(self, goal: str) -> Plan:
        steps = [
            PlanStep(step_id=str(uuid.uuid4()), title=f"Understand goal: {goal}"),
            PlanStep(step_id=str(uuid.uuid4()), title="Execute actions"),
        ]
        return Plan(goal=goal, steps=steps)

