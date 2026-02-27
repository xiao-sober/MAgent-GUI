#!/usr/bin/env python3
"""
Computer Control MCP - 核心实现

这是一个精简的 ModelContextProtocol（MCP）服务器，提供“控制电脑”的能力，
底层主要基于 PyAutoGUI 实现鼠标/键盘控制。
"""

import json
import shutil
import sys
import os
from typing import Dict, Any, List, Optional, Tuple
from io import BytesIO
import re
import asyncio
import uuid
import datetime
from pathlib import Path
import tempfile
from typing import Union
import threading

# --- 依赖导入（运行前请先安装） ---
import pyautogui
from mcp.server.fastmcp import FastMCP, Image
import mss
from PIL import Image as PILImage

try:
    import pywinctl as gw
except (NotImplementedError, ImportError):
    import pygetwindow as gw
from fuzzywuzzy import fuzz, process

import cv2
from rapidocr import RapidOCR

from pydantic import BaseModel

BaseModel.model_config = {"arbitrary_types_allowed": True}

_ocr_engine = None
_ocr_engine_lock = threading.Lock()


def _get_ocr_engine() -> RapidOCR:
    """按需（懒）初始化 OCR 引擎。

    RapidOCR 初始化会加载/校验模型文件，并可能产生较多日志输出。
    为避免在仅使用“窗口激活/截图/键鼠”等功能时也触发 OCR 初始化，这里改为按需加载。
    """
    global _ocr_engine
    if _ocr_engine is None:
        with _ocr_engine_lock:
            if _ocr_engine is None:
                _ocr_engine = RapidOCR()
    return _ocr_engine


DEBUG = True  # 生产环境请设为 False
RELOAD_ENABLED = True  # 设为 False 可禁用自动重载

# 在模块级创建 FastMCP 服务器实例
mcp = FastMCP("ComputerControlMCP")


# 尝试导入 Windows Graphics Capture API（WGC）
try:
    from windows_capture import WindowsCapture, Frame, InternalCaptureControl
    WGC_AVAILABLE = True
except ImportError:
    WGC_AVAILABLE = False


# 根据环境变量自动判断运行模式
IS_DEVELOPMENT = os.getenv("ENV") == "development"


def log(message: str) -> None:
    """日志输出：开发环境写 stderr，生产环境写 stdout（或文件）。

    在 Windows 终端输出特殊字符时可能出现编码异常，这里会做容错处理，避免程序崩溃。
    """
    try:
        if IS_DEVELOPMENT:
            # 开发环境：写到 stderr
            print(f"[DEV] {message}", file=sys.stderr)
        else:
            # 生产环境：写到 stdout（或文件）
            print(f"[PROD] {message}", file=sys.stdout)
            # 也可以改为写文件：open("app.log", "a").write(message + "\n")
    except UnicodeEncodeError:
        # 遇到编码错误时：用替换策略保证打印不会崩
        safe_message = message.encode('utf-8', errors='replace').decode('utf-8')
        if IS_DEVELOPMENT:
            print(f"[DEV] {safe_message}", file=sys.stderr)
        else:
            print(f"[PROD] {safe_message}", file=sys.stdout)
    except Exception:
        # 其他打印异常的兜底
        try:
            safe_message = repr(message)  # 用 repr 进行转义，避免特殊字符导致异常
            if IS_DEVELOPMENT:
                print(f"[DEV] {safe_message}", file=sys.stderr)
            else:
                print(f"[PROD] {safe_message}", file=sys.stdout)
        except Exception:
            # 最后兜底：如果连 repr 都失败，也不要让程序崩
            pass


def get_downloads_dir() -> Path:
    """获取“保存截图”的目录。

    优先读取环境变量 `COMPUTER_CONTROL_MCP_SCREENSHOT_DIR`，
    否则回退到操作系统的 Downloads/下载 目录。
    """
    # 优先使用环境变量指定的目录
    custom_dir = os.getenv("COMPUTER_CONTROL_MCP_SCREENSHOT_DIR")
    if custom_dir:
        custom_path = Path(custom_dir)
        if custom_path.exists() and custom_path.is_dir():
            return custom_path
        else:
            log(f"Warning: COMPUTER_CONTROL_MCP_SCREENSHOT_DIR path '{custom_dir}' does not exist or is not a directory. Falling back to default.")

    # 默认：操作系统的下载目录
    if os.name == "nt":  # Windows 系统
        import winreg

        sub_key = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders"
        downloads_guid = "{374DE290-123F-4565-9164-39C4925E467B}"
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, sub_key) as key:
            downloads_dir = winreg.QueryValueEx(key, downloads_guid)[0]
        return Path(downloads_dir)
    else:  # macOS、Linux 等
        return Path.home() / "Downloads"


def _find_project_root() -> Optional[Path]:
    """尽力定位“项目根目录”（在源码目录运行时）。

    当通过 wheel 安装时，包位于 site-packages，不能假设该目录可写。
    在可编辑安装/本地开发场景下，则可以把生成的产物安全地写到仓库目录下。
    """
    try:
        current = Path(__file__).resolve()
    except Exception:
        return None

    for parent in current.parents:
        if (parent / "pyproject.toml").exists() and (parent / "src").exists():
            return parent
    return None


