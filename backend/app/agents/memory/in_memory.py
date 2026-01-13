from __future__ import annotations

from typing import Any, Dict, List

from app.agents.memory.base import Memory


class InMemoryMemory(Memory):
    def __init__(self) -> None:
        self._events: List[Dict[str, Any]] = []

    def append(self, event: Dict[str, Any]) -> None:
        self._events.append(event)

    def list(self) -> List[Dict[str, Any]]:
        return list(self._events)

