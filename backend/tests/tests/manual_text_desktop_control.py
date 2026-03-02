from __future__ import annotations

import argparse
import json
import time
from typing import Any, Dict, Iterable, Iterator, Optional

import httpx


# --- Quick-edit defaults (change here instead of .env) ---
# LLM model used by the desktop-control agent for screen understanding.
DEFAULT_LLM_MODEL = "qwen3-omni-flash-2025-12-01"
# DashScope thinking mode toggle (if the model supports it).
DEFAULT_ENABLE_THINKING = False
# Optional: thinking token budget (0 = provider default).
DEFAULT_THINKING_BUDGET = 0


def _iter_sse_events(lines: Iterable[str]) -> Iterator[Dict[str, Optional[str]]]:
    """Parse SSE text lines into event dicts with keys: id/event/data."""
    current: Dict[str, Optional[str]] = {"id": None, "event": None, "data": None}
    for raw in lines:
        line = raw.strip("\r")
        if not line:
            if current["data"] is not None:
                yield current
            current = {"id": None, "event": None, "data": None}
            continue
        if line.startswith(":"):
            continue
        if line.startswith("id:"):
            current["id"] = line[len("id:") :].strip()
            continue
        if line.startswith("event:"):
            current["event"] = line[len("event:") :].strip()
            continue
        if line.startswith("data:"):
            current["data"] = line[len("data:") :].strip()
            continue


def _try_parse_json(text: str) -> Any:
    try:
        return json.loads(text)
    except Exception:
        return text


def _print_json(obj: Any) -> None:
    print(json.dumps(obj, ensure_ascii=False, indent=2))


def _ensure_control_screen_permission(client: httpx.Client, api_url: str) -> None:
    settings_url = f"{api_url}/v1/settings/permissions"
    resp = client.get(settings_url)
    resp.raise_for_status()
    body = resp.json()

    allowed = set(body.get("allowed_permissions") or [])
    allowed.update({"READ_SCREEN", "CONTROL_SCREEN"})

    update_payload = {
        "sandbox_mode": bool(body.get("sandbox_mode", True)),
        "allowed_permissions": sorted(allowed),
        "require_confirm_permissions": list(body.get("require_confirm_permissions") or []),
    }
    upd = client.put(settings_url, json=update_payload)
    upd.raise_for_status()


