from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.chat import router as chat_router
from app.api.v1.screen import router as screen_router
from app.api.v1.settings import router as settings_router
from app.api.v1.tasks import router as tasks_router
from app.api.v1.video import router as video_router
from app.api.v1.voice import router as voice_router

router = APIRouter()

router.include_router(chat_router, tags=["chat"])
router.include_router(voice_router, tags=["voice"])
router.include_router(video_router, tags=["video"])
router.include_router(screen_router, tags=["screen"])
router.include_router(tasks_router, tags=["tasks"])
router.include_router(settings_router, tags=["settings"])

