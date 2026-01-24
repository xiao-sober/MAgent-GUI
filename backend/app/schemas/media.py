from __future__ import annotations

from typing import Optional

from pydantic import BaseModel


class VoiceRequest(BaseModel):
    # Scaffold: allow frontend to send either already-transcribed text or raw audio.
    text: Optional[str] = None
    base64_audio: Optional[str] = None
    task_id: Optional[str] = None


class VoiceResponse(BaseModel):
    task_id: str
    text: str


class VideoRequest(BaseModel):
    # Scaffold: allow sending extracted text or raw bytes.
    text: Optional[str] = None
    base64_video: Optional[str] = None
    task_id: Optional[str] = None


class VideoResponse(BaseModel):
    task_id: str
    text: str

