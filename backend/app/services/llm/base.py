from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, AsyncIterator


class LLMService(ABC):
    @abstractmethod
    async def complete(self, prompt: str) -> str: ...

    async def stream_complete(
        self,
        prompt: str,
        *,
        model: str | None = None,
        extra_body: dict[str, Any] | None = None,
    ) -> AsyncIterator[str]:
        _ = model, extra_body
        yield await self.complete(prompt)

    async def chat_complete(
        self,
        *,
        model: str,
        messages: list[dict[str, Any]],
        extra_body: dict[str, Any] | None = None,
    ) -> str:
        raise NotImplementedError
