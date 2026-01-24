from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Iterable, Mapping

from app.agents.policies.permissions import Permission, RiskLevel


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    required_permissions: tuple[Permission, ...] = ()
    risk_level: RiskLevel = RiskLevel.LOW

    def summarize(self, arguments: Mapping[str, Any]) -> str:
        return f"{self.name}({dict(arguments)})"


DEFAULT_TOOLS: Dict[str, ToolSpec] = {
    "screen.snapshot": ToolSpec(
        name="screen.snapshot",
        description="Capture a screenshot (base64).",
        required_permissions=(Permission.READ_SCREEN,),
        risk_level=RiskLevel.LOW,
    ),
    "screen.click": ToolSpec(
        name="screen.click",
        description="Mouse click on screen.",
        required_permissions=(Permission.CONTROL_SCREEN,),
        risk_level=RiskLevel.MEDIUM,
    ),
    "screen.type": ToolSpec(
        name="screen.type",
        description="Type text into focused input.",
        required_permissions=(Permission.CONTROL_SCREEN,),
        risk_level=RiskLevel.MEDIUM,
    ),
    "file.read": ToolSpec(
        name="file.read",
        description="Read a file from disk.",
        required_permissions=(Permission.FILE_ACCESS,),
        risk_level=RiskLevel.MEDIUM,
    ),
    "file.write": ToolSpec(
        name="file.write",
        description="Write a file to disk.",
        required_permissions=(Permission.FILE_ACCESS,),
        risk_level=RiskLevel.HIGH,
    ),
    "network.fetch": ToolSpec(
        name="network.fetch",
        description="Fetch a URL.",
        required_permissions=(Permission.NETWORK_ACCESS,),
        risk_level=RiskLevel.MEDIUM,
    ),
}


def get_tool_registry(extra: Iterable[ToolSpec] = ()) -> Dict[str, ToolSpec]:
    registry = dict(DEFAULT_TOOLS)
    for tool in extra:
        registry[tool.name] = tool
    return registry

