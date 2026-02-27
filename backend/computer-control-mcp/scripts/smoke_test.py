"""
computer-control-mcp 手动冒烟测试脚本（smoke test）。

用途：
- 在开发机上快速验证 `computer_control_mcp.core` 的关键能力是否可用：
  - 列出窗口、激活窗口
  - 截图（全屏/单窗口/全部窗口）
  - OCR（截图后识别文本与坐标）
  - 鼠标点击/键盘输入（高风险，默认禁用，需显式确认）

说明：
- 这是“手动”脚本，不适合作为 CI 自动化测试：它会影响桌面焦点/鼠标/键盘。
- `click` / `type` 子命令会真实操作你的电脑，必须加 `--dangerous` 才会执行。
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path


def _ensure_src_on_path() -> None:
    """允许在源码目录下直接运行，无需先 `pip install -e .`。

    做法：把 `../src` 插到 `sys.path` 的最前面，这样 `import computer_control_mcp`
    会优先使用本地源码。
    """
    scripts_dir = Path(__file__).resolve().parent
    src_dir = scripts_dir.parent / "src"
    if src_dir.exists():
        sys.path.insert(0, str(src_dir))


def _extract_metas(result) -> list[dict]:
    """从 core 函数返回值中提取 metadata 字典列表。

    约定：`take_screenshot` / `take_screenshot_with_ocr` 返回值通常是一个列表，
    里面混有 Image 对象和 dict（metadata）。这里过滤出 dict 供打印/清理使用。
    """
    if isinstance(result, str):
        raise RuntimeError(result)
    if isinstance(result, dict):
        return [result]
    if isinstance(result, list):
        return [item for item in result if isinstance(item, dict)]
    return []


def _cleanup_files(metas: list[dict]) -> None:
    """根据 metadata 里的 `file_path` 删除生成的文件（可选）。"""
    for meta in metas:
        file_path = meta.get("file_path")
        if not file_path:
            continue
        try:
            Path(file_path).unlink(missing_ok=True)
        except Exception:
            pass


def main() -> int:
    # 先把本地 src 加入路径，避免“脚本可运行但包未安装”的常见问题。
    _ensure_src_on_path()

    # 延迟导入：避免仅查看脚本/补全时就触发核心依赖加载。
    from computer_control_mcp.core import (
        activate_window,
        click_screen,
        drag_mouse,
        get_screen_size,
        key_down,
        key_up,
        list_windows,
        mouse_down,
        mouse_up,
        move_mouse,
        press_key,
        press_keys,
        take_screenshot,
        take_screenshot_with_ocr,
        wait_milliseconds,
        type_text,
    )

    # 采用子命令（subcommands）风格：basic / list-windows / screenshot / ocr / activate / click / type
    parser = argparse.ArgumentParser(description="computer-control-mcp smoke test (manual).")
    sub = parser.add_subparsers(dest="command", required=True)

    # screen-size：输出屏幕尺寸
    sub.add_parser("screen-size", help="Print screen size")

    # wait：等待（对调试自动化流程很有用）
    p_wait = sub.add_parser("wait", help="Wait for N milliseconds")
    p_wait.add_argument("ms", type=int, help="Milliseconds to wait")

    # basic：一次性跑通“屏幕尺寸 + 列窗口 + 截图（可选 OCR）”
    p_basic = sub.add_parser("basic", help="screen_size + list_windows + screenshot")
    p_basic.add_argument("--save", action="store_true", help="Save screenshots to downloads/screenshots directory")
    p_basic.add_argument("--mode", default="whole_screen", choices=["auto", "whole_screen", "single_window"])
    p_basic.add_argument("--title", help="Window title pattern (for single_window/auto)")
    p_basic.add_argument("--regex", action="store_true", help="Use regex for title matching")
    p_basic.add_argument("--use-wgc", action="store_true", help="Use Windows Graphics Capture when possible")
    p_basic.add_argument("--ocr", action="store_true", help="Also run OCR on the captured image (slow)")
    p_basic.add_argument("--cleanup", action="store_true", help="Delete generated files after run")

    # list-windows：输出所有窗口信息（用于调试 title_pattern）
    p_list = sub.add_parser("list-windows", help="List open windows")

    # screenshot：只截图（支持 all_windows；注意该模式可能会反复切焦点）
    p_shot = sub.add_parser("screenshot", help="Take a screenshot")
    p_shot.add_argument("--save", action="store_true", help="Save screenshots to downloads/screenshots directory")
    p_shot.add_argument("--mode", default="whole_screen", choices=["auto", "whole_screen", "single_window", "all_windows"])
    p_shot.add_argument("--title", help="Window title pattern (for single_window/auto)")
    p_shot.add_argument("--regex", action="store_true", help="Use regex for title matching")
    p_shot.add_argument("--use-wgc", action="store_true", help="Use Windows Graphics Capture when possible")
    p_shot.add_argument("--cleanup", action="store_true", help="Delete generated files after run")

    # ocr：截图 + OCR（耗时较长，机器性能较弱时更明显）
    p_ocr = sub.add_parser("ocr", help="Take screenshot and run OCR (slow)")
    p_ocr.add_argument("--save", action="store_true", help="Save screenshots to downloads/screenshots directory")
    p_ocr.add_argument("--mode", default="whole_screen", choices=["auto", "whole_screen", "single_window"])
    p_ocr.add_argument("--title", help="Window title pattern (for single_window/auto)")
    p_ocr.add_argument("--regex", action="store_true", help="Use regex for title matching")
    p_ocr.add_argument("--cleanup", action="store_true", help="Delete generated files after run")

    # activate：把匹配窗口置前
    p_activate = sub.add_parser("activate", help="Activate a window by title pattern")
    p_activate.add_argument("title", help="Window title pattern")
    p_activate.add_argument("--regex", action="store_true", help="Use regex for title matching")

    # ======== 鼠标/键盘高风险操作（会真实影响你的电脑）========
    # 统一要求加 --dangerous，避免误触造成不可逆操作

    p_move = sub.add_parser("move-mouse", help="DANGEROUS: move mouse to screen coordinates")
    p_move.add_argument("x", type=int)
    p_move.add_argument("y", type=int)
    p_move.add_argument("--dangerous", action="store_true", help="Required to enable mouse movement")

    p_mdown = sub.add_parser("mouse-down", help="DANGEROUS: hold a mouse button down")
    p_mdown.add_argument("--button", default="left", choices=["left", "right", "middle"])
    p_mdown.add_argument("--dangerous", action="store_true", help="Required to enable mouse control")

    p_mup = sub.add_parser("mouse-up", help="DANGEROUS: release a mouse button")
    p_mup.add_argument("--button", default="left", choices=["left", "right", "middle"])
    p_mup.add_argument("--dangerous", action="store_true", help="Required to enable mouse control")

    p_drag = sub.add_parser("drag-mouse", help="DANGEROUS: drag mouse from A to B")
    p_drag.add_argument("from_x", type=int)
    p_drag.add_argument("from_y", type=int)
    p_drag.add_argument("to_x", type=int)
    p_drag.add_argument("to_y", type=int)
    p_drag.add_argument("--duration", type=float, default=0.5, help="Drag duration in seconds")
    p_drag.add_argument("--dangerous", action="store_true", help="Required to enable dragging")

    p_click = sub.add_parser("click", help="DANGEROUS: click at screen coordinates")
    p_click.add_argument("x", type=int)
    p_click.add_argument("y", type=int)
    p_click.add_argument("--dangerous", action="store_true", help="Required to enable clicking")

    p_type = sub.add_parser("type", help="DANGEROUS: type text at current cursor position")
    p_type.add_argument("text")
    p_type.add_argument("--dangerous", action="store_true", help="Required to enable typing")

    p_press_key = sub.add_parser("press-key", help="DANGEROUS: press a single key")
    p_press_key.add_argument("key", help="Key name (e.g. enter, tab, esc, a, f5)")
    p_press_key.add_argument("--dangerous", action="store_true", help="Required to enable keyboard control")

    p_key_down = sub.add_parser("key-down", help="DANGEROUS: keyDown (hold) a key")
    p_key_down.add_argument("key", help="Key name")
    p_key_down.add_argument("--dangerous", action="store_true", help="Required to enable keyboard control")

    p_key_up = sub.add_parser("key-up", help="DANGEROUS: keyUp (release) a key")
    p_key_up.add_argument("key", help="Key name")
    p_key_up.add_argument("--dangerous", action="store_true", help="Required to enable keyboard control")

    p_press_keys = sub.add_parser("press-keys", help="DANGEROUS: press keys sequence/combos (JSON)")
    p_press_keys.add_argument(
        "keys_json",
        help='JSON string: e.g. "\"enter\"" or ["a","b"] or [["ctrl","c"],["alt","tab"]]',
    )
    p_press_keys.add_argument("--dangerous", action="store_true", help="Required to enable keyboard control")

    args = parser.parse_args()

    if args.command == "screen-size":
        print(get_screen_size())
        return 0

    if args.command == "wait":
        print(wait_milliseconds(args.ms))
        return 0

    if args.command == "basic":
        print(get_screen_size())
        print(wait_milliseconds(200))
        windows = list_windows()
        print(f"Windows: {len(windows)}")
        for w in windows[:10]:
            print(f"- {w.get('title')}")

        shot = take_screenshot(
            mode=args.mode,
            title_pattern=args.title,
            use_regex=args.regex,
            save_to_downloads=bool(args.save),
            use_wgc=bool(args.use_wgc),
        )
        metas = _extract_metas(shot)
        for meta in metas:
            print(meta)

        if args.ocr:
            ocr = take_screenshot_with_ocr(
                mode=args.mode,
                title_pattern=args.title,
                use_regex=args.regex,
                save_to_downloads=bool(args.save),
            )
            ocr_metas = _extract_metas(ocr)
            if ocr_metas:
                results = ocr_metas[0].get("results") or []
                print(f"OCR results: {len(results)}")
                for item in results[:10]:
                    text = item.get("text")
                    conf = item.get("confidence")
                    print(f"- {text!r} ({conf})")

        if args.cleanup:
            _cleanup_files(metas)
        return 0

    if args.command == "list-windows":
        windows = list_windows()
        for i, w in enumerate(windows, start=1):
            title = w.get("title")
            left = w.get("left")
            top = w.get("top")
            width = w.get("width")
            height = w.get("height")
            print(f"{i}. {title} @({left},{top}) {width}x{height}")
        return 0

    if args.command == "screenshot":
        shot = take_screenshot(
            mode=args.mode,
            title_pattern=args.title,
            use_regex=args.regex,
            save_to_downloads=bool(args.save),
            use_wgc=bool(args.use_wgc),
        )
        metas = _extract_metas(shot)
        for meta in metas:
            print(meta)
        if args.cleanup:
            _cleanup_files(metas)
        return 0

    if args.command == "ocr":
        ocr = take_screenshot_with_ocr(
            mode=args.mode,
            title_pattern=args.title,
            use_regex=args.regex,
            save_to_downloads=bool(args.save),
        )
        metas = _extract_metas(ocr)
        for meta in metas:
            print({k: v for k, v in meta.items() if k != "results"})
            results = meta.get("results") or []
            print(f"OCR results: {len(results)}")
            for item in results[:10]:
                text = item.get("text")
                conf = item.get("confidence")
                print(f"- {text!r} ({conf})")
        if args.cleanup:
            _cleanup_files(metas)
        return 0

    if args.command == "activate":
        print(activate_window(args.title, use_regex=bool(args.regex)))
        return 0

    if args.command == "move-mouse":
        if not args.dangerous:
            print("Refusing to move mouse without --dangerous")
            return 2
        print(move_mouse(args.x, args.y))
        return 0

    if args.command == "mouse-down":
        if not args.dangerous:
            print("Refusing to mouseDown without --dangerous")
            return 2
        print(mouse_down(button=args.button))
        return 0

    if args.command == "mouse-up":
        if not args.dangerous:
            print("Refusing to mouseUp without --dangerous")
            return 2
        print(mouse_up(button=args.button))
        return 0

    if args.command == "drag-mouse":
        if not args.dangerous:
            print("Refusing to drag without --dangerous")
            return 2
        print(
            asyncio.run(
                drag_mouse(
                    from_x=args.from_x,
                    from_y=args.from_y,
                    to_x=args.to_x,
                    to_y=args.to_y,
                    duration=float(args.duration),
                )
            )
        )
        return 0

    if args.command == "click":
        if not args.dangerous:
            print("Refusing to click without --dangerous")
            return 2
        print(click_screen(args.x, args.y))
        return 0

    if args.command == "type":
        if not args.dangerous:
            print("Refusing to type without --dangerous")
            return 2
        print(type_text(args.text))
        return 0

    if args.command == "press-key":
        if not args.dangerous:
            print("Refusing to press key without --dangerous")
            return 2
        print(press_key(args.key))
        return 0

    if args.command == "key-down":
        if not args.dangerous:
            print("Refusing to keyDown without --dangerous")
            return 2
        print(key_down(args.key))
        return 0

    if args.command == "key-up":
        if not args.dangerous:
            print("Refusing to keyUp without --dangerous")
            return 2
        print(key_up(args.key))
        return 0

    if args.command == "press-keys":
        if not args.dangerous:
            print("Refusing to press keys without --dangerous")
            return 2
        try:
            keys_payload = json.loads(args.keys_json)
        except json.JSONDecodeError as e:
            print(f"Invalid JSON for keys: {e}")
            return 2
        print(press_keys(keys_payload))
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
