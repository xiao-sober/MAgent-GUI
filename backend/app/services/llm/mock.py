from __future__ import annotations

import json
from typing import Any

from app.services.llm.base import LLMService


class MockLLMService(LLMService):
    async def complete(self, prompt: str) -> str:
        return f"[mock-llm] {prompt}"

    async def chat_complete(
        self,
        *,
        model: str,
        messages: list[dict[str, Any]],
        extra_body: dict[str, Any] | None = None,
    ) -> str:
        _ = model, messages, extra_body
        return json.dumps(
            {
                "thought": "Using mock LLM; returning FINISH immediately.",
                "action": "FINISH",
                "parameters": {"message": "mock: finished"},
            },
            ensure_ascii=False,
        )