def _get_local_artifacts_dir() -> Path:
    """当 `save_to_downloads=False` 时，用于存放生成产物的目录。

    优先级：
    1) 环境变量 `COMPUTER_CONTROL_MCP_ARTIFACT_DIR`（建议用绝对路径）
    2) `<repo>/data`（从源码目录运行时）
    3) 系统临时目录
    """
    custom_dir = os.getenv("COMPUTER_CONTROL_MCP_ARTIFACT_DIR")
    if custom_dir:
        return Path(custom_dir)

    project_root = _find_project_root()
    if project_root is not None:
        return project_root / "data"

    return Path(tempfile.gettempdir()) / "computer-control-mcp"


def _should_use_wgc_by_default(window_title: str) -> bool:
    """根据环境变量中的“标题模式”，判断某个窗口是否默认使用 WGC。

    读取环境变量 `COMPUTER_CONTROL_MCP_WGC_PATTERNS`（用英文逗号分隔的模式列表）。
    若任意模式在窗口标题中命中，则默认使用 WGC 截图。

    参数：
        window_title: 要检查的窗口标题

    返回：
        如果该窗口默认使用 WGC 则为 True，否则为 False
    """
    # 从环境变量读取模式列表
    patterns_str = os.getenv("COMPUTER_CONTROL_MCP_WGC_PATTERNS")
    if not patterns_str:
        return False
    
    # 按逗号拆分，并去掉空白
    patterns = [pattern.strip().lower() for pattern in patterns_str.split(",") if pattern.strip()]
    
    # 标题转为小写，进行大小写不敏感匹配
    title_lower = window_title.lower()
    
    # 任意模式命中即返回 True
    for pattern in patterns:
        if pattern in title_lower:
            log(f"Window '{window_title}' matches WGC pattern: {pattern}")
            return True
    
    return False


def _mss_screenshot(region=None):
    """使用 `mss` 截图，并返回 PIL Image。

    参数：
        region: 可选区域 (left, top, width, height)，用于区域截图

    返回：
        `PIL.Image` 对象
    """
    with mss.mss() as sct:
        if region is None:
            # 全屏截图
            monitor = sct.monitors[0]  # 合并所有显示器
        else:
            # 区域截图
            left, top, width, height = region
            monitor = {
                "left": left,
                "top": top,
                "width": width,
                "height": height,
            }

        screenshot = sct.grab(monitor)
        # 转为 PIL Image
        return PILImage.frombytes(
            "RGB", screenshot.size, screenshot.bgra, "raw", "BGRX"
        )


def _wgc_screenshot(window_title: str) -> Optional[Tuple[bytes, int, int]]:
    """使用 Windows Graphics Capture API 捕获指定窗口内容。

    参数：
        window_title: 要捕获的窗口标题

    返回：
        (image_bytes, width, height)，失败返回 None
    """
    if not WGC_AVAILABLE:
        log("Windows Graphics Capture API not available")
        return None
        
    captured_frame = {"data": None, "width": 0, "height": 0, "error": None}
    capture_event = threading.Event()

    try:
        capture = WindowsCapture(
            cursor_capture=False,
            draw_border=False,
            monitor_index=None,
            window_name=window_title,
        )

        @capture.event
        def on_frame_arrived(frame: Frame, capture_control: InternalCaptureControl):
            try:
                # 将帧先保存到临时文件，再读回字节（简化处理）
                with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
                    tmp_path = tmp.name

                frame.save_as_image(tmp_path)

                with open(tmp_path, "rb") as f:
                    captured_frame["data"] = f.read()

                # 从保存的图片读取尺寸
                with PILImage.open(tmp_path) as img:
                    captured_frame["width"] = img.width
                    captured_frame["height"] = img.height

                os.unlink(tmp_path)
            except Exception as e:
                captured_frame["error"] = str(e)
            finally:
                capture_control.stop()
                capture_event.set()

        @capture.event
        def on_closed():
            capture_event.set()

        # 在后台线程启动捕获
        def run_capture():
            try:
                capture.start()
            except Exception as e:
                captured_frame["error"] = str(e)
                capture_event.set()

        thread = threading.Thread(target=run_capture, daemon=True)
        thread.start()

        # 等待一帧到达（带超时）
        if not capture_event.wait(timeout=5.0):
            captured_frame["error"] = "Capture timed out"

        if captured_frame["error"]:
            log(f"WGC capture error: {captured_frame['error']}")
            return None

        if captured_frame["data"] is None:
            log("No frame captured with WGC")
            return None

        return captured_frame["data"], captured_frame["width"], captured_frame["height"]

    except Exception as e:
        log(f"WGC capture failed: {e}")
        return None


def save_image_to_downloads(
    image, prefix: str = "screenshot", directory: Path = None
) -> Tuple[str, bytes]:
    """保存图片并返回其绝对路径（以及 PNG 字节）。

    参数：
        image: PIL Image 对象或 MCP Image 对象
        prefix: 文件名前缀（默认：'screenshot'）
        directory: 可选保存目录；不传则使用下载目录

    返回：
        (absolute_path, image_data_bytes)
    """
    # 生成带时间戳的唯一文件名
    timestamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    unique_id = str(uuid.uuid4())[:8]
    filename = f"{prefix}_{timestamp}_{unique_id}.png"

    # 选择保存目录
    downloads_dir = directory or get_downloads_dir()
    filepath = downloads_dir / filename

    # 兼容不同的 image 类型
    if hasattr(image, "save"):  # PIL Image
        image.save(filepath)
        # 同时取出 PNG 字节用于返回
        img_byte_arr = BytesIO()
        image.save(img_byte_arr, format="PNG")
        img_bytes = img_byte_arr.getvalue()
    elif hasattr(image, "data"):  # MCP Image
        img_bytes = image.data
        with open(filepath, "wb") as f:
            f.write(img_bytes)
    else:
        raise TypeError("Unsupported image type")

    log(f"Saved image to {filepath}")
    return str(filepath.absolute()), img_bytes


