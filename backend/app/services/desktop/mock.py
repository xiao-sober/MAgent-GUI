from __future__ import annotations

from typing import Any, Dict

from app.services.desktop.base import DesktopService


class MockDesktopService(DesktopService):
    async def action(self, name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        return {"action": name, "payload": payload, "status": "ok"}

