from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class ModelKeys:
    providers: dict[str, "ProviderConfig"]


@dataclass(frozen=True)
class ProviderConfig:
    name: str
    api_type: str
    base_url: str
    api_key: str


def _parse_providers(data: dict[str, Any]) -> dict[str, ProviderConfig]:
    raw_providers = data.get("providers") or {}
    if not isinstance(raw_providers, dict):
        raise ValueError("Invalid model_keys.json: 'providers' must be an object")

    providers: dict[str, ProviderConfig] = {}
    for provider_key, raw in raw_providers.items():
        if not isinstance(provider_key, str) or not provider_key.strip():
            raise ValueError("Invalid model_keys.json: provider key must be a non-empty string")
        if not isinstance(raw, dict):
            raise ValueError(f"Invalid model_keys.json: providers['{provider_key}'] must be an object")

        normalized_key = provider_key.strip().lower()
        name = str(raw.get("name") or provider_key).strip() or provider_key
        api_type = str(raw.get("api_type") or "").strip() or "openai"
        base_url = str(raw.get("base_url") or "").strip()
        api_key = str(raw.get("api_key") or "").strip()

        providers[normalized_key] = ProviderConfig(
            name=name,
            api_type=api_type,
            base_url=base_url,
            api_key=api_key,
        )
    return providers


def load_model_keys(path: str | Path) -> ModelKeys:
    p = Path(path)
    raw_text = p.read_text(encoding="utf-8")
    data = json.loads(raw_text)
    if not isinstance(data, dict):
        raise ValueError("Invalid model_keys.json: root must be an object")

    return ModelKeys(providers=_parse_providers(data))

__all__ = ["ModelKeys", "ProviderConfig", "load_model_keys"]
