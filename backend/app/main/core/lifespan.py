from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI

from app.main.settings import get_settings
from app.services.factory import create_service_registry
from app.state.permissions import PermissionsStore
from app.state.manager import StateManager
from app.tasks.manager import TaskManager


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()

    app.state.services = create_service_registry(settings)
    app.state.state_manager = StateManager()
    backend_dir = Path(__file__).resolve().parents[3]
    permissions_path = Path(settings.permissions_path)
    if not permissions_path.is_absolute():
        permissions_path = backend_dir / permissions_path

    app.state.permissions_store = PermissionsStore.load_from_file(str(permissions_path))
    app.state.permissions_store.sandbox_mode = settings.sandbox_mode
    app.state.task_manager = TaskManager(
        app.state.state_manager,
        services=app.state.services,
        permissions_store=app.state.permissions_store,
    )
    yield
