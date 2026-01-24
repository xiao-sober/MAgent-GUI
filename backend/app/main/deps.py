from __future__ import annotations

from fastapi import Request

from app.services.registry import ServiceRegistry
from app.state.manager import StateManager
from app.state.permissions import PermissionsStore
from app.tasks.manager import TaskManager

__all__ = [
    "get_permissions_store",
    "get_services",
    "get_state_manager",
    "get_task_manager",
]


def get_state_manager(request: Request) -> StateManager:
    return request.app.state.state_manager


def get_task_manager(request: Request) -> TaskManager:
    return request.app.state.task_manager


def get_services(request: Request) -> ServiceRegistry:
    return request.app.state.services


def get_permissions_store(request: Request) -> PermissionsStore:
    return request.app.state.permissions_store
