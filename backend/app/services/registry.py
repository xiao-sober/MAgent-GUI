from __future__ import annotations

from dataclasses import dataclass

from app.services.desktop.base import DesktopService
from app.services.llm.base import LLMService
from app.services.tools.base import ToolService
from app.services.vision.base import VisionService


@dataclass(frozen=True)
class ServiceRegistry:
    llm: LLMService
    vision: VisionService
    tools: ToolService
    desktop: DesktopService

