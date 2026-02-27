from __future__ import annotations

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import httpx

from app.services.llm.base import LLMService


@dataclass(frozen=True)
class BailianModelResolution:
    requested: str
    resolved: str
    used_fallback: bool


def _resolve_model(model: str) -> BailianModelResolution:
    requested = model.strip()
    if requested.endswith("-realtime"):
        resolved = requested[: -len("-realtime")]
        return BailianModelResolution(requested=requested, resolved=resolved, used_fallback=True)
    return BailianModelResolution(requested=requested, resolved=requested, used_fallback=False)


class BailianCompatibleLLMService(LLMService):
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        base_url: str = "https://dashscope.aliyuncs.com/compatible-mode/v1",
        timeout_s: float = 60.0,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._base_url = base_url.rstrip("/")
        self._timeout_s = timeout_s
        self._model_resolution = _resolve_model(model)

    def model_resolution(self) -> BailianModelResolution:
        return self._model_resolution

    async def complete(self, prompt: str) -> str:
        chunks: list[str] = []
        async for delta in self.stream_complete(prompt):
            chunks.append(delta)
        return "".join(chunks)

    async def stream_complete(self, prompt: str) -> AsyncIterator[str]:
        resolution = self._model_resolution
        if not resolution.resolved:
            raise ValueError("LLM model is empty")
        if not self._api_key:
            raise ValueError("LLM api_key is empty")

        url = f"{self._base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        payload: dict[str, Any] = {
            "model": resolution.resolved,
            "stream": True,
            "messages": [
                {
                    "role": "user",
                    "content": [{"type": "text", "text": prompt}],
                }
            ],
        }

        timeout = httpx.Timeout(self._timeout_s, connect=10.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", url, headers=headers, json=payload) as resp:
                if resp.status_code >= 400:
                    body = (await resp.aread()).decode("utf-8", errors="replace")
                    raise RuntimeError(f"Bailian chat.completions failed: HTTP {resp.status_code}: {body}")

                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    if line.startswith(":"):
                        continue
                    if not line.startswith("data:"):
                        continue

                    data = line[len("data:") :].strip()
                    if not data or data == "[DONE]":
                        break

                    try:
                        event = json.loads(data)
                    except json.JSONDecodeError:
                        continue

                    for chunk in _extract_text_deltas(event):
                        if chunk:
                            yield chunk


def _extract_text_deltas(event: dict[str, Any]) -> list[str]:
    choices = event.get("choices")
    if not isinstance(choices, list) or not choices:
        return []
    delta = choices[0].get("delta")
    if not isinstance(delta, dict):
        return []
    content = delta.get("content")
    if isinstance(content, str):
        return [content]
    if isinstance(content, list):
        out: list[str] = []
        for part in content:
            if not isinstance(part, dict):
                continue
            if part.get("type") == "text" and isinstance(part.get("text"), str):
                out.append(part["text"])
        return out
    return []


__all__ = ["BailianCompatibleLLMService", "BailianModelResolution"]
