from __future__ import annotations

from typing import Any, Dict

from app.services.tools.base import ToolService


class MockToolService(ToolService):
    async def run(self, name: str, arguments: Dict[str, Any]) -> Dict[str, Any]:
        return {"name": name, "arguments": arguments, "result": "ok"}

