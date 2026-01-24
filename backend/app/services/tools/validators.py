from __future__ import annotations

from typing import Any, Dict

from app.services.tools.registry import ToolSpec


def validate_tool_call(tool: ToolSpec, arguments: Dict[str, Any]) -> None:
    # Scaffold: enforce dict payload shape at minimum.
    if not isinstance(arguments, dict):
        raise TypeError("tool arguments must be an object")

