from __future__ import annotations

from fastapi import APIRouter, Depends

from app.main.deps import get_task_manager
from app.schemas.media import VoiceRequest, VoiceResponse
from app.schemas.task import TaskCreateRequest
from app.tasks.manager import TaskManager

router = APIRouter()


@router.post("/voice", response_model=VoiceResponse)
async def voice(payload: VoiceRequest, task_manager: TaskManager = Depends(get_task_manager)) -> VoiceResponse:
    # Scaffold: treat incoming audio as already-transcribed text.
    text = payload.text or "[voice] received"
    task_id = await task_manager.create_task(TaskCreateRequest(goal=text, task_id=payload.task_id))
    return VoiceResponse(task_id=task_id, text=text)
