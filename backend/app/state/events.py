from __future__ import annotations

import json
from typing import Any, Dict


def encode_sse(event: Dict[str, Any]) -> bytes:
    event_id = event.get("event_id")
    event_type = event.get("type", "message")
    data = json.dumps(event, ensure_ascii=False)
    lines = []
    if event_id is not None:
        lines.append(f"id: {event_id}")
    lines.append(f"event: {event_type}")
    lines.append(f"data: {data}")
    lines.append("")
    return ("\n".join(lines) + "\n").encode("utf-8")

