# Computer Control MCP 测试说明

本目录用于存放 **pytest 测试**（偏集成测试）以及与测试相关的脚本。

注意：本项目具备真实的桌面控制能力（截图 / OCR / 鼠标 / 键盘 / 窗口激活），因此很多测试与脚本会影响你的桌面焦点与输入设备，**不适合在无界面/CI 环境运行**。

## 环境准备（uv）

你可以选择把 `computer-control-mcp` 安装到当前工作区的后端虚拟环境（例如 `backend/.venv`），或在子项目目录单独创建环境。

### 方案 A：安装到 `backend/.venv`（推荐：与你的 `magent-backend` 环境一致）

在 `backend/` 目录下执行：

```powershell
# 将本地子项目以“可编辑（editable）”方式安装到当前 uv 环境中
uv pip install -e computer-control-mcp
```

验证是否可导入（应输出包路径）：

```powershell
# 验证包是否能被当前 Python 环境导入，并输出 core.py 的实际路径
python -c "import computer_control_mcp.core as c; print(c.__file__)"
```

### 方案 B：在子项目目录单独使用 `.venv`

在 `backend/computer-control-mcp/` 目录下执行：

```powershell
# 在子项目目录创建/同步虚拟环境与依赖（会读取本项目的 uv.lock/pyproject.toml）
uv sync
```

之后用 `uv run` 运行命令，例如：

```powershell
# 使用子项目的 uv 环境运行脚本，并查看帮助（列出所有子命令）
uv run python scripts/smoke_test.py -h
```

## 手动“全功能”测试脚本（推荐）

脚本位置：`backend/computer-control-mcp/scripts/smoke_test.py`

它把项目的主要能力都做成了子命令，便于你通过命令行选择要测的功能：

```powershell
# 查看脚本帮助（列出所有子命令与参数）
python scripts/smoke_test.py -h
# 输出屏幕分辨率信息
python scripts/smoke_test.py screen-size
# 列出当前所有窗口标题/位置/大小（用于确认 title_pattern 应该怎么写）
python scripts/smoke_test.py list-windows
# 截取整屏，结束后删除生成的截图文件（--cleanup）
python scripts/smoke_test.py screenshot --mode whole_screen --cleanup
# 截图 + OCR（较慢），结束后删除生成的截图文件
python scripts/smoke_test.py ocr --mode whole_screen --cleanup
# 激活标题包含 “Chrome” 的窗口（模糊匹配）
python scripts/smoke_test.py activate "Chrome"
```

### 输出的 metadata 字段说明

运行 `screenshot` / `ocr` 时，脚本会打印类似下面的字典（metadata），方便你定位输出文件与本次执行方式：

- `file_path`：生成的截图文件绝对路径
- `saved_to_downloads`：是否保存到系统 Downloads（或 `COMPUTER_CONTROL_MCP_SCREENSHOT_DIR` 指定目录）
  - `False`：默认保存到项目目录下的 `backend/computer-control-mcp/data/screenshots/`
- `mode`：截图模式（`auto` / `whole_screen` / `single_window` / `all_windows`）
- `window_title`：如果截图的是窗口，这里是窗口标题；整屏截图则为 `None`
- `capture_method`：截图底层实现方式
  - `mss`：通用截图（跨平台）
  - `wgc`：Windows Graphics Capture（解决 GPU 加速窗口黑屏，Windows 专用）

你也可以通过环境变量自定义“非 Downloads 保存时”的输出根目录：

```powershell
# 不使用 --save 时，默认输出到 backend/computer-control-mcp/data/ 下；
# 你可以用该变量将输出改到任意目录（建议使用绝对路径）
$env:COMPUTER_CONTROL_MCP_ARTIFACT_DIR="C:\\Users\\asus\\Pictures\\mcp-artifacts"
```

高风险操作（会真实移动鼠标/输入键盘）必须显式加 `--dangerous`：

```powershell
# 在屏幕 (100, 100) 位置点击一次（需要显式确认 --dangerous）
python scripts/smoke_test.py click 100 100 --dangerous
# 在当前光标位置输入文本（需要显式确认 --dangerous）
python scripts/smoke_test.py type "hello" --dangerous
# 按一次 Enter（需要显式确认 --dangerous）
python scripts/smoke_test.py press-key enter --dangerous
# 通过 JSON 传入组合键/序列（示例：Ctrl+C，然后 Alt+Tab）
python scripts/smoke_test.py press-keys "[[\"ctrl\",\"c\"],[\"alt\",\"tab\"]]" --dangerous
# 从 A 点拖拽到 B 点（需要显式确认 --dangerous）
python scripts/smoke_test.py drag-mouse 10 10 200 200 --duration 0.8 --dangerous
```

## 运行 pytest（可选）

在具备桌面环境的机器上运行：

```powershell
# 运行全部 pytest 用例（偏集成测试，可能会影响桌面/焦点/输入设备）
pytest
```

或只跑某个文件：

```powershell
# 只运行指定测试文件
pytest tests/test_computer_control.py
```

## 环境变量（截图相关）

- `COMPUTER_CONTROL_MCP_SCREENSHOT_DIR`：指定截图保存目录（默认会落到系统 Downloads）
- `COMPUTER_CONTROL_MCP_WGC_PATTERNS`：Windows 下用于自动启用 WGC 的窗口标题关键字（逗号分隔）

示例（PowerShell）：

```powershell
# 指定截图输出目录（不设置则默认系统 Downloads）
$env:COMPUTER_CONTROL_MCP_SCREENSHOT_DIR="C:\\Users\\asus\\Pictures\\Screenshots"
# Windows 下：设置哪些窗口标题命中后自动优先使用 WGC（解决 GPU 加速窗口黑屏）
$env:COMPUTER_CONTROL_MCP_WGC_PATTERNS="obs, discord, game, steam"
```

## 文件说明

- `conftest.py`：pytest 配置（将 `src/` 加入 `sys.path`）
- `test_computer_control.py`：拖拽 / 列窗 / 截图等集成测试（会影响桌面）
- `test_wgc_env_var.py`：WGC 标题匹配逻辑测试（纯逻辑，不操作桌面）
- `test_wgc_screenshot.py`：WGC 截图验证（仅 Windows 且依赖 `windows-capture`）
