from __future__ import annotations

from app.agents.base.types import Plan, PlanStep
from app.agents.planner.base import Planner
from app.utils.ids import new_id


class SimplePlanner(Planner):
    async def make_plan(self, goal: str) -> Plan:
        steps = [
            PlanStep(step_id=new_id(), title=f"Understand goal: {goal}"),
            PlanStep(step_id=new_id(), title="Execute actions"),
        ]
        return Plan(goal=goal, steps=steps)
