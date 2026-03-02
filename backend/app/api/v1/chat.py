from __future__ import annotations

from fastapi import APIRouter, Depends

from app.main.deps import get_task_manager
from app.schemas.chat import ChatRequest, ChatResponse
from app.tasks.manager import TaskManager

router = APIRouter()


@router.post("/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest, task_manager: TaskManager = Depends(get_task_manager)) -> ChatResponse:
    task_id, assistant_text = await task_manager.run_chat(payload.message, task_id=payload.task_id)
    return ChatResponse(task_id=task_id, assistant_text=assistant_text)