def _find_matching_window(
    windows: any,
    title_pattern: str = None,
    use_regex: bool = False,
    threshold: int = 60,
) -> Optional[Dict[str, Any]]:
    """根据标题模式在窗口列表中找到最匹配的窗口。

    参数：
        windows: 窗口字典列表
        title_pattern: 要匹配的窗口标题模式
        use_regex: True 表示按正则匹配；否则使用模糊匹配
        threshold: 模糊匹配的最低分数（0-100）

    返回：
        最佳匹配的窗口字典；未找到则返回 None
    """
    if not title_pattern:
        log("No title pattern provided, returning None")
        return None

    def _score_window_obj(window_obj: Any) -> int:
        """对窗口对象做一个“可交互性”打分，用于在同名窗口里选最可能的那个。

        在 Windows 上，很多应用（例如 Chrome）可能会出现多个同名顶层窗口，
        其中部分窗口可能是最小化/隐藏/离屏（例如坐标为 -32000,-32000）。
        若只按标题匹配并返回“第一个”，容易出现“提示激活成功，但你看不到窗口”的情况。
        """
        if window_obj is None:
            return 0

        try:
            left = int(getattr(window_obj, "left", 0) or 0)
            top = int(getattr(window_obj, "top", 0) or 0)
            width = int(getattr(window_obj, "width", 0) or 0)
            height = int(getattr(window_obj, "height", 0) or 0)
        except Exception:
            left, top, width, height = 0, 0, 0, 0

        area = max(width, 0) * max(height, 0)

        try:
            minimized_attr = getattr(window_obj, "isMinimized", False)
            is_minimized = bool(minimized_attr() if callable(minimized_attr) else minimized_attr)
        except Exception:
            is_minimized = False

        try:
            visible_attr = getattr(window_obj, "visible", True)
            is_visible = bool(visible_attr() if callable(visible_attr) else visible_attr)
        except Exception:
            is_visible = True

        # 常见的“离屏/隐藏”窗口坐标：(-32000, -32000)
        is_offscreen = left <= -10000 or top <= -10000 or area <= 0

        score = 0
        if is_visible:
            score += 1_000_000_000_000
        if not is_minimized:
            score += 100_000_000_000
        if not is_offscreen:
            score += 10_000_000_000
        score += area
        return score

    # 正则匹配
    if use_regex:
        matches = []
        for window in windows:
            if re.search(title_pattern, window["title"], re.IGNORECASE):
                matches.append(window)

        if not matches:
            return None

        if len(matches) == 1:
            log(f"Regex match found: {matches[0]['title']}")
            return matches[0]

        best = max(matches, key=lambda w: _score_window_obj(w.get("window_obj")))
        log(f"Regex matches {len(matches)} windows; picked best: {best['title']}")
        return best

    # fuzzywuzzy 模糊匹配
    # 提取所有窗口标题
    window_titles = [window["title"] for window in windows]

    # 用 process.extractOne 找到最佳匹配
    best_match_title, score = process.extractOne(
        title_pattern, window_titles, scorer=fuzz.partial_ratio
    )
    log(f"Best fuzzy match: '{best_match_title}' with score {score}")

    # 分数达到阈值才认为匹配成功
    if score >= threshold:
        # 同名窗口可能不止一个，这里选“最可能是用户想要的那个”
        candidates = [w for w in windows if w.get("title") == best_match_title]
        if not candidates:
            return None
        if len(candidates) == 1:
            return candidates[0]

        best = max(candidates, key=lambda w: _score_window_obj(w.get("window_obj")))
        log(f"Found {len(candidates)} windows with same title; picked best: {best_match_title}")
        return best

    return None


# --- MCP 工具函数（Function Handlers） ---


@mcp.tool()
def click_screen(x: int, y: int) -> str:
    """在指定屏幕坐标处单击。"""
    try:
        pyautogui.click(x=x, y=y)
        return f"Successfully clicked at coordinates ({x}, {y})"
    except Exception as e:
        return f"Error clicking at coordinates ({x}, {y}): {str(e)}"


@mcp.tool()
def get_screen_size() -> Dict[str, Any]:
    """获取当前屏幕分辨率。"""
    try:
        width, height = pyautogui.size()
        return {
            "width": width,
            "height": height,
            "message": f"Screen size: {width}x{height}",
        }
    except Exception as e:
        return {"error": str(e), "message": f"Error getting screen size: {str(e)}"}


@mcp.tool()
def type_text(text: str) -> str:
    """在当前光标位置输入指定文本。"""
    try:
        pyautogui.typewrite(text)
        return f"Successfully typed text: {text}"
    except Exception as e:
        return f"Error typing text: {str(e)}"


