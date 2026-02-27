"""
Command-line interface for Computer Control MCP.

This module provides a command-line interface for interacting with the Computer Control MCP.
"""

import argparse
import sys
import shutil
from pathlib import Path

from computer_control_mcp.core import (
    click_screen,
    list_windows,
    main as run_server,
    take_screenshot,
    type_text,
)

def parse_args():
    """Parse command-line arguments."""
    parser = argparse.ArgumentParser(description="Computer Control MCP CLI")

    subparsers = parser.add_subparsers(dest="command", help="Command to run")

    # Server command
    server_parser = subparsers.add_parser("server", help="Run the MCP server")

    # Click command
    click_parser = subparsers.add_parser("click", help="Click at specified coordinates")
    click_parser.add_argument("x", type=int, help="X coordinate")
    click_parser.add_argument("y", type=int, help="Y coordinate")

    # Type text command
    type_parser = subparsers.add_parser("type", help="Type text at current cursor position")
    type_parser.add_argument("text", help="Text to type")

    # Screenshot command
    screenshot_parser = subparsers.add_parser("screenshot", help="Take a screenshot")
    screenshot_parser.add_argument("--mode", choices=["all_windows", "single_window", "whole_screen"],
                                  default="whole_screen", help="Screenshot mode")
    screenshot_parser.add_argument("--title", help="Window title pattern (for single_window mode)")
    screenshot_parser.add_argument("--regex", action="store_true", help="Use regex for title matching")
    screenshot_parser.add_argument("--output", help="Output file path (if not provided, saves to downloads directory)")
    screenshot_parser.add_argument("--no-save", action="store_true", help="Don't save images to downloads directory")
    screenshot_parser.add_argument("--use-wgc", action="store_true", help="Use Windows Graphics Capture when possible (Windows only)")

    # List windows command
    subparsers.add_parser("list-windows", help="List all open windows")

    # GUI command
    subparsers.add_parser("gui", help="Launch the GUI test harness")

    return parser.parse_args()

def main():
    """Main entry point for the CLI."""
    args = parse_args()

    if args.command == "server":
        run_server()

    elif args.command == "click":
        print(click_screen(x=args.x, y=args.y))

    elif args.command == "type":
        print(type_text(text=args.text))

    elif args.command == "screenshot":
        if args.mode == "single_window" and not args.title:
            print("Error: --title is required for single_window mode")
            sys.exit(1)

        result = take_screenshot(
            mode=args.mode,
            title_pattern=args.title,
            use_regex=args.regex,
            save_to_downloads=not args.no_save,
            use_wgc=args.use_wgc,
        )

        if isinstance(result, str):
            print(result)
            sys.exit(1)

        metas = [item for item in result if isinstance(item, dict) and "file_path" in item]
        if not metas:
            print("Screenshot completed, but no file_path metadata returned.")
            sys.exit(1)

        # Single-window / whole-screen: allow --output as a file path
        if args.output and args.mode != "all_windows":
            src = Path(metas[0]["file_path"])
            dst = Path(args.output)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(src, dst)
            print(f"Screenshot saved to {dst}")
            return

        # all_windows: print all captured file paths (and optionally copy to output directory)
        if args.mode == "all_windows":
            out_dir = Path(args.output) if args.output else None
            if out_dir is not None:
                out_dir.mkdir(parents=True, exist_ok=True)
                for meta in metas:
                    src = Path(meta["file_path"])
                    shutil.copy(src, out_dir / src.name)
                print(f"Saved {len(metas)} screenshots to {out_dir}")
            else:
                print("All screenshots:")
                for i, meta in enumerate(metas, start=1):
                    print(f"{i}. {meta.get('window_title')}: {meta.get('file_path')}")
            return

        print(f"Screenshot saved to {metas[0].get('file_path')}")

    elif args.command == "list-windows":
        windows = list_windows()
        for i, window in enumerate(windows, start=1):
            title = window.get("title")
            w = window.get("width")
            h = window.get("height")
            print(f"{i}. {title} ({w}x{h})")

    elif args.command == "gui":
        from computer_control_mcp.gui import main as run_gui
        run_gui()

    else:
        # When no command is specified, run the server by default
        print("MCP server started!")
        run_server()

if __name__ == "__main__":
    main()
