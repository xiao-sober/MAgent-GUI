import argparse
from pathlib import Path

from computer_control_mcp.core import take_screenshot


def main() -> int:
    parser = argparse.ArgumentParser(description="Manual screenshot smoke test.")
    parser.add_argument("--save", action="store_true", help="Save to downloads/screenshots directory")
    args = parser.parse_args()

    result = take_screenshot(mode="whole_screen", save_to_downloads=bool(args.save))
    if isinstance(result, str):
        print(result)
        return 1

    metas = [item for item in result if isinstance(item, dict) and "file_path" in item]
    if not metas:
        print("No metadata returned.")
        return 2

    file_path = metas[0]["file_path"]
    print(f"Saved screenshot: {file_path}")
    print(f"Exists: {Path(file_path).exists()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