@mcp.tool()
def take_screenshot(
    title_pattern: str = None,
    use_regex: bool = False,
    threshold: int = 60,
    scale_percent_for_ocr: int = None,
    save_to_downloads: bool = False,
    use_wgc: bool = False,
    mode: str = "auto",
) -> Any:
    """
    截图并返回 MCP Image 内容（以及元数据）。

    参数：
        mode:
            - "auto": 若 title_pattern 匹配到窗口则截该窗口，否则截全屏
            - "whole_screen": 总是截全屏（忽略 title_pattern）
            - "single_window": 只截匹配窗口（未匹配则报错）
            - "all_windows": 逐个截图所有窗口（尽力而为；可能会改变焦点）
        title_pattern: 用于匹配窗口标题的模式；在不同 mode 下含义略有差异
        use_regex: True 表示按正则匹配；否则用模糊匹配
        threshold: 模糊匹配最低分数（0-100）
        scale_percent_for_ocr: 已弃用（为兼容保留；当前无效果）
        save_to_downloads: True 时保存到配置的截图目录（默认下载目录）
        use_wgc: True 时窗口截图优先使用 WGC（更适合 GPU 加速窗口）

    返回：
        内容块列表：一个（或多个）Image，以及对应的 JSON 元数据。
    """
    try:
        all_windows = gw.getAllWindows()

        # 转成字典列表，供 _find_matching_window 使用
        windows = []
        for window in all_windows:
            if window.title:  # 只保留有标题的窗口
                windows.append(
                    {
                        "title": window.title,
                        "window_obj": window,  # 保存原始窗口对象
                    }
                )

        log(f"Found {len(windows)} windows")
        mode_norm = (mode or "auto").strip().lower()

        if mode_norm == "whole_screen":
            target_windows: List[Optional[Any]] = [None]
        elif mode_norm == "all_windows":
            target_windows = [w["window_obj"] for w in windows]
        else:
            if mode_norm == "single_window" and not title_pattern:
                return "Error: title_pattern is required for mode 'single_window'"

            matched = _find_matching_window(windows, title_pattern, use_regex, threshold)
            window_obj = matched["window_obj"] if matched else None

            if mode_norm == "single_window" and window_obj is None:
                return f"Error: No window found matching pattern: {title_pattern}"

            # "auto"（以及未知/空值）-> 匹配到窗口就截窗口，否则截全屏
            target_windows = [window_obj]

        import ctypes
        import time

        def force_activate(window):
            """在 Windows 上尽力把窗口切到前台（置顶/激活）。"""
            try:
                hwnd = window._hWnd  # pywinctl 的窗口句柄

                # 若最小化则先还原
                if window.isMinimized:
                    window.restore()
                    time.sleep(0.1)

                # 置顶并设置为前台窗口
                ctypes.windll.user32.SetForegroundWindow(hwnd)
                ctypes.windll.user32.BringWindowToTop(hwnd)
                window.activate()  # 兜底
                time.sleep(0.3)  # 等待系统完成切换

            except Exception as e:
                print(f"Warning: Could not force window: {e}", file=sys.stderr)

        original_active_window = None
        try:
            original_active_window = gw.getActiveWindow()
        except Exception:
            original_active_window = None

        out: List[Any] = []

        # 选择图片保存目录
        if save_to_downloads:
            output_dir = get_downloads_dir()
        else:
            output_dir = _get_local_artifacts_dir() / "screenshots"

        try:
            output_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            # 兜底：尽力回退到系统临时目录
            output_dir = Path(tempfile.gettempdir()) / "computer-control-mcp"
            try:
                output_dir.mkdir(parents=True, exist_ok=True)
            except Exception:
                output_dir = Path(tempfile.gettempdir())

        def _safe_prefix(text: Optional[str]) -> str:
            if not text:
                return "screenshot"
            cleaned = re.sub(r"[^\w.-]+", "_", text.strip())
            cleaned = cleaned.strip("._")
            return (cleaned or "window")[:48]

        def _clamp_region(window_obj) -> Tuple[int, int, int, int]:
            screen_width, screen_height = pyautogui.size()
            orig_left = int(getattr(window_obj, "left", 0))
            orig_top = int(getattr(window_obj, "top", 0))
            width = max(int(getattr(window_obj, "width", 0)), 0)
            height = max(int(getattr(window_obj, "height", 0)), 0)
            orig_right = orig_left + width
            orig_bottom = orig_top + height

            left = max(orig_left, 0)
            top = max(orig_top, 0)
            right = min(orig_right, screen_width)
            bottom = min(orig_bottom, screen_height)

            return left, top, max(0, right - left), max(0, bottom - top)

        def _capture_single(window_obj: Optional[Any]) -> List[Any]:
            if window_obj is None:
                log("Capturing whole screen")
                screenshot_img = _mss_screenshot()
                prefix = "screen"
                capture_method = "mss"
                window_title = None
            else:
                try:
                    # 重新获取窗口对象，尽量避免句柄过期
                    refreshed = gw.getWindowsWithTitle(window_obj.title)
                    if refreshed:
                        window_obj = refreshed[0]
                except Exception:
                    pass

                window_title = getattr(window_obj, "title", None)
                log(f"Capturing window: {window_title}")

                should_use_wgc = bool(use_wgc) or (
                    bool(window_title) and _should_use_wgc_by_default(window_title)
                )
                screenshot_img = None
                capture_method = "mss"

                if should_use_wgc and WGC_AVAILABLE and window_title:
                    log("Attempting WGC capture")
                    wgc_result = _wgc_screenshot(window_title)
                    if wgc_result:
                        image_bytes, width, height = wgc_result
                        screenshot_img = PILImage.open(BytesIO(image_bytes))
                        capture_method = "wgc"
                        log(f"WGC capture successful: {width}x{height}")

                if screenshot_img is None:
                    # 兜底：回退到 MSS 截图
                    try:
                        if sys.platform == "win32":
                            force_activate(window_obj)
                        else:
                            window_obj.activate()
                    except Exception as e:
                        log(f"Warning: failed to activate window: {e}")
                    pyautogui.sleep(0.5)

                    left, top, width, height = _clamp_region(window_obj)
                    if width <= 0 or height <= 0:
                        raise RuntimeError("Window has invalid geometry for capture")

                    screenshot_img = _mss_screenshot(region=(left, top, width, height))

                prefix = _safe_prefix(window_title)

            file_path, _ = save_image_to_downloads(
                screenshot_img, prefix=prefix, directory=output_dir
            )
            meta = {
                "file_path": file_path,
                "saved_to_downloads": bool(save_to_downloads),
                "mode": mode_norm,
                "window_title": window_title,
                "capture_method": capture_method,
            }
            return [Image(file_path), meta]

        if mode_norm == "all_windows":
            for wobj in target_windows:
                try:
                    out.extend(_capture_single(wobj))
                except Exception as e:
                    log(f"Error capturing window '{getattr(wobj, 'title', None)}': {e}")
                    out.append(
                        {
                            "error": str(e),
                            "window_title": getattr(wobj, "title", None),
                        }
                    )
        else:
            out.extend(_capture_single(target_windows[0] if target_windows else None))

        # 恢复之前的活动窗口（尽力而为）
        if original_active_window is not None:
            try:
                if sys.platform == "win32":
                    force_activate(original_active_window)
                else:
                    original_active_window.activate()
                pyautogui.sleep(0.2)
            except Exception as e:
                log(f"Error restoring previous window: {str(e)}")

        return out

    except Exception as e:
        log(f"Error in screenshot or getting UI elements: {str(e)}")
        import traceback

        stack_trace = traceback.format_exc()
        log(f"Stack trace:\n{stack_trace}")
        return f"Error in screenshot or getting UI elements: {str(e)}\nStack trace:\n{stack_trace}"


