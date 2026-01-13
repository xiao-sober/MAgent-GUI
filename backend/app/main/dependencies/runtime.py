from __future__ import annotations

from fastapi import Request

from app.state.store import StateStore
from app.tasks.manager import TaskManager


def get_state_store(request: Request) -> StateStore:
    return request.app.state.state_store


def get_task_manager(request: Request) -> TaskManager:
    return request.app.state.task_manager

