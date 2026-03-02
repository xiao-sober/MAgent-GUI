from __future__ import annotations

from pathlib import Path

from app.main.settings import Settings
from app.services.desktop.mock import MockDesktopService
from app.services.llm.bailian_compatible import BailianCompatibleLLMService
from app.services.llm.mock import MockLLMService
from app.services.registry import ServiceRegistry
from app.services.tools.mock import MockToolService
from app.services.vision.mock import MockVisionService
from app.utils.model_keys import ModelKeys, ProviderConfig, load_model_keys


def _pick_provider_name(provider_from_env: str, *, model_keys: ModelKeys | None) -> str:
    env_value = provider_from_env.strip().lower()
    if model_keys is None:
        return env_value or "mock"

    if env_value and env_value != "mock":
        return env_value

    if "bailian" in model_keys.providers:
        return "bailian"

    if len(model_keys.providers) == 1:
        return next(iter(model_keys.providers.keys()))

    return env_value or "mock"


def _get_provider_config(provider_name: str, *, model_keys: ModelKeys | None) -> ProviderConfig | None:
    if model_keys is None:
        return None
    return model_keys.providers.get(provider_name.strip().lower())


def create_service_registry(settings: Settings) -> ServiceRegistry:
    backend_dir = Path(__file__).resolve().parents[2]
    model_keys_path = Path(settings.model_keys_path)
    if not model_keys_path.is_absolute():
        model_keys_path = backend_dir / model_keys_path

    model_keys: ModelKeys | None = None
    if model_keys_path.exists():
        model_keys = load_model_keys(model_keys_path)

    llm_provider = _pick_provider_name(settings.llm_provider, model_keys=model_keys)
    llm_model = settings.llm_model
    llm_provider_config = _get_provider_config(llm_provider, model_keys=model_keys)

    llm_api_key = llm_provider_config.api_key if llm_provider_config else settings.llm_api_key
    if not llm_api_key:
        llm_api_key = settings.dashscope_api_key
    llm_base_url = llm_provider_config.base_url if llm_provider_config else ""

    if llm_provider in {"bailian", "dashscope"}:
        llm = BailianCompatibleLLMService(
            api_key=llm_api_key,
            model=llm_model,
            base_url=llm_base_url or "https://dashscope.aliyuncs.com/compatible-mode/v1",
        )
    else:
        llm = MockLLMService()

    desktop_provider = settings.desktop_provider.strip().lower()
    if desktop_provider in {"computer-control-mcp", "computer_control_mcp", "mcp"}:
        from app.services.desktop.computer_control_mcp import ComputerControlMcpDesktopService

        desktop = ComputerControlMcpDesktopService()
    else:
        desktop = MockDesktopService()

    return ServiceRegistry(
        llm=llm,
        vision=MockVisionService(),
        tools=MockToolService(),
        desktop=desktop,
    )