def is_low_spec_pc() -> bool:
    try:
        import psutil

        cpu_low = psutil.cpu_count(logical=False) < 4
        ram_low = psutil.virtual_memory().total < 8 * 1024**3
        return cpu_low or ram_low
    except Exception:
        # 兜底：psutil 不可用或无法获取信息时
        return False


def _safe_format_ocr_results(results: List[Tuple]) -> str:
    """安全地格式化 OCR 结果用于日志输出（处理 Unicode 编码问题）。

    参数：
        results: OCR 结果列表，每项为 (boxes, text, confidence) 形式的元组

    返回：
        可安全打印的字符串表示
    """
    try:
        # 先尝试普通格式化
        return str(results)
    except UnicodeEncodeError:
        # 如果失败则构造安全的表示
        safe_items = []
        for item in results:
            # 逐项处理元组内容
            boxes, text, confidence = item
            # 确保文本可安全打印
            try:
                safe_text = str(text)
                safe_text.encode('utf-8').decode(sys.stdout.encoding or 'utf-8')
            except (UnicodeEncodeError, UnicodeDecodeError):
                # 用替换策略处理异常字符
                safe_text = text.encode('utf-8', errors='replace').decode('utf-8')
            
            safe_items.append((boxes, safe_text, confidence))
        
        return str(safe_items)
    except Exception:
        # 最终兜底
        return f"<OCR results with {len(results)} items>"


