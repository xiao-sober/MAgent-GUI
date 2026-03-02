from __future__ import annotations

import asyncio
import json
import math
from dataclasses import dataclass
from typing import Any, Callable, Mapping

from app.agents.policies import Permission, PolicyEngine, RiskLevel
from app.main.settings import get_settings
from app.services.llm.prompt_loader import load_prompt
from app.services.registry import ServiceRegistry
from app.state.permissions import PermissionsStore


EventCallback = Callable[[dict[str, Any]], None]


@dataclass(frozen=True)
class DesktopControlDecision:
    thought: str
    action: str
    parameters: dict[str, Any]
    raw: str


def _resolve_vl_pixel_bounds(*, model: str, min_pixels: int, max_pixels: int) -> tuple[int, int]:
    model_norm = (model or "").strip().lower()
    resolved_min = int(min_pixels)
    resolved_max = int(max_pixels)

    # DashScope Qwen3-Omni family requires a larger lower bound too (observed: >=24576).
    if "omni" in model_norm:
        resolved_min = max(resolved_min, 24576)

    # DashScope Qwen3-VL family requires `min_pixels >= 65536` (256*256).
    if "qwen3-vl" in model_norm:
        resolved_min = max(resolved_min, 65536)

    if resolved_max < resolved_min:
        resolved_max = resolved_min
    return resolved_min, resolved_max


def _extract_json_object(text: str) -> dict[str, Any]:
    s = (text or "").strip()
    if not s:
        raise ValueError("Empty model response")

    # Strip fenced code blocks if present.
    if "```" in s:
        lines = s.splitlines()
        for i, line in enumerate(lines):
            if line.strip().lower().startswith("```json") or line.strip() == "```":
                remaining = "\n".join(lines[i + 1 :])
                if "```" in remaining:
                    remaining = remaining.split("```", 1)[0]
                s = remaining.strip()
                break

    try:
        data = json.loads(s)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass

    # Fallback: take the first {...} span.
    start = s.find("{")
    end = s.rfind("}")
    if start >= 0 and end > start:
        data = json.loads(s[start : end + 1])
        if isinstance(data, dict):
            return data

    raise ValueError("Model response is not a JSON object")


def _compute_processed_dims(
    *,
    width: int,
    height: int,
    factor: int,
    min_pixels: int,
    max_pixels: int,
    vl_high_resolution_images: bool,
) -> tuple[int, int]:
    if vl_high_resolution_images:
        max_pixels = 16384 * factor * factor

    if width <= 0 or height <= 0:
        raise ValueError("Invalid image size")

    h_bar = round(height / factor) * factor
    w_bar = round(width / factor) * factor

    pixels = h_bar * w_bar
    if pixels > max_pixels:
        beta = math.sqrt((height * width) / max_pixels)
        h_bar = math.floor(height / beta / factor) * factor
        w_bar = math.floor(width / beta / factor) * factor
    elif pixels < min_pixels:
        beta = math.sqrt(min_pixels / (height * width))
        h_bar = math.ceil(height * beta / factor) * factor
        w_bar = math.ceil(width * beta / factor) * factor

    h_bar = max(int(h_bar), factor)
    w_bar = max(int(w_bar), factor)
    return w_bar, h_bar


def map_desktop_point(
    *,
    x: int,
    y: int,
    image_width: int,
    image_height: int,
    factor: int,
    min_pixels: int,
    max_pixels: int,
    vl_high_resolution_images: bool,
) -> tuple[int, int, int, int]:
    w_bar, h_bar = _compute_processed_dims(
        width=image_width,
        height=image_height,
        factor=factor,
        min_pixels=min_pixels,
        max_pixels=max_pixels,
        vl_high_resolution_images=vl_high_resolution_images,
    )

    mapped_x = int(x / w_bar * image_width)
    mapped_y = int(y / h_bar * image_height)

    mapped_x = max(0, min(mapped_x, image_width - 1))
    mapped_y = max(0, min(mapped_y, image_height - 1))
    return mapped_x, mapped_y, w_bar, h_bar


