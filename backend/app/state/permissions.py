from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, List

from app.agents.policies.permissions import Permission
from app.schemas.settings import PermissionsSettingsRequest, PermissionsSettingsResponse


@dataclass
class PermissionsStore:
    sandbox_mode: bool
    allowed_permissions: List[Permission]
    require_confirm_permissions: List[Permission]

    @classmethod
    def load_from_file(cls, path: str) -> "PermissionsStore":
        file_path = Path(path)
        if not file_path.exists():
            # Safe defaults for a scaffold: allow read-only operations.
            return cls(
                sandbox_mode=True,
                allowed_permissions=[Permission.READ_SCREEN],
                require_confirm_permissions=[Permission.CONTROL_SCREEN, Permission.FILE_ACCESS, Permission.NETWORK_ACCESS],
            )

        raw = json.loads(file_path.read_text(encoding="utf-8"))
        return cls(
            sandbox_mode=bool(raw.get("sandbox_mode", True)),
            allowed_permissions=[Permission(p) for p in raw.get("allowed_permissions", [Permission.READ_SCREEN])],
            require_confirm_permissions=[
                Permission(p) for p in raw.get("require_confirm_permissions", [Permission.CONTROL_SCREEN])
            ],
        )

    def snapshot(self) -> PermissionsSettingsResponse:
        return PermissionsSettingsResponse(
            sandbox_mode=self.sandbox_mode,
            allowed_permissions=list(self.allowed_permissions),
            require_confirm_permissions=list(self.require_confirm_permissions),
        )

    def update(self, payload: PermissionsSettingsRequest) -> None:
        self.sandbox_mode = payload.sandbox_mode
        self.allowed_permissions = list(payload.allowed_permissions)
        self.require_confirm_permissions = list(payload.require_confirm_permissions)