@mcp.tool()
def take_screenshot_with_ocr(
    title_pattern: str = None,
    use_regex: bool = False,
    threshold: int = 60,
    scale_percent_for_ocr: int = None,
    save_to_downloads: bool = False,
    mode: str = "auto",
) -> Any:
    """
    截图并对截图执行 OCR。

    参数：
        mode:
            - "auto": 若 title_pattern 匹配到窗口则截该窗口，否则截全屏
            - "whole_screen": 总是截全屏（忽略 title_pattern）
            - "single_window": 只截匹配窗口（未匹配则报错）
        title_pattern: 用于匹配窗口标题的模式；为 None 则表示全屏（取决于 mode）
        use_regex: True 表示按正则匹配；否则用模糊匹配
        threshold: 模糊匹配最低分数（0-100）
        scale_percent_for_ocr: 在 OCR 前把图片按百分比缩小；一般不需要，除非电脑很旧/很慢
        save_to_downloads: True 时保存到配置的截图目录（默认下载目录）

    返回：
        内容块列表：Image + JSON 元数据（包含 OCR 结果）。
    """
    try:
        all_windows = gw.getAllWindows()

        # 转成字典列表，供 _find_matching_window 使用
        windows = []
        for window in all_windows:
            if window.title:  # 只保留有标题的窗口
                windows.append(
                    {
                        "title": window.title,
                        "window_obj": window,  # 保存原始窗口对象
                    }
                )

        log(f"Found {len(windows)} windows")
        mode_norm = (mode or "auto").strip().lower()
        if mode_norm == "whole_screen":
            window_obj = None
        else:
            if mode_norm == "single_window" and not title_pattern:
                return "Error: title_pattern is required for mode 'single_window'"
            matched = _find_matching_window(windows, title_pattern, use_regex, threshold)
            window_obj = matched["window_obj"] if matched else None
            if mode_norm == "single_window" and window_obj is None:
                return f"Error: No window found matching pattern: {title_pattern}"

        original_active_window = None
        try:
            original_active_window = gw.getActiveWindow()
        except Exception:
            original_active_window = None

        # 选择图片保存目录
        if save_to_downloads:
            output_dir = get_downloads_dir()
        else:
            output_dir = _get_local_artifacts_dir() / "screenshots"

        try:
            output_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            output_dir = Path(tempfile.gettempdir()) / "computer-control-mcp"
            try:
                output_dir.mkdir(parents=True, exist_ok=True)
            except Exception:
                output_dir = Path(tempfile.gettempdir())

        region_left = 0
        region_top = 0

        if window_obj is None:
            log("OCR: capturing whole screen")
            screenshot_img = _mss_screenshot()
            window_title = None
        else:
            window_title = getattr(window_obj, "title", None)
            log(f"OCR: capturing window: {window_title}")
            try:
                window_obj.activate()
            except Exception as e:
                log(f"Warning: failed to activate window: {e}")
            pyautogui.sleep(0.5)

            screen_width, screen_height = pyautogui.size()
            orig_left = int(getattr(window_obj, "left", 0))
            orig_top = int(getattr(window_obj, "top", 0))
            width = max(int(getattr(window_obj, "width", 0)), 0)
            height = max(int(getattr(window_obj, "height", 0)), 0)
            orig_right = orig_left + width
            orig_bottom = orig_top + height

            left = max(orig_left, 0)
            top = max(orig_top, 0)
            right = min(orig_right, screen_width)
            bottom = min(orig_bottom, screen_height)
            width = max(0, right - left)
            height = max(0, bottom - top)
            if width <= 0 or height <= 0:
                return "Error: window has invalid geometry for capture"

            region_left = left
            region_top = top
            screenshot_img = _mss_screenshot(region=(left, top, width, height))

        file_path, _ = save_image_to_downloads(
            screenshot_img, prefix="ocr", directory=output_dir
        )

        # 恢复活动窗口（尽力而为）
        if original_active_window is not None:
            try:
                original_active_window.activate()
                pyautogui.sleep(0.2)
            except Exception as e:
                log(f"Error restoring previous window: {str(e)}")

        img = cv2.imread(str(Path(file_path)))

        if img is None:
            log(f"Error: Failed to read image from {file_path}")
            return f"Error: Failed to read image from {file_path}"

        if scale_percent_for_ocr is None:
            scale_percent_for_ocr = 100

        # 校验 scale_percent_for_ocr
        if scale_percent_for_ocr <= 0:
            log(f"Error: scale_percent_for_ocr must be greater than 0, got {scale_percent_for_ocr}")
            return f"Error: scale_percent_for_ocr must be greater than 0, got {scale_percent_for_ocr}"

        # 在处理前降低分辨率（加速 OCR）
        width = int(img.shape[1] * scale_percent_for_ocr / 100)
        height = int(img.shape[0] * scale_percent_for_ocr / 100)
        
        # 确保尺寸至少为 1 像素
        width = max(1, width)
        height = max(1, height)
        
        dim = (width, height)
        log(f"Resizing image from {img.shape[1]}x{img.shape[0]} to {width}x{height} (scale: {scale_percent_for_ocr}%)")
        resized_img = cv2.resize(img, dim, interpolation=cv2.INTER_AREA)
        # （调试用）把缩放后的图片保存到当前目录
        # cv2.imwrite("resized_img.png", resized_img)

        engine = _get_ocr_engine()
        output = engine(resized_img)
        if hasattr(output, "boxes") and hasattr(output, "txts") and hasattr(output, "scores"):
            boxes = output.boxes
            txts = output.txts
            scores = output.scores
            raw_results = list(zip(boxes, txts, scores))
        elif isinstance(output, (list, tuple)) and output:
            # 兼容旧版 RapidOCR API
            raw = output[0]
            raw_results = list(raw) if isinstance(raw, (list, tuple)) else []
        else:
            raw_results = []

        scale_factor = float(scale_percent_for_ocr) / 100.0
        if scale_factor <= 0:
            scale_factor = 1.0

        zipped_results: List[Tuple[List[List[int]], str, float]] = []
        for item in raw_results:
            try:
                box, text, score = item
            except Exception:
                continue

            # box 可能是 np.array；统一转成 list
            try:
                box_list = box.tolist()  # type: ignore[attr-defined]
            except Exception:
                box_list = box

            if not isinstance(box_list, list):
                continue

            adjusted_box: List[List[int]] = []
            for point in box_list:
                if not isinstance(point, (list, tuple)) or len(point) < 2:
                    continue
                x, y = point[0], point[1]
                try:
                    x_f = float(x) / scale_factor
                    y_f = float(y) / scale_factor
                except Exception:
                    continue
                adjusted_box.append(
                    [
                        int(round(x_f + region_left)),
                        int(round(y_f + region_top)),
                    ]
                )

            if len(adjusted_box) >= 4:
                adjusted_box = adjusted_box[:4]

            zipped_results.append((adjusted_box, str(text), float(score)))

        log(f"Found {len(zipped_results)} text items in OCR result.")
        log(f"First 5 items: {_safe_format_ocr_results(zipped_results[:5])}")

        results_payload = [
            {"box": box, "text": text, "confidence": confidence}
            for box, text, confidence in zipped_results
        ]

        meta = {
            "file_path": file_path,
            "saved_to_downloads": bool(save_to_downloads),
            "mode": mode_norm,
            "window_title": window_title,
            "results": results_payload,
        }
        return [Image(file_path), meta]

    except Exception as e:
        log(f"Error in screenshot or getting UI elements: {str(e)}")
        import traceback

        stack_trace = traceback.format_exc()
        log(f"Stack trace:\n{stack_trace}")
        return f"Error in screenshot or getting UI elements: {str(e)}\nStack trace:\n{stack_trace}"


