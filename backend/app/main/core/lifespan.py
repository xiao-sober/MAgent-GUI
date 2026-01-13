from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI

from app.state.store import StateStore
from app.tasks.manager import TaskManager


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.state_store = StateStore()
    app.state.task_manager = TaskManager(app.state.state_store)
    yield