def main() -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Manual smoke test: text instruction -> desktop-control agent -> desktop actions via backend.\n"
            "WARNING: this can control your mouse/keyboard. Use --dangerous to allow execution."
        )
    )
    parser.add_argument(
        "instruction",
        help='Text instruction, e.g. "帮我打开浏览器" or "点击搜索框输入 hello 并回车"',
    )
    parser.add_argument(
        "--api-url",
        default="http://127.0.0.1:8000/api",
        help="Backend API base url (default: http://127.0.0.1:8000/api)",
    )
    parser.add_argument(
        "--dangerous",
        action="store_true",
        help="Actually execute control-screen actions (mouse/keyboard). Without this, the task should stop at WAIT_CONFIRM.",
    )
    parser.add_argument(
        "--set-permissions",
        action="store_true",
        help="Update runtime permissions to include CONTROL_SCREEN (in-memory).",
    )
    parser.add_argument("--max-steps", type=int, default=8, help="Max GUI steps before failing")
    parser.add_argument(
        "--no-vl-high-resolution-images",
        action="store_true",
        help="Disable vl_high_resolution_images (faster/cheaper but less accurate coordinates).",
    )
    parser.add_argument(
        "--model",
        default=DEFAULT_LLM_MODEL,
        help="LLM model name for the desktop-control agent (edit DEFAULT_LLM_MODEL above).",
    )
    parser.add_argument(
        "--enable-thinking",
        default=DEFAULT_ENABLE_THINKING,
        action=argparse.BooleanOptionalAction,
        help="Toggle DashScope thinking mode (edit DEFAULT_ENABLE_THINKING above).",
    )
    parser.add_argument(
        "--thinking-budget",
        type=int,
        default=DEFAULT_THINKING_BUDGET,
        help="Thinking budget tokens (0 = provider default).",
    )
    parser.add_argument(
        "--trust-env",
        action="store_true",
        help="Use proxy-related environment variables (HTTP_PROXY/HTTPS_PROXY/NO_PROXY). Off by default to avoid local 127.0.0.1 being proxied.",
    )
    parser.add_argument("--timeout", type=float, default=120.0, help="Max seconds to wait for task completion")
    args = parser.parse_args()

    api_url = args.api_url.rstrip("/")
    deadline = time.monotonic() + float(args.timeout)

    with httpx.Client(timeout=httpx.Timeout(30.0), trust_env=bool(args.trust_env)) as client:
        # 1) Optional: ensure permissions allow CONTROL_SCREEN so the agent can proceed.
        try:
            if args.set_permissions:
                _ensure_control_screen_permission(client, api_url)
        except httpx.HTTPError as exc:
            print("Failed to update permissions via the backend API.")
            if isinstance(exc, httpx.HTTPStatusError):
                print(f"HTTP {exc.response.status_code} for {exc.request.url}")
                try:
                    print(exc.response.text)
                except Exception:
                    pass
            else:
                print(str(exc))
            print()
            print("Troubleshooting:")
            print("- Ensure the backend is running: `./scripts/dev/run.ps1` (port 8000).")
            print("- Check health: `curl http://127.0.0.1:8000/health`.")
            print("- If you use a system proxy (e.g. Clash), re-run with `--trust-env` OFF (default) or set NO_PROXY=127.0.0.1,localhost.")
            return 2

        # 2) Create task.
        create_url = f"{api_url}/v1/tasks"
        payload = {
            "goal": args.instruction,
            "dangerous": bool(args.dangerous),
            "max_steps": int(args.max_steps),
            "vl_high_resolution_images": not bool(args.no_vl_high_resolution_images),
            "llm_model": str(args.model or "").strip() or None,
            "enable_thinking": bool(args.enable_thinking),
            "thinking_budget": int(args.thinking_budget),
        }
        try:
            created = client.post(create_url, json=payload)
            created.raise_for_status()
        except httpx.HTTPError as exc:
            print("Failed to create task via the backend API.")
            if isinstance(exc, httpx.HTTPStatusError):
                print(f"HTTP {exc.response.status_code} for {exc.request.url}")
                try:
                    print(exc.response.text)
                except Exception:
                    pass
            else:
                print(str(exc))
            print()
            print("Troubleshooting:")
            print("- Ensure the backend is running: `./scripts/dev/run.ps1` (port 8000).")
            print("- Check health: `curl http://127.0.0.1:8000/health`.")
            print("- If you use a system proxy (e.g. Clash), re-run with `--trust-env` OFF (default) or set NO_PROXY=127.0.0.1,localhost.")
            return 2
        task_id = created.json()["task_id"]
        print(f"task_id={task_id}")

        # 3) Stream events until terminal status.
        events_url = f"{api_url}/v1/tasks/{task_id}/events"
        terminal_status: str | None = None

        with client.stream("GET", events_url, params={"after": 0}) as resp:
            resp.raise_for_status()
            for event in _iter_sse_events(resp.iter_lines()):
                if time.monotonic() > deadline:
                    print("Timeout while waiting for SSE events.")
                    break

                data_raw = event.get("data") or ""
                data = _try_parse_json(data_raw)

                # Print a compact line for quick feedback, but keep JSON when useful.
                if isinstance(data, dict):
                    et = data.get("type") or event.get("event") or "message"
                    if et == "assistant_message_delta":
                        # Avoid noisy output for token streaming; keep the delta.
                        print(str(data.get("delta") or ""), end="", flush=True)
                    else:
                        print()
                        print(f"[event] {et}")
                        _print_json(data)

                    if et == "task_updated" and str(data.get("status") or "") in {"DONE", "FAILED", "WAIT_CONFIRM"}:
                        terminal_status = str(data.get("status") or "")
                        break
                else:
                    print()
                    print(f"[event] {event.get('event')}")
                    print(str(data))

        print()
        status_url = f"{api_url}/v1/tasks/{task_id}"
        status_resp = client.get(status_url)
        status_resp.raise_for_status()
        status = status_resp.json()
        print(f"final_status={status.get('status')}")
        if status.get("last_error"):
            print(f"last_error={status.get('last_error')}")
        _print_json(status.get("metadata"))

        if (status.get("status") == "WAIT_CONFIRM") and not args.dangerous:
            print()
            print("Task is waiting for confirmation. Re-run with --dangerous to allow control-screen execution.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
