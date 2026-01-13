from __future__ import annotations

from app.services.llm.base import LLMService


class MockLLMService(LLMService):
    async def complete(self, prompt: str) -> str:
        return f"[mock-llm] {prompt}"

