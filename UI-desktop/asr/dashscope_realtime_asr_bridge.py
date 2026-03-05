import base64
import json
import os
import queue
import socket
import sys
import threading
import time
import uuid

import websocket


DEFAULT_MODEL = "qwen3-asr-flash-realtime-2026-02-10"
DEFAULT_BASE_URL = "wss://dashscope.aliyuncs.com/api-ws/v1/realtime"
DEFAULT_SAMPLE_RATE = 16000


def _now_ms() -> int:
    return int(time.time() * 1000)


def _new_event_id() -> str:
    return f"evt_{_now_ms()}_{uuid.uuid4().hex[:8]}"


def _emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def _get_env(name: str) -> str | None:
    value = os.environ.get(name)
    if value is None:
        return None
    value = value.strip()
    return value or None


class DashScopeRealtimeASRBridge:
    def __init__(self) -> None:
        self._ws: websocket.WebSocket | None = None
        self._ws_thread: threading.Thread | None = None
        self._stop_event = threading.Event()
        self._send_q: queue.Queue[dict] = queue.Queue()
        self._server_vad_enabled = True

        self._model = _get_env("DASHSCOPE_REALTIME_MODEL") or DEFAULT_MODEL
        self._base_url = _get_env("DASHSCOPE_REALTIME_BASE_URL") or DEFAULT_BASE_URL

    def _build_url(self) -> str:
        return f"{self._base_url}?model={self._model}"

    def _headers(self) -> list[str]:
        api_key = _get_env("DASHSCOPE_API_KEY")
        if not api_key:
            api_key = _get_env("DASHSCOPE_API_KEY".lower())  # fallback, just in case
        if not api_key:
            raise RuntimeError("Missing DASHSCOPE_API_KEY in environment.")
        return [
            "Authorization: Bearer " + api_key,
            "OpenAI-Beta: realtime=v1",
        ]

    def _ensure_connected(self) -> None:
        if self._ws is not None:
            return

        url = self._build_url()
        headers = self._headers()

        self._stop_event.clear()
        try:
            self._ws = websocket.create_connection(
                url,
                header=headers,
                timeout=15,
            )
            # Don't treat "no server message for N seconds" as a fatal error.
            # Keep a short timeout so we can check stop_event periodically.
            self._ws.settimeout(1.0)
        except Exception as exc:
            self._ws = None
            raise RuntimeError(f"Failed to connect to DashScope realtime WS: {exc}") from exc

        _emit({"type": "status", "status": "connected", "url": url})

        self._ws_thread = threading.Thread(target=self._ws_loop, daemon=True)
        self._ws_thread.start()

        sender_thread = threading.Thread(target=self._sender_loop, daemon=True)
        sender_thread.start()

    def _ws_loop(self) -> None:
        assert self._ws is not None

        while not self._stop_event.is_set():
            try:
                message = self._ws.recv()
                if message is None:
                    break
                if isinstance(message, (bytes, bytearray)):
                    # Ignore non-JSON binary frames if any.
                    if len(message) > 0 and message[:1] not in (b"{", b"["):
                        continue
                    message = message.decode("utf-8", errors="replace")
                if isinstance(message, str) and not message.strip():
                    continue
                self._handle_server_message(message)
            except websocket.WebSocketConnectionClosedException:
                break
            except (websocket.WebSocketTimeoutException, socket.timeout):
                continue
            except Exception as exc:
                _emit({"type": "error", "message": f"WS recv error: {exc}"})
                break

        self._close_ws()

    def _sender_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                event = self._send_q.get(timeout=0.2)
            except queue.Empty:
                continue

            ws = self._ws
            if ws is None:
                continue
            try:
                ws.send(json.dumps(event, ensure_ascii=False))
            except Exception as exc:
                _emit({"type": "error", "message": f"WS send error: {exc}"})

    def _close_ws(self) -> None:
        ws = self._ws
        self._ws = None
        if ws is None:
            return
        try:
            ws.close()
        except Exception:
            pass
        _emit({"type": "status", "status": "disconnected"})

    def _send(self, event: dict) -> None:
        self._send_q.put(event)

    def _handle_server_message(self, message: str) -> None:
        try:
            data = json.loads(message)
        except Exception:
            preview = message
            if len(preview) > 200:
                preview = preview[:200] + "..."
            _emit(
                {
                    "type": "error",
                    "message": "Failed to parse server message as JSON",
                    "code": "parse_error",
                    "preview": preview,
                }
            )
            return

        event_type = data.get("type")
        if not isinstance(event_type, str):
            return

        # DashScope realtime is OpenAI-Realtime compatible (OpenAI-Beta: realtime=v1).
        # We forward only transcription-relevant events to keep traffic low.
        if event_type == "conversation.item.input_audio_transcription.delta":
            delta = data.get("delta")
            if isinstance(delta, str) and delta:
                _emit(
                    {
                        "type": "transcript.delta",
                        "item_id": data.get("item_id"),
                        "delta": delta,
                    }
                )
            return

        if event_type == "conversation.item.input_audio_transcription.completed":
            transcript = data.get("transcript")
            if isinstance(transcript, str) and transcript:
                _emit(
                    {
                        "type": "transcript.completed",
                        "item_id": data.get("item_id"),
                        "transcript": transcript,
                    }
                )
            return

        if event_type == "conversation.item.input_audio_transcription.failed":
            _emit({"type": "transcript.failed", "item_id": data.get("item_id"), "raw": data})
            return

        if event_type == "error":
            err = data.get("error")
            message = None
            code = None
            error_type = None
            if isinstance(err, dict):
                message = err.get("message") or err.get("msg") or err.get("detail")
                code = err.get("code")
                error_type = err.get("type")
            if not message:
                message = data.get("message") or "DashScope server error"

            payload = {"type": "error", "message": message, "raw": data}
            if code:
                payload["code"] = code
            if error_type:
                payload["error_type"] = error_type
            _emit(payload)
            return

    def start(self, config: dict) -> None:
        self._ensure_connected()

        language = config.get("language") or _get_env("ASR_LANGUAGE") or "zh"
        sample_rate = int(config.get("sample_rate") or DEFAULT_SAMPLE_RATE)

        enable_server_vad = config.get("enable_server_vad", True)
        self._server_vad_enabled = bool(enable_server_vad)
        server_vad_cfg = config.get("server_vad") or {"threshold": 0.2, "silence_duration_ms": 800}

        session: dict = {
            "modalities": ["text"],
            "input_audio_format": "pcm",
            "sample_rate": sample_rate,
            "input_audio_transcription": {"language": language},
            "turn_detection": None,
        }

        if enable_server_vad:
            session["turn_detection"] = {
                "type": "server_vad",
                "threshold": float(server_vad_cfg.get("threshold", 0.2)),
                "silence_duration_ms": int(server_vad_cfg.get("silence_duration_ms", 800)),
            }

        self._send(
            {
                "event_id": _new_event_id(),
                "type": "session.update",
                "session": session,
            }
        )
        _emit(
            {
                "type": "status",
                "status": "session_updated",
                "language": language,
                "sample_rate": sample_rate,
                "enable_server_vad": bool(enable_server_vad),
            }
        )

    def append_audio_base64(self, audio_base64: str) -> None:
        if not audio_base64:
            return

        # Validate base64 early (helps surface bugs in renderer audio pipeline)
        try:
            base64.b64decode(audio_base64, validate=True)
        except Exception:
            _emit({"type": "error", "message": "Invalid base64 audio chunk"})
            return

        self._ensure_connected()
        self._send(
            {
                "event_id": _new_event_id(),
                "type": "input_audio_buffer.append",
                "audio": audio_base64,
            }
        )

    def commit(self) -> None:
        if self._ws is None:
            return
        if self._server_vad_enabled:
            # Follow official example: in server_vad mode, do not commit manually.
            return
        # Works for non-VAD mode; for server_vad it's safe to call when user manually stops.
        self._send({"event_id": _new_event_id(), "type": "input_audio_buffer.commit"})

    def shutdown(self) -> None:
        self._stop_event.set()
        self._close_ws()


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")

    bridge = DashScopeRealtimeASRBridge()

    _emit({"type": "status", "status": "ready"})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            cmd = json.loads(line)
        except Exception:
            _emit({"type": "error", "message": "Invalid JSON from stdin"})
            continue

        cmd_type = cmd.get("type")
        if cmd_type == "start":
            try:
                bridge.start(cmd.get("config") or {})
            except Exception as exc:
                _emit({"type": "error", "message": str(exc)})
        elif cmd_type == "audio":
            bridge.append_audio_base64(cmd.get("audio") or "")
        elif cmd_type == "stop":
            bridge.shutdown()
            return 0
        elif cmd_type == "exit":
            bridge.shutdown()
            return 0
        else:
            _emit({"type": "error", "message": f"Unknown command type: {cmd_type}"})

    bridge.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
