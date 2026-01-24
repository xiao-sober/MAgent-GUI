from __future__ import annotations

from enum import Enum


class Permission(str, Enum):
    READ_SCREEN = "READ_SCREEN"
    CONTROL_SCREEN = "CONTROL_SCREEN"
    FILE_ACCESS = "FILE_ACCESS"
    NETWORK_ACCESS = "NETWORK_ACCESS"


class RiskLevel(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"

