from __future__ import annotations

from fastapi import APIRouter, Depends

from app.main.deps import get_task_manager
from app.schemas.chat import ChatRequest, ChatResponse
from app.schemas.task import TaskCreateRequest
from app.tasks.manager import TaskManager

router = APIRouter()


@router.post("/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest, task_manager: TaskManager = Depends(get_task_manager)) -> ChatResponse:
    # Scaffold behavior:
    # - Create a task for the incoming message as the "goal"
    # - Return a lightweight assistant_text for UI integration
    task_id = await task_manager.create_task(TaskCreateRequest(goal=payload.message, task_id=payload.task_id))
    return ChatResponse(task_id=task_id, assistant_text=f"已创建任务：{task_id}")
