from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Dict


class ToolService(ABC):
    @abstractmethod
    async def run(self, name: str, arguments: Dict[str, Any]) -> Dict[str, Any]: ...