@mcp.tool()
def move_mouse(x: int, y: int) -> str:
    """将鼠标移动到指定屏幕坐标。"""
    try:
        pyautogui.moveTo(x=x, y=y)
        return f"Successfully moved mouse to coordinates ({x}, {y})"
    except Exception as e:
        return f"Error moving mouse to coordinates ({x}, {y}): {str(e)}"


@mcp.tool()
def mouse_down(button: str = "left") -> str:
    """按住鼠标按键（'left'、'right'、'middle'）。"""
    try:
        pyautogui.mouseDown(button=button)
        return f"Held down {button} mouse button"
    except Exception as e:
        return f"Error holding {button} mouse button: {str(e)}"


@mcp.tool()
def mouse_up(button: str = "left") -> str:
    """释放鼠标按键（'left'、'right'、'middle'）。"""
    try:
        pyautogui.mouseUp(button=button)
        return f"Released {button} mouse button"
    except Exception as e:
        return f"Error releasing {button} mouse button: {str(e)}"


@mcp.tool()
async def drag_mouse(
    from_x: int, from_y: int, to_x: int, to_y: int, duration: float = 0.5
) -> str:
    """
    将鼠标从一个位置拖拽到另一个位置。

    参数：
        from_x: 起始 X 坐标
        from_y: 起始 Y 坐标
        to_x: 结束 X 坐标
        to_y: 结束 Y 坐标
        duration: 拖拽持续时间（秒，默认 0.5）

    返回：
        成功或失败信息
    """
    try:
        # 先移动到起点
        pyautogui.moveTo(x=from_x, y=from_y)
        # 再拖拽到终点
        log("starting drag")
        await asyncio.to_thread(pyautogui.dragTo, x=to_x, y=to_y, duration=duration)
        log("done drag")
        return f"Successfully dragged from ({from_x}, {from_y}) to ({to_x}, {to_y})"
    except Exception as e:
        return f"Error dragging from ({from_x}, {from_y}) to ({to_x}, {to_y}): {str(e)}"

@mcp.tool()
def key_down(key: str) -> str:
    """按下指定键盘按键并保持，直到释放。"""
    try:
        pyautogui.keyDown(key)
        return f"Held down key: {key}"
    except Exception as e:
        return f"Error holding key {key}: {str(e)}"


@mcp.tool()
def key_up(key: str) -> str:
    """释放指定键盘按键。"""
    try:
        pyautogui.keyUp(key)
        return f"Released key: {key}"
    except Exception as e:
        return f"Error releasing key {key}: {str(e)}"


@mcp.tool()
def press_key(key: str) -> str:
    """按下一次指定键盘按键。"""
    try:
        pyautogui.press(key)
        return f"Pressed key: {key}"
    except Exception as e:
        return f"Error pressing key {key}: {str(e)}"


@mcp.tool()
def press_keys(keys: Union[str, List[Union[str, List[str]]]]) -> str:
    """
    按下键盘按键（支持序列与组合键）。

    参数：
        keys:
            - 单个按键字符串（例如："enter"）
            - 按键序列列表（例如：["a", "b", "c"]）
            - 组合键（嵌套列表）（例如：[["ctrl", "c"], ["alt", "tab"]]）

    示例：
        press_keys("enter")
        press_keys(["a", "b", "c"])
        press_keys([["ctrl", "c"], ["alt", "tab"]])
    """
    try:
        if isinstance(keys, str):
            # 单个按键
            pyautogui.press(keys)
            return f"Pressed single key: {keys}"

        elif isinstance(keys, list):
            for item in keys:
                if isinstance(item, str):
                    # 顺序按键
                    pyautogui.press(item)
                elif isinstance(item, list):
                    # 组合键（例如：ctrl+c）
                    pyautogui.hotkey(*item)
                else:
                    return f"Invalid key format: {item}"
            return f"Successfully pressed keys sequence: {keys}"

        else:
            return "Invalid input: must be str or list"

    except Exception as e:
        return f"Error pressing keys {keys}: {str(e)}"


@mcp.tool()
def list_windows() -> List[Dict[str, Any]]:
    """列出系统当前打开的所有窗口。"""
    try:
        windows = gw.getAllWindows()
        result = []
        for window in windows:
            if window.title:  # 只保留有标题的窗口
                result.append(
                    {
                        "title": window.title,
                        "left": window.left,
                        "top": window.top,
                        "width": window.width,
                        "height": window.height,
                        "is_active": window.isActive,
                        "is_visible": window.visible,
                        "is_minimized": window.isMinimized,
                        "is_maximized": window.isMaximized,
                        # 如需同时对每个窗口截图，可参考下面的注释代码（注意：会更慢）：
                        # "screenshot"（截图）: pyautogui.screenshot(
                        #     region=(
                        #         window.left,
                        #         window.top,
                        #         window.width,
                        #         window.height,
                        #     )
                        # ),
                    }
                )
        return result
    except Exception as e:
        log(f"Error listing windows: {str(e)}")
        return [{"error": str(e)}]


