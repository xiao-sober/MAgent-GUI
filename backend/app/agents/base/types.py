from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Literal, Optional


StepStatus = Literal["pending", "running", "succeeded", "failed"]


@dataclass(frozen=True)
class PlanStep:
    step_id: str
    title: str
    status: StepStatus = "pending"
    details: Dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Plan:
    goal: str
    steps: List[PlanStep]


@dataclass(frozen=True)
class ExecutionResult:
    success: bool
    output: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

