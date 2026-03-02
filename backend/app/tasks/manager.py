from __future__ import annotations

import asyncio
from typing import Any, Coroutine

from app.agents.gui.text_chat import TextChatAgent
from app.agents.gui.desktop_control import DesktopControlAgent
from app.schemas.task import TaskCreateRequest, TaskStatusResponse
from app.services.registry import ServiceRegistry
from app.state.manager import StateManager
from app.state.permissions import PermissionsStore
from app.utils.ids import new_id


class TaskManager:
    def __init__(self, state_manager: StateManager, *, services: ServiceRegistry, permissions_store: PermissionsStore) -> None:
        self._state_manager = state_manager
        self._services = services
        self._permissions_store = permissions_store
        self._background_tasks: set[asyncio.Task[None]] = set()

    def _start_background(self, coro: Coroutine[Any, Any, None]) -> None:
        task = asyncio.create_task(coro)
        self._background_tasks.add(task)

        def _cleanup(done: asyncio.Task[None]) -> None:
            self._background_tasks.discard(done)

        task.add_done_callback(_cleanup)

    async def create_task(self, payload: TaskCreateRequest) -> str:
        task_id = payload.task_id or new_id()
        self._state_manager.create_task(task_id, payload.goal)
        self._state_manager.update_task(task_id, status="RUNNING")

        def _on_event(event: dict) -> None:
            self._state_manager.append_event({"task_id": task_id, **event})

        async def _run() -> None:
            try:
                agent = DesktopControlAgent(
                    services=self._services,
                    permissions_store=self._permissions_store,
                    on_event=_on_event,
                )
                result = await agent.run(
                    instruction=payload.goal,
                    dangerous=bool(payload.dangerous),
                    max_steps=int(payload.max_steps),
                    vl_high_resolution_images=bool(payload.vl_high_resolution_images),
                    llm_model=(payload.llm_model.strip() if isinstance(payload.llm_model, str) else None) or None,
                    enable_thinking=payload.enable_thinking,
                    thinking_budget=payload.thinking_budget,
                )

                status = "DONE"
                if bool(result.get("need_user_confirm", False)):
                    status = "WAIT_CONFIRM"
                elif bool(result.get("failed", False)):
                    status = "FAILED"

                self._state_manager.update_task(
                    task_id,
                    status=status,
                    last_error=str(result.get("final_message") or "") if status == "FAILED" else None,
                    metadata={"agent": "desktop-control", **result},
                )
            except Exception as exc:  # pragma: no cover (framework-level safety)
                self._state_manager.update_task(task_id, status="FAILED", last_error=str(exc))

        self._start_background(_run())
        return task_id

    async def create_chat_task(self, message: str, *, task_id: str | None = None) -> str:
        resolved_task_id = task_id or new_id()
        self._state_manager.create_task(resolved_task_id, message)
        self._state_manager.update_task(resolved_task_id, status="RUNNING")

        def _on_event(event: dict) -> None:
            self._state_manager.append_event({"task_id": resolved_task_id, **event})

        agent = TextChatAgent(services=self._services, on_event=_on_event)

        async def _run() -> None:
            try:
                out = await agent.run(message)
                self._state_manager.update_task(
                    resolved_task_id,
                    status="DONE",
                    metadata={"assistant_text": out.assistant_text},
                )
            except Exception as exc:  # pragma: no cover (framework-level safety)
                self._state_manager.update_task(resolved_task_id, status="FAILED", last_error=str(exc))

        self._start_background(_run())
        return resolved_task_id

    async def run_chat(self, message: str, *, task_id: str | None = None) -> tuple[str, str]:
        """Run a text chat interaction inline (request/response).

        This is used for the simplest front-end integration: submit a message and
        get the assistant text back immediately, while still recording task state
        and streaming events via SSE.
        """
        resolved_task_id = task_id or new_id()
        self._state_manager.create_task(resolved_task_id, message)
        self._state_manager.update_task(resolved_task_id, status="RUNNING")

        def _on_event(event: dict) -> None:
            self._state_manager.append_event({"task_id": resolved_task_id, **event})

        agent = TextChatAgent(services=self._services, on_event=_on_event)

        try:
            out = await agent.run(message)
        except Exception as exc:  # pragma: no cover (framework-level safety)
            self._state_manager.update_task(resolved_task_id, status="FAILED", last_error=str(exc))
            raise

        self._state_manager.update_task(
            resolved_task_id,
            status="DONE",
            metadata={"assistant_text": out.assistant_text},
        )
        return resolved_task_id, out.assistant_text

    def get_task(self, task_id: str) -> TaskStatusResponse:
        record = self._state_manager.get_task(task_id)
        return TaskStatusResponse(
            task_id=record.task_id,
            goal=record.goal,
            status=record.status,
            created_at=record.created_at,
            updated_at=record.updated_at,
            last_error=record.last_error,
            metadata=record.metadata,
        )
