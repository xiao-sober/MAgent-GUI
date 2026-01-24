from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from app.main.deps import get_state_manager, get_task_manager
from app.schemas.task import TaskCreateRequest, TaskCreateResponse, TaskStatusResponse
from app.state.manager import StateManager
from app.tasks.manager import TaskManager

router = APIRouter()


@router.post("/tasks", response_model=TaskCreateResponse)
async def create_task(payload: TaskCreateRequest, task_manager: TaskManager = Depends(get_task_manager)) -> TaskCreateResponse:
    task_id = await task_manager.create_task(payload)
    return TaskCreateResponse(task_id=task_id)


@router.get("/tasks/{task_id}", response_model=TaskStatusResponse)
def get_task(task_id: str, task_manager: TaskManager = Depends(get_task_manager)) -> TaskStatusResponse:
    return task_manager.get_task(task_id)


@router.get("/tasks/{task_id}/events")
async def stream_events(
    task_id: str,
    after: int = 0,
    state_manager: StateManager = Depends(get_state_manager),
) -> StreamingResponse:
    async def _iter():
        # Minimal SSE stream; the state manager assigns incrementing event ids.
        async for event in state_manager.iter_sse(task_id=task_id, after=after):
            yield event

    return StreamingResponse(_iter(), media_type="text/event-stream")
