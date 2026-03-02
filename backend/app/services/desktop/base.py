from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Dict


class DesktopService(ABC):
    @abstractmethod
    async def snapshot(self) -> Dict[str, Any]: ...

    @abstractmethod
    async def action(self, name: str, payload: Dict[str, Any]) -> Dict[str, Any]: ...
