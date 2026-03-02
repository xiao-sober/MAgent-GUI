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


def _looks_like_stream_required_error(body_text: str) -> bool:
    text = (body_text or "").lower()
    if not text:
        return False
    # DashScope/Qwen omni models sometimes require `stream=true`.
    return "stream" in text and ("true" in text or "must" in text or "required" in text)


def _should_force_stream(*, model: str, extra_body: dict[str, Any] | None) -> bool:
    model_norm = (model or "").strip().lower()
    if "omni" in model_norm:
        return True
    if not extra_body:
        return False
    if bool(extra_body.get("enable_thinking", False)) or "thinking_budget" in extra_body:
        return True
    # Audio/multi-modal streaming payloads are typically stream-only.
    if "audio" in extra_body or "modalities" in extra_body:
        return True
    return False


def _apply_model_default_payload_overrides(payload: dict[str, Any]) -> None:
    model_norm = str(payload.get("model") or "").strip().lower()
    if not model_norm:
        return

    # Qwen omni family: default to text-only modalities unless explicitly set.
    if "omni" in model_norm and "modalities" not in payload:
        payload["modalities"] = ["text"]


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

    async def chat_complete(
        self,
        *,
        model: str,
        messages: list[dict[str, Any]],
        extra_body: dict[str, Any] | None = None,
    ) -> str:
        requested_model = (model or "").strip() or self._model
        resolution = _resolve_model(requested_model)
        if not resolution.resolved:
            raise ValueError("LLM model is empty")
        if not self._api_key:
            raise ValueError("LLM api_key is empty")

        url = f"{self._base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        base_payload: dict[str, Any] = {
            "model": resolution.resolved,
            "messages": messages,
        }
        if extra_body:
            base_payload.update(dict(extra_body))
        _apply_model_default_payload_overrides(base_payload)

        force_stream = _should_force_stream(model=resolution.resolved, extra_body=extra_body)

        timeout = httpx.Timeout(self._timeout_s, connect=10.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            if not force_stream:
                payload = dict(base_payload)
                payload["stream"] = False
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code < 400:
                    return _extract_message_content(resp.json())

                body = resp.text
                if _looks_like_stream_required_error(body):
                    force_stream = True
                else:
                    raise RuntimeError(f"Bailian chat.completions failed: HTTP {resp.status_code}: {body}")

            payload = dict(base_payload)
            payload["stream"] = True
            async with client.stream("POST", url, headers=headers, json=payload) as resp:
                if resp.status_code >= 400:
                    body = (await resp.aread()).decode("utf-8", errors="replace")
                    raise RuntimeError(f"Bailian chat.completions failed: HTTP {resp.status_code}: {body}")

                chunks: list[str] = []
                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    if line.startswith(":"):
                        continue
                    if not line.startswith("data:"):
                        continue

                    data = line[len("data:") :].strip()
                    if not data:
                        continue
                    if data == "[DONE]":
                        break

                    try:
                        event = json.loads(data)
                    except json.JSONDecodeError:
                        continue

                    if isinstance(event, dict) and "error" in event:
                        err = event.get("error")
                        if isinstance(err, dict):
                            msg = str(err.get("message") or json.dumps(err, ensure_ascii=False))
                        else:
                            msg = str(err)
                        raise RuntimeError(f"Bailian chat.completions stream error: {msg}")

                    for chunk in _extract_text_deltas(event):
                        if chunk:
                            chunks.append(chunk)

                return "".join(chunks)

    async def stream_complete(
        self,
        prompt: str,
        *,
        model: str | None = None,
        extra_body: dict[str, Any] | None = None,
    ) -> AsyncIterator[str]:
        resolution = self._model_resolution if not (model or "").strip() else _resolve_model(str(model))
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
        if extra_body:
            payload.update(dict(extra_body))
        _apply_model_default_payload_overrides(payload)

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

                    if isinstance(event, dict) and "error" in event:
                        err = event.get("error")
                        if isinstance(err, dict):
                            msg = str(err.get("message") or json.dumps(err, ensure_ascii=False))
                        else:
                            msg = str(err)
                        raise RuntimeError(f"Bailian chat.completions stream error: {msg}")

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


def _extract_message_content(event: dict[str, Any]) -> str:
    choices = event.get("choices")
    if not isinstance(choices, list) or not choices:
        raise RuntimeError("Bailian response missing choices")
    message = choices[0].get("message")
    if not isinstance(message, dict):
        raise RuntimeError("Bailian response missing message")
    content = message.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        out: list[str] = []
        for part in content:
            if not isinstance(part, dict):
                continue
            if part.get("type") == "text" and isinstance(part.get("text"), str):
                out.append(part["text"])
        return "".join(out)
    raise RuntimeError("Bailian response has unsupported message.content type")


__all__ = ["BailianCompatibleLLMService", "BailianModelResolution"]
