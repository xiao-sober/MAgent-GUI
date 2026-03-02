from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main.app import create_app


@pytest.fixture()
def app(monkeypatch):
    monkeypatch.setenv("MODEL_KEYS_PATH", "configs/model_keys.example.json")
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.setenv("VISION_PROVIDER", "mock")
    monkeypatch.setenv("DESKTOP_PROVIDER", "mock")
    return create_app()