class DesktopControlAgent:
    def __init__(
        self,
        *,
        services: ServiceRegistry,
        permissions_store: PermissionsStore,
        on_event: EventCallback | None = None,
    ) -> None:
        self._services = services
        self._permissions_store = permissions_store
        self._on_event = on_event

    def _emit(self, event: dict[str, Any]) -> None:
        if self._on_event is not None:
            self._on_event(event)

    def _policy(self) -> PolicyEngine:
        return PolicyEngine(
            allowed_permissions=self._permissions_store.allowed_permissions,
            require_confirm_permissions=self._permissions_store.require_confirm_permissions,
        )

    async def _next_decision(
        self,
        *,
        instruction: str,
        recent_actions_text: str,
        vl_high_resolution_images: bool,
        min_pixels: int,
        max_pixels: int,
        factor: int,
        llm_model: str,
        enable_thinking: bool,
        thinking_budget: int,
    ) -> tuple[DesktopControlDecision, dict[str, Any], dict[str, Any]]:
        engine = self._policy()
        snap_decision = engine.evaluate(
            required=[Permission.READ_SCREEN],
            risk_level=RiskLevel.LOW,
            action_summary="screen.snapshot",
        )
        if not snap_decision.allowed:
            raise PermissionError(snap_decision.reason or "READ_SCREEN denied")

        snap = await self._services.desktop.snapshot()
        base64_screenshot = str(snap.get("base64_screenshot") or "")
        meta = dict(snap.get("meta") or {})
        self._emit({"type": "gui_screenshot_taken", "meta": {k: meta.get(k) for k in ("provider", "width", "height", "mode", "window_title")}})

        if not base64_screenshot:
            raise RuntimeError("Desktop snapshot returned empty base64_screenshot")

        system_prompt = load_prompt("desktop_control_system")
        data_url = f"data:image/png;base64,{base64_screenshot}"
        messages = [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": [
                    {
                        "type": "image_url",
                        "image_url": {"url": data_url},
                        "min_pixels": int(min_pixels),
                        "max_pixels": int(max_pixels),
                    },
                    {"type": "text", "text": instruction},
                    {"type": "text", "text": recent_actions_text},
                ],
            },
        ]

        extra_body: dict[str, Any] = {"vl_high_resolution_images": bool(vl_high_resolution_images)}
        if enable_thinking:
            extra_body["enable_thinking"] = True
            if thinking_budget > 0:
                extra_body["thinking_budget"] = int(thinking_budget)
        raw = await self._services.llm.chat_complete(
            model=llm_model,
            messages=messages,
            extra_body=extra_body,
        )
        parsed = _extract_json_object(raw)

        thought = str(parsed.get("thought") or "")
        action = str(parsed.get("action") or "").strip().upper()
        params = parsed.get("parameters") if isinstance(parsed.get("parameters"), dict) else {}

        decision = DesktopControlDecision(thought=thought, action=action, parameters=dict(params), raw=raw)
        self._emit({"type": "gui_model_decision", "action": action, "parameters": params, "thought": thought})
        return decision, meta, snap

    async def run(
        self,
        *,
        instruction: str,
        dangerous: bool,
        max_steps: int | None = None,
        vl_high_resolution_images: bool | None = None,
        llm_model: str | None = None,
        enable_thinking: bool | None = None,
        thinking_budget: int | None = None,
    ) -> dict[str, Any]:
        settings = get_settings()
        max_steps = int(max_steps or settings.gui_max_steps)
        vl_high_resolution_images = bool(settings.gui_vl_high_resolution_images) if vl_high_resolution_images is None else bool(vl_high_resolution_images)
        base_min_pixels = int(settings.gui_min_pixels)
        base_max_pixels = int(settings.gui_max_pixels)
        factor = int(settings.gui_factor)
        post_action_sleep_s = max(int(getattr(settings, "gui_post_action_sleep_ms", 800)), 0) / 1000.0
        resolved_llm_model = (llm_model or "").strip() or (settings.gui_model or "").strip() or settings.llm_model
        resolved_enable_thinking = bool(settings.llm_enable_thinking) if enable_thinking is None else bool(enable_thinking)
        resolved_thinking_budget = int(settings.llm_thinking_budget or 0) if thinking_budget is None else int(thinking_budget or 0)
        min_pixels, max_pixels = _resolve_vl_pixel_bounds(model=resolved_llm_model, min_pixels=base_min_pixels, max_pixels=base_max_pixels)

        actions: list[dict[str, Any]] = []
        self._emit(
            {
                "type": "gui_run_started",
                "instruction": instruction,
                "dangerous": bool(dangerous),
                "max_steps": max_steps,
                "llm_model": resolved_llm_model,
                "enable_thinking": resolved_enable_thinking,
                "thinking_budget": resolved_thinking_budget,
            }
        )

        for step_index in range(max_steps):
            self._emit({"type": "gui_step_started", "step_index": step_index})

            recent = actions[-3:]
            recent_actions_text = ""
            if recent:
                summaries: list[str] = []
                for r in recent:
                    a = str(r.get("executed_action") or r.get("action") or "")
                    mapped = r.get("mapped") if isinstance(r.get("mapped"), dict) else None
                    model_params = r.get("parameters") if isinstance(r.get("parameters"), dict) else {}
                    exec_params = r.get("executed_parameters") if isinstance(r.get("executed_parameters"), dict) else model_params
                    desc = model_params.get("description") if isinstance(model_params.get("description"), str) else ""
                    if a == "TYPE":
                        text = str(exec_params.get("text") or "").replace("\n", " ").strip()
                        if len(text) > 64:
                            text = text[:64] + "…"
                        needs_enter = bool(exec_params.get("needs_enter", False))
                        summaries.append(f'TYPE("{text}", enter={needs_enter})'.strip())
                    elif a == "KEY_PRESS":
                        key = str(exec_params.get("key") or "").strip()
                        summaries.append(f"KEY_PRESS({key})".strip())
                    elif a == "SCROLL":
                        direction = str(exec_params.get("direction") or "").strip()
                        amount = str(exec_params.get("amount") or "").strip()
                        summaries.append(f"SCROLL({direction},{amount})".strip())
                    elif mapped and "x" in mapped and "y" in mapped:
                        summaries.append(f"{a}({mapped.get('x')},{mapped.get('y')}) {desc}".strip())
                    else:
                        summaries.append(f"{a} {desc}".strip())
                recent_actions_text = "已执行动作（最近3步）：" + "; ".join(summaries)

            decision, meta, _snap = await self._next_decision(
                instruction=instruction,
                recent_actions_text=recent_actions_text,
                vl_high_resolution_images=vl_high_resolution_images,
                min_pixels=min_pixels,
                max_pixels=max_pixels,
                factor=factor,
                llm_model=resolved_llm_model,
                enable_thinking=resolved_enable_thinking,
                thinking_budget=resolved_thinking_budget,
            )

            action = decision.action
            params = dict(decision.parameters)

            if action == "FINISH":
                message = str(params.get("message") or "finished")
                self._emit({"type": "gui_finished", "message": message})
                return {"final_message": message, "actions": actions}

            if action == "FAIL":
                reason = str(params.get("reason") or "failed")
                self._emit({"type": "gui_failed", "reason": reason})
                return {"final_message": reason, "actions": actions, "failed": True}

            model_action = action
            model_params = dict(params)
            execute_action = model_action
            exec_params: dict[str, Any] = dict(model_params)

            instruction_norm = (instruction or "").lower()
            wants_submit = any(k in instruction_norm for k in ("搜索", "查询", "检索", "查找", "search", "submit"))

            if execute_action == "TYPE" and wants_submit:
                text = str(exec_params.get("text") or "").strip()
                if text and "\n" not in text and len(text) <= 256:
                    last = actions[-1] if actions else None
                    last_exec_action = str(last.get("executed_action") or "") if isinstance(last, dict) else ""
                    last_exec_params = (
                        last.get("executed_parameters")
                        if isinstance(last, dict) and isinstance(last.get("executed_parameters"), dict)
                        else (last.get("parameters") if isinstance(last, dict) and isinstance(last.get("parameters"), dict) else {})
                    )
                    last_text = str(last_exec_params.get("text") or "").strip()

                    if last_exec_action == "TYPE" and last_text == text:
                        execute_action = "KEY_PRESS"
                        exec_params = {"key": "enter"}
                        self._emit(
                            {
                                "type": "gui_action_adjusted",
                                "from": {"action": model_action, "parameters": model_params},
                                "to": {"action": execute_action, "parameters": dict(exec_params)},
                                "reason": "Prevent duplicate typing; submit with enter",
                            }
                        )
                    elif not bool(exec_params.get("needs_enter", False)):
                        exec_params["needs_enter"] = True
                        self._emit(
                            {
                                "type": "gui_action_adjusted",
                                "from": {"action": model_action, "parameters": model_params},
                                "to": {"action": execute_action, "parameters": dict(exec_params)},
                                "reason": "Instruction indicates submit/search; force needs_enter=true",
                            }
                        )

            engine = self._policy()
            exec_decision = engine.evaluate(
                required=[Permission.CONTROL_SCREEN],
                risk_level=RiskLevel.MEDIUM,
                action_summary=f"{execute_action}({exec_params})",
            )
            if not exec_decision.allowed:
                reason = exec_decision.reason or "CONTROL_SCREEN denied"
                self._emit({"type": "gui_action_denied", "action": execute_action, "reason": reason})
                return {"final_message": reason, "actions": actions, "failed": True}

            if exec_decision.need_user_confirm and not dangerous:
                prompt = exec_decision.confirm_prompt or "Need user confirmation"
                self._emit({"type": "gui_action_preview", "action": execute_action, "parameters": exec_params, "confirm_prompt": prompt})
                return {
                    "final_message": prompt,
                    "actions": actions,
                    "need_user_confirm": True,
                    "confirm_prompt": prompt,
                    "pending_action": {"action": execute_action, "parameters": exec_params, "meta": meta},
                }

            mapped = None
            if execute_action in {"CLICK", "DOUBLE_CLICK"}:
                width = int(meta.get("width") or 0)
                height = int(meta.get("height") or 0)
                if width <= 0 or height <= 0:
                    raise RuntimeError("Missing screenshot width/height for coordinate mapping")
                mapped_x, mapped_y, w_bar, h_bar = map_desktop_point(
                    x=int(exec_params.get("x")),
                    y=int(exec_params.get("y")),
                    image_width=width,
                    image_height=height,
                    factor=factor,
                    min_pixels=min_pixels,
                    max_pixels=max_pixels,
                    vl_high_resolution_images=vl_high_resolution_images,
                )
                mapped = {"x": mapped_x, "y": mapped_y, "w_bar": w_bar, "h_bar": h_bar, "width": width, "height": height}
                self._emit({"type": "gui_coordinate_mapped", **mapped})
                exec_params = {"x": mapped_x, "y": mapped_y}

                last = actions[-1] if actions else None
                if execute_action == "CLICK" and isinstance(last, dict):
                    last_mapped = last.get("mapped") if isinstance(last.get("mapped"), dict) else None
                    if last_mapped and abs(int(last_mapped.get("x", -999)) - mapped_x) <= 3 and abs(int(last_mapped.get("y", -999)) - mapped_y) <= 3:
                        execute_action = "DOUBLE_CLICK"
                        self._emit({"type": "gui_action_upgraded", "from": "CLICK", "to": "DOUBLE_CLICK", "x": mapped_x, "y": mapped_y})

            result = await self._services.desktop.action(execute_action, dict(exec_params))
            record = {
                "step_index": step_index,
                "model_action": model_action,
                "executed_action": execute_action,
                "parameters": model_params,
                "executed_parameters": dict(exec_params),
                "mapped": mapped,
                "result": result,
            }
            actions.append(record)
            self._emit({"type": "gui_action_executed", "record": {"step_index": step_index, "action": execute_action}})

            if post_action_sleep_s > 0 and execute_action in {"CLICK", "DOUBLE_CLICK", "TYPE", "SCROLL", "KEY_PRESS"}:
                sleep_s = post_action_sleep_s
                if execute_action == "DOUBLE_CLICK":
                    sleep_s = max(sleep_s, 1.2)
                elif execute_action == "TYPE" and bool(exec_params.get("needs_enter", False)):
                    sleep_s = max(sleep_s, 1.5)
                elif execute_action == "KEY_PRESS" and str(exec_params.get("key") or "").strip().lower() in {"enter", "return"}:
                    sleep_s = max(sleep_s, 1.2)
                await asyncio.sleep(sleep_s)

        reason = f"Max steps exceeded: {max_steps}"
        self._emit({"type": "gui_failed", "reason": reason})
        return {"final_message": reason, "actions": actions, "failed": True}


__all__ = ["DesktopControlAgent"]