@mcp.tool()
def wait_milliseconds(milliseconds: int) -> str:
    """
    等待指定的毫秒数。

    参数：
        milliseconds: 要等待的毫秒数

    返回：
        等待完成后的成功信息
    """
    try:
        import time
        seconds = milliseconds / 1000.0
        time.sleep(seconds)
        return f"Successfully waited for {milliseconds} milliseconds"
    except Exception as e:
        return f"Error waiting for {milliseconds} milliseconds: {str(e)}"


@mcp.tool()
def activate_window(
    title_pattern: str, use_regex: bool = False, threshold: int = 60
) -> str:
    """
    通过匹配窗口标题来激活窗口（切到前台）。

    参数：
        title_pattern: 用于匹配窗口标题的模式
        use_regex: True 表示按正则匹配；否则用模糊匹配
        threshold: 模糊匹配最低分数（0-100）

    返回：
        成功或失败信息
    """
    try:
        # 获取所有窗口
        all_windows = gw.getAllWindows()

        # 转成字典列表，供 _find_matching_window 使用
        windows = []
        for window in all_windows:
            if window.title:  # 只保留有标题的窗口
                windows.append(
                    {
                        "title": window.title,
                        "window_obj": window,  # 保存原始窗口对象
                    }
                )

        # 使用改进后的匹配逻辑查找窗口
        matched_window_dict = _find_matching_window(
            windows, title_pattern, use_regex, threshold
        )

        if not matched_window_dict:
            log(f"No window found matching pattern: {title_pattern}")
            return f"Error: No window found matching pattern: {title_pattern}"

        # 取出实际窗口对象
        matched_window = matched_window_dict["window_obj"]

        target_title = getattr(matched_window, "title", None) or "<unknown>"
        target_hwnd = getattr(matched_window, "_hWnd", None)

        # 1) 如果窗口处于最小化状态，尽量先还原
        try:
            minimized_attr = getattr(matched_window, "isMinimized", False)
            is_minimized = bool(minimized_attr() if callable(minimized_attr) else minimized_attr)
            if is_minimized and hasattr(matched_window, "restore"):
                matched_window.restore()
                pyautogui.sleep(0.1)
        except Exception:
            pass

        # 2) 先走库自带的 activate
        try:
            matched_window.activate()
        except Exception as e:
            log(f"Warning: window.activate() failed: {e}")

        # 3) Windows 下再做一层“强制置前台”的 best-effort（Windows 可能会阻止抢焦点）
        if sys.platform == "win32":
            try:
                import ctypes
                import time

                hwnd = getattr(matched_window, "_hWnd", None)
                if isinstance(hwnd, int) and hwnd != 0:
                    user32 = ctypes.windll.user32
                    SW_RESTORE = 9
                    try:
                        user32.ShowWindow(hwnd, SW_RESTORE)
                    except Exception:
                        pass
                    try:
                        user32.BringWindowToTop(hwnd)
                    except Exception:
                        pass
                    try:
                        user32.SetForegroundWindow(hwnd)
                    except Exception:
                        pass

                time.sleep(0.2)
            except Exception as e:
                log(f"Warning: Win32 foreground activation failed: {e}")

        # 4) 尝试验证：前台窗口是否已经切到目标窗口（尽力而为）
        try:
            active = gw.getActiveWindow()
        except Exception:
            active = None

        active_title = getattr(active, "title", None) if active is not None else None
        active_hwnd = getattr(active, "_hWnd", None) if active is not None else None

        if isinstance(target_hwnd, int) and isinstance(active_hwnd, int) and target_hwnd != 0:
            if target_hwnd == active_hwnd:
                return f"Successfully activated window: '{target_title}'"
        elif active_title is not None and active_title == target_title:
            return f"Successfully activated window: '{target_title}'"

        # 没法确认/没切前台：返回更真实的提示，避免“看起来成功但实际没切过去”
        details = f"目标窗口: '{target_title}'"
        if active_title:
            details += f"；当前前台窗口: '{active_title}'"
        return (
            "Warning: 已找到匹配窗口并尝试激活，但窗口可能未切到前台。"
            f"（{details}）\n"
            "可能原因：目标窗口处于最小化/隐藏/离屏，或 Windows 的焦点保护阻止后台程序抢焦点。\n"
            "建议：先手动点击一次目标窗口（或任务栏图标）让它成为最近交互窗口，再重试。"
        )
    except Exception as e:
        log(f"Error activating window: {str(e)}")
        return f"Error activating window: {str(e)}"


def main():
    """MCP 服务器主入口。"""
    pyautogui.FAILSAFE = True

    if WGC_AVAILABLE:
        log("Windows Graphics Capture API is available for enhanced window capture")
        # 检查是否配置了 WGC 标题模式
        wgc_patterns = os.getenv("COMPUTER_CONTROL_MCP_WGC_PATTERNS")
        if wgc_patterns:
            patterns = [p.strip() for p in wgc_patterns.split(",") if p.strip()]
            log(f"WGC patterns configured: {patterns}")
    else:
        log("Windows Graphics Capture API not available. Using standard capture methods.")

    try:
        # 启动服务器
        log("Computer Control MCP Server Started...")
        mcp.run()

    except KeyboardInterrupt:
        log("Server shutting down...")
    except Exception as e:
        log(f"Error: {str(e)}")


if __name__ == "__main__":
    main()
