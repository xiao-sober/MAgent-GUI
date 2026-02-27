import os

from computer_control_mcp.core import _should_use_wgc_by_default


def test_wgc_env_var(monkeypatch):
    """WGC window-title pattern matching via COMPUTER_CONTROL_MCP_WGC_PATTERNS."""
    monkeypatch.delenv("COMPUTER_CONTROL_MCP_WGC_PATTERNS", raising=False)
    assert _should_use_wgc_by_default("OBS Studio") is False

    monkeypatch.setenv("COMPUTER_CONTROL_MCP_WGC_PATTERNS", "obs, discord, game")

    test_cases = [
        ("OBS Studio", True),
        ("Discord", True),
        ("My Game", True),
        ("Notepad", False),
        ("Google Chrome", False),
        ("obs studio", True),  # case-insensitive
        ("DISCORD APP", True),  # case-insensitive
    ]

    for window_title, expected in test_cases:
        assert _should_use_wgc_by_default(window_title) == expected

