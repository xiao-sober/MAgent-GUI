from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass
from time import monotonic
from typing import Any

from app.services.registry import ServiceRegistry


EventCallback = Callable[[dict[str, Any]], None]


@dataclass(frozen=True)
class TextChatOutput:
    assistant_text: str


class TextChatAgent:
    def __init__(self, *, services: ServiceRegistry, on_event: EventCallback | None = None) -> None:
        self._services = services
        self._on_event = on_event

    def _emit(self, event: dict[str, Any]) -> None:
        if self._on_event is not None:
            self._on_event(event)

    async def run(self, message: str) -> TextChatOutput:
        model_info: dict[str, Any] = {}
        resolution = getattr(self._services.llm, "model_resolution", None)
        if callable(resolution):
            try:
                res = resolution()
                model_info = {
                    "llm_model_requested": getattr(res, "requested", ""),
                    "llm_model_resolved": getattr(res, "resolved", ""),
                    "llm_model_fallback": bool(getattr(res, "used_fallback", False)),
                }
            except Exception:
                model_info = {}

        self._emit({"type": "assistant_message_started", **model_info})

        assistant_text = ""
        buffer = ""
        last_emit = monotonic()

        async for delta in self._services.llm.stream_complete(message):
            assistant_text += delta
            buffer += delta

            now = monotonic()
            if len(buffer) >= 40 or now - last_emit >= 0.08:
                self._emit({"type": "assistant_message_delta", "delta": buffer})
                buffer = ""
                last_emit = now

            await asyncio.sleep(0)

        if buffer:
            self._emit({"type": "assistant_message_delta", "delta": buffer})

        self._emit({"type": "assistant_message_finished", "assistant_text": assistant_text})
        return TextChatOutput(assistant_text=assistant_text)


__all__ = ["TextChatAgent", "TextChatOutput"]
