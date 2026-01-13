from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Dict, List


class Memory(ABC):
    @abstractmethod
    def append(self, event: Dict[str, Any]) -> None: ...

    @abstractmethod
    def list(self) -> List[Dict[str, Any]]: ...

