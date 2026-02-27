from __future__ import annotations

from abc import ABC, abstractmethod
from typing import AsyncIterator


class LLMService(ABC):
    @abstractmethod
    async def complete(self, prompt: str) -> str: ...

    async def stream_complete(self, prompt: str) -> AsyncIterator[str]:
        yield await self.complete(prompt)
