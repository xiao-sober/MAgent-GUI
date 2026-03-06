# Realtime 语音转文本（DashScope / qwen3-asr-flash-realtime）

本项目已在 **聊天输入框（ChatInput）右下角** 增加一个“语音输入”按钮：点击开始采集麦克风音频，实时转写为文本并填充到输入框；转写内容确认无误后，继续使用原来的 **Send / Enter** 发送给 UI 模型执行。

## 依赖

- Node.js `>= 20`、pnpm `>= 9`
- Python `>= 3.10`
- `uv`（用于创建/管理 `UI-desktop/.venv`）

## 一次性安装

### 1) 安装前端/后端依赖

```bash
cd UI-desktop
pnpm i
```

### 2) 创建 Python 虚拟环境并安装依赖（在 UI-desktop/.venv）

```bash
cd UI-desktop
uv venv
uv sync
```

## 配置环境变量（不要把 Key 写进仓库）

在 `UI-desktop/.env` 中添加（该文件已在 `.gitignore` 中忽略）：

```bash
DASHSCOPE_API_KEY=sk_xxx
DASHSCOPE_REALTIME_MODEL=qwen3-asr-flash-realtime-2026-02-10
ASR_LANGUAGE=zh
```

## 启动

```bash
cd UI-desktop
pnpm dev:magent
```

启动后进入本地 Operator 页面，在输入框右下角点击麦克风按钮并授权麦克风权限即可。

## 实现说明（简版）

- 前端：`frontend/src/components/ChatInput/index.tsx` 增加按钮；`frontend/src/hooks/useRealtimeAsr.ts` 负责采集麦克风、重采样到 16k、编码 PCM16LE 并通过 IPC 推送。
- 主进程：`backend/src/main/services/realtimeAsrBridge.ts` 启动 Python bridge（读取 `UI-desktop/.venv`），并把 ASR 事件广播到 renderer。
- Python：`asr/dashscope_realtime_asr_bridge.py` 通过 `wss://dashscope.aliyuncs.com/api-ws/v1/realtime` 连接 DashScope，转发转写增量/完成事件。

