# Computer Control MCP 源码说明（中文）

本目录包含 `computer-control-mcp` 的源码（采用 `src/` 布局），核心目标是把“鼠标/键盘/截图/OCR/窗口管理”等能力封装为 MCP（Model Context Protocol）工具，供上层 Agent/客户端按需调用。

## 目录结构

- `computer_control_mcp/`：主包目录
  - `core.py`：核心实现（FastMCP server + 全部工具定义）
  - `cli.py`：命令行入口（便于本地调试/手动调用）
  - `server.py`：服务器启动入口（等价于运行 core 的 `main()`）
  - `gui.py`：Tkinter 简易测试界面（人工点按钮验证）
  - `__main__.py`：`python -m computer_control_mcp` 的入口（转到 CLI）
  - `__init__.py`：包导出（`mcp` / `main` / `__version__`）
  - `test.py`：历史/实验脚本（不建议作为正式入口使用）

## 核心模块：`core.py` 做了什么

1) 创建 MCP Server：
- 在模块加载时创建 `FastMCP("ComputerControlMCP")`，并用 `@mcp.tool()` 注册工具。

2) 提供的主要工具能力（按类别）：
- 鼠标：点击 / 移动 / 按下 / 抬起 / 拖拽
- 键盘：输入文本 / 单键 / keyDown/keyUp / 组合键序列
- 屏幕与窗口：获取屏幕尺寸 / 列出窗口 / 激活窗口 / 截图 / 截图+OCR / 等待

3) 截图实现（Windows 有特殊处理）：
- 默认使用 `mss` 截取全屏或窗口区域。
- Windows 下可选启用 WGC（Windows Graphics Capture）以解决 GPU 加速窗口黑屏问题：
  - 手动：截图时传 `use_wgc=True`
  - 自动：设置 `COMPUTER_CONTROL_MCP_WGC_PATTERNS`，命中标题则优先走 WGC

4) OCR：
- `take_screenshot_with_ocr` 会截图后用 RapidOCR 识别，并输出文本、置信度以及可用于点击的坐标框（屏幕绝对坐标）。

## 调试/运行建议

- 推荐使用手动脚本做全功能验证：`backend/computer-control-mcp/scripts/smoke_test.py`
- 运行 MCP server（需要先安装包或确保 `src/` 在路径中）：
  - `computer-control-mcp`（默认启动 server）
  - `computer-control-mcp server`

## 常用环境变量

- `COMPUTER_CONTROL_MCP_SCREENSHOT_DIR`：截图输出目录（默认系统 Downloads）
- `COMPUTER_CONTROL_MCP_ARTIFACT_DIR`：不保存到 Downloads 时的本地输出根目录（默认：仓库内 `backend/computer-control-mcp/data/`）
- `COMPUTER_CONTROL_MCP_WGC_PATTERNS`：WGC 自动启用标题关键字（逗号分隔）
- `ENV=development`：影响日志输出模式（dev/prod）

## 注意事项（非常重要）

本项目具备真实的桌面控制能力。接入生产/远程调用场景时，务必考虑：
- 操作确认、白名单（窗口/坐标/按键）、速率限制、审计日志
- 不要把 server 暴露到不可信网络
