from __future__ import annotations

from fastapi import APIRouter, Request

from app.schemas.task import TaskCreateRequest, TaskCreateResponse, TaskStatusResponse

router = APIRouter()


@router.post("/tasks", response_model=TaskCreateResponse)
async def create_task(request: Request, payload: TaskCreateRequest) -> TaskCreateResponse:
    task_manager = request.app.state.task_manager
    task_id = await task_manager.create_task(payload)
    return TaskCreateResponse(task_id=task_id)


@router.get("/tasks/{task_id}", response_model=TaskStatusResponse)
def get_task(request: Request, task_id: str) -> TaskStatusResponse:
    task_manager = request.app.state.task_manager
    return task_manager.get_task(task_id)

