from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Set

from app.agents.policies.permissions import Permission, RiskLevel


@dataclass(frozen=True)
class PolicyDecision:
    allowed: bool
    need_user_confirm: bool
    risk_level: RiskLevel
    confirm_prompt: str | None = None
    reason: str | None = None


class PolicyEngine:
    """Minimal policy engine (permissions + risk gating).

    This is a scaffold for Human-in-the-loop flows:
    - If a required permission is not in `allowed_permissions` => deny.
    - If a required permission is in `require_confirm_permissions` or risk is HIGH => require confirm.
    """

    def __init__(
        self,
        *,
        allowed_permissions: Iterable[Permission],
        require_confirm_permissions: Iterable[Permission],
    ) -> None:
        self._allowed: Set[Permission] = set(allowed_permissions)
        self._confirm: Set[Permission] = set(require_confirm_permissions)

    def evaluate(self, *, required: Iterable[Permission], risk_level: RiskLevel, action_summary: str) -> PolicyDecision:
        required_set = set(required)

        missing = required_set - self._allowed
        if missing:
            return PolicyDecision(
                allowed=False,
                need_user_confirm=False,
                risk_level=risk_level,
                reason=f"Missing permissions: {sorted(p.value for p in missing)}",
            )

        need_confirm = bool(required_set & self._confirm) or risk_level == RiskLevel.HIGH
        return PolicyDecision(
            allowed=True,
            need_user_confirm=need_confirm,
            risk_level=risk_level,
            confirm_prompt=(f"确认执行操作：{action_summary}" if need_confirm else None),
        )

