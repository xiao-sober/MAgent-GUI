from __future__ import annotations

from app.services.vision.base import VisionService


class MockVisionService(VisionService):
    async def describe_image(self, image_bytes: bytes) -> str:
        return "[mock-vision] image received"

