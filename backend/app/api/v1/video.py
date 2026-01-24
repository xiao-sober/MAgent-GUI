from __future__ import annotations

from fastapi import APIRouter, Depends

from app.main.deps import get_task_manager
from app.schemas.media import VideoRequest, VideoResponse
from app.schemas.task import TaskCreateRequest
from app.tasks.manager import TaskManager

router = APIRouter()


@router.post("/video", response_model=VideoResponse)
async def video(payload: VideoRequest, task_manager: TaskManager = Depends(get_task_manager)) -> VideoResponse:
    # Scaffold: treat video input as plain text until a real extractor is wired.
    extracted_text = payload.text or "[video] received"
    task_id = await task_manager.create_task(TaskCreateRequest(goal=extracted_text, task_id=payload.task_id))
    return VideoResponse(task_id=task_id, text=extracted_text)
