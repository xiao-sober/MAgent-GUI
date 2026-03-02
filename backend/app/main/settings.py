from __future__ import annotations

from functools import lru_cache
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local", ".env.development", ".env.production"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = Field(default="MAgent Backend", alias="APP_NAME")
    env: str = Field(default="development", alias="ENV")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")

    api_prefix: str = Field(default="/api", alias="API_PREFIX")
    allow_origins: List[str] = Field(default_factory=lambda: ["*"], alias="ALLOW_ORIGINS")

    sandbox_mode: bool = Field(default=True, alias="SANDBOX_MODE")
    permissions_path: str = Field(default="configs/permissions.json", alias="PERMISSIONS_PATH")
    model_keys_path: str = Field(default="configs/model_keys.json", alias="MODEL_KEYS_PATH")

    llm_provider: str = Field(default="mock", alias="LLM_PROVIDER")
    llm_api_key: str = Field(default="", alias="LLM_API_KEY")
    dashscope_api_key: str = Field(default="", alias="DASHSCOPE_API_KEY")
    llm_model: str = Field(default="qwen3-omni-flash-realtime", alias="LLM_MODEL")
    llm_enable_thinking: bool = Field(default=False, alias="LLM_ENABLE_THINKING")
    llm_thinking_budget: int = Field(default=0, alias="LLM_THINKING_BUDGET")
    vision_provider: str = Field(default="mock", alias="VISION_PROVIDER")
    vision_api_key: str = Field(default="", alias="VISION_API_KEY")
    vision_model: str = Field(default="qwen3-omni-flash-realtime", alias="VISION_MODEL")

    desktop_provider: str = Field(default="mock", alias="DESKTOP_PROVIDER")

    gui_model: str = Field(default="", alias="GUI_MODEL")
    gui_vl_high_resolution_images: bool = Field(default=True, alias="GUI_VL_HIGH_RESOLUTION_IMAGES")
    gui_min_pixels: int = Field(default=4 * 28 * 28, alias="GUI_MIN_PIXELS")
    gui_max_pixels: int = Field(default=1280 * 28 * 28, alias="GUI_MAX_PIXELS")
    gui_factor: int = Field(default=28, alias="GUI_FACTOR")
    gui_max_steps: int = Field(default=8, alias="GUI_MAX_STEPS")
    gui_post_action_sleep_ms: int = Field(default=800, alias="GUI_POST_ACTION_SLEEP_MS")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


__all__ = ["Settings", "get_settings"]
