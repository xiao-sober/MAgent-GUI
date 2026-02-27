"""
Computer Control MCP - Python package for computer control via MCP.

This package provides computer control capabilities using PyAutoGUI through a
Model Context Protocol (MCP) server.
"""

from computer_control_mcp.core import mcp, main

try:
    from importlib.metadata import PackageNotFoundError, version

    __version__ = version("computer-control-mcp")
except Exception:
    # Fallback for source checkouts where package metadata isn't available.
    __version__ = "0.3.10"
__all__ = ["mcp", "main"]
