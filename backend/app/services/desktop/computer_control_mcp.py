from __future__ import annotations

import asyncio
import base64
from pathlib import Path
from typing import Any, Dict

import pyautogui
from PIL import Image as PILImage

from app.services.desktop.base import DesktopService


class ComputerControlMcpDesktopService(DesktopService):
    """Desktop provider backed by the local `computer-control-mcp` package."""

    async def snapshot(self) -> Dict[str, Any]:
        from computer_control_mcp.core import take_screenshot

        result = await asyncio.to_thread(
            take_screenshot,
            mode="whole_screen",
            save_to_downloads=False,
            use_wgc=False,
        )
        if isinstance(result, str):
            raise RuntimeError(result)
        if not isinstance(result, list):
            raise RuntimeError("Unexpected screenshot result type")

        meta = next((item for item in result if isinstance(item, dict)), {})
        file_path = meta.get("file_path")
        if not isinstance(file_path, str) or not file_path:
            raise RuntimeError("Screenshot did not return a file_path")

        image_path = Path(file_path)
        image_bytes = image_path.read_bytes()
        base64_screenshot = base64.b64encode(image_bytes).decode("ascii")

        width = height = None
        try:
            with PILImage.open(image_path) as img:
                width, height = img.size
        except Exception:
            width = height = None

        meta_out = dict(meta)
        meta_out.setdefault("provider", "computer-control-mcp")
        if width is not None and height is not None:
            meta_out["width"] = int(width)
            meta_out["height"] = int(height)

        return {"base64_screenshot": base64_screenshot, "meta": meta_out}

    async def action(self, name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        action = (name or "").strip()
        action_norm = action.lower()
        if action_norm.startswith("screen."):
            action_norm = action_norm.split(".", 1)[1]

        if action_norm == "click":
            from computer_control_mcp.core import click_screen

            if "x" not in payload or "y" not in payload:
                return {"provider": "computer-control-mcp", "action": "CLICK", "status": "error", "error": "Missing x/y"}
            x = int(payload.get("x"))
            y = int(payload.get("y"))
            msg = await asyncio.to_thread(click_screen, x=x, y=y)
            return {"provider": "computer-control-mcp", "action": "CLICK", "status": "ok", "message": msg}

        if action_norm in {"double_click", "doubleclick"}:
            if "x" not in payload or "y" not in payload:
                return {
                    "provider": "computer-control-mcp",
                    "action": "DOUBLE_CLICK",
                    "status": "error",
                    "error": "Missing x/y",
                }
            x = int(payload.get("x"))
            y = int(payload.get("y"))
            await asyncio.to_thread(pyautogui.doubleClick, x=x, y=y)
            return {"provider": "computer-control-mcp", "action": "DOUBLE_CLICK", "status": "ok", "x": x, "y": y}

        if action_norm == "type":
            from computer_control_mcp.core import press_key, type_text

            if "text" not in payload:
                return {"provider": "computer-control-mcp", "action": "TYPE", "status": "error", "error": "Missing text"}
            text = str(payload.get("text") or "")
            needs_enter = bool(payload.get("needs_enter", False))
            msg = await asyncio.to_thread(type_text, text=text)
            if needs_enter:
                await asyncio.to_thread(press_key, key="enter")
            return {"provider": "computer-control-mcp", "action": "TYPE", "status": "ok", "message": msg, "needs_enter": needs_enter}

        if action_norm == "scroll":
            if "direction" not in payload or "amount" not in payload:
                return {
                    "provider": "computer-control-mcp",
                    "action": "SCROLL",
                    "status": "error",
                    "error": "Missing direction/amount",
                }
            direction = str(payload.get("direction") or "").strip().lower()
            amount = str(payload.get("amount") or "").strip().lower()

            scroll_amounts = {"small": 50, "medium": 200, "large": 500}
            units = scroll_amounts.get(amount, scroll_amounts["medium"])
            delta = units if direction == "up" else -units
            await asyncio.to_thread(pyautogui.scroll, delta)
            return {
                "provider": "computer-control-mcp",
                "action": "SCROLL",
                "status": "ok",
                "direction": direction,
                "amount": amount,
                "units": delta,
            }

        if action_norm in {"key_press", "keypress", "key-press"}:
            from computer_control_mcp.core import press_key, press_keys

            if "key" not in payload:
                return {"provider": "computer-control-mcp", "action": "KEY_PRESS", "status": "error", "error": "Missing key"}
            key = str(payload.get("key") or "").strip().lower()
            if "+" in key:
                combo = [part.strip() for part in key.split("+") if part.strip()]
                msg = await asyncio.to_thread(press_keys, keys=[combo])
            else:
                msg = await asyncio.to_thread(press_key, key=key)
            return {"provider": "computer-control-mcp", "action": "KEY_PRESS", "status": "ok", "message": msg, "key": key}

        return {"provider": "computer-control-mcp", "action": action, "status": "error", "error": f"Unknown action: {name}"}


__all__ = ["ComputerControlMcpDesktopService"]
