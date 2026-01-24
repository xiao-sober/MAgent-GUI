from __future__ import annotations

from app.main.settings import Settings
from app.services.desktop.mock import MockDesktopService
from app.services.llm.mock import MockLLMService
from app.services.registry import ServiceRegistry
from app.services.tools.mock import MockToolService
from app.services.vision.mock import MockVisionService


def create_service_registry(settings: Settings) -> ServiceRegistry:
    # Scaffold: only mock providers are wired. Provider switching lives here.
    _ = settings
    return ServiceRegistry(
        llm=MockLLMService(),
        vision=MockVisionService(),
        tools=MockToolService(),
        desktop=MockDesktopService(),
    )
