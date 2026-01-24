from __future__ import annotations

from pathlib import Path
from string import Template
from typing import Mapping


PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"


def load_prompt(name: str) -> str:
    path = PROMPTS_DIR / f"{name}.md"
    return path.read_text(encoding="utf-8")


def render_prompt(template: str, variables: Mapping[str, str]) -> str:
    return Template(template).safe_substitute(dict(variables))

