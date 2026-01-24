from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    task_id: Optional[str] = None


class ChatResponse(BaseModel):
    task_id: str
    assistant_text: str

