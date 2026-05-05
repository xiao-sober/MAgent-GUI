# M-Agent

<p align="center">
  <img src="./UI-desktop/backend/resources/icon.png" alt="M-Agent Logo" width="160" />
</p>

<p align="center">
  一个本地优先的桌面智能体系统，用自然语言驱动本地电脑与本地浏览器完成任务。
</p>

## 项目简介

**M-Agent** 是我的毕业设计项目，一个基于 `Electron + React + TypeScript` 构建的桌面端多模态 AI Agent 系统。  
项目聚焦于“**本地执行、本地交互、本地沉淀**”的使用模式：用户输入自然语言指令后，系统可以结合视觉理解、操作规划与执行能力，完成对本地电脑界面和本地浏览器的自动化操作。

本项目当前主要保留并实现的是桌面端核心链路，包括：

- 本地电脑控制
- 本地浏览器控制
- 运行过程可视化
- 操作历史记录与回放
- 本地知识库语义分块沉淀与检索
- 知识库问答与证据回放
- 延时任务与定时调度
- 可选语音输入能力

## 演示视频

- 本地电脑控制演示：[control-local-computer.mp4](./UI-desktop/assets/videos/control-local-computer.mp4)

## 核心功能

### 1. 本地 Computer Operator

- 通过截图感知当前界面状态
- 调用视觉语言模型理解屏幕内容
- 自动执行点击、输入、滚动等桌面操作
- 支持运行中止、暂停、恢复等控制

### 2. 本地 Browser Operator

- 面向本机 Chrome / Edge 等浏览器执行网页任务
- 支持网页浏览、信息获取、交互操作等场景
- 与桌面端统一接入同一套任务执行与状态展示流程

### 3. 运行过程可视化

- 展示任务消息流与执行状态
- 展示运行截图、步骤信息和关键动作
- 支持屏幕标记与执行过程观察，便于调试和演示

### 4. 历史记录与会话管理

- 保存任务会话、运行记录与消息内容
- 支持回放和查看历史执行过程
- 可选使用本地 MySQL 作为 `records` 真源，统一保存运行记录与 artifact 文件

### 5. 本地知识库（Knowledge Base）

- 以 `records` 为事实来源，将历史运行过程投影为语义块（chunk）与步骤级证据
- 检索采用 `chunk-first`、`step-fallback` 策略，优先召回阶段性经验，再回落到细粒度步骤
- 支持通过多模态向量检索相似历史经验，并展示文档类型、步骤范围和预览信息
- 支持在知识库页面中基于检索证据生成结构化问答结果，并联动回放对应 run 的消息、截图与动作链
- 首页主输入框仍保持 Agent 任务执行入口，知识库问答保留在独立 KB 页面中
- 任务执行前会自动检索与当前指令语义接近的历史经验，并将其作为提示注入后续执行流程

### 6. 延时任务与定时调度

- 支持使用自然语言创建相对时间任务，例如“`一分钟后打开浏览器`”
- 定时任务由 Electron Main 进程持久化调度，不依赖前端页面存活
- 支持任务恢复、状态查看、会话内展示与取消操作
- 适合与浏览器控制、报告类任务联动，例如“稍后执行并输出结构化报告”

### 7. 可选语音输入

- 支持实时语音转写为文本输入
- 适用于演示、快速下达任务、辅助交互等场景

## 技术栈

- 桌面端框架：`Electron`
- 前端界面：`React`
- 开发语言：`TypeScript`
- 包管理：`pnpm`
- 本地知识库与桥接：`Python + uv + HNSW 向量检索`
- 可选记录存储：`MySQL`
- 多模态能力接入：OpenAI 兼容 VLM 接口 / DashScope 相关能力

## 项目结构

```text
MAgent-GUI/
├─ README.md                 # 项目总说明
└─ UI-desktop/
   ├─ backend/               # Electron Main / Preload / IPC / 本地服务
   ├─ frontend/              # React Renderer 界面
   ├─ packages/              # 共享 SDK、Operator、IPC 等能力
   ├─ docs/                  # 项目文档
   ├─ asr/                   # 实时语音相关桥接
   └─ kb/                    # 本地知识库相关桥接
```

## 部署与运行

### 1. 环境要求

- Node.js `>= 20`
- pnpm `>= 9`
- Windows 或 macOS
- 本机安装 Chrome / Edge 等 Chromium 浏览器（用于 Browser Operator）

如果需要启用扩展能力，还需要：

- Python `>= 3.10`（用于本地知识库与部分 Python bridge）
- `uv`（用于管理 Python 虚拟环境）
- MySQL（用于 records 存储，可选）

### 2. 安装依赖

```bash
cd UI-desktop
pnpm i
```

### 3. 配置模型与环境变量

可以参考 `UI-desktop/.env.example` 新建 `UI-desktop/.env`，至少配置一组可用的 VLM：

```bash
VLM_PROVIDER="Your Provider"
VLM_BASE_URL=http://your-vlm-endpoint/v1
VLM_API_KEY=your_api_key
VLM_MODEL_NAME=your_model_name
```

可选能力配置：

- 语音转写：配置 `DASHSCOPE_API_KEY`
- 本地知识库：配置 `KB_ROOT`、`KB_AUTO_LEARN`、`KB_EMBED_MODEL`、`KB_EMBED_DIM`
- MySQL 记录存储：配置 `MAGENT_MYSQL_HOST`、`MAGENT_MYSQL_USER`、`MAGENT_MYSQL_PASSWORD`、`MAGENT_MYSQL_DATABASE`、`MAGENT_ARTIFACT_ROOT`

### 4. 启动项目

```bash
cd UI-desktop
pnpm dev:magent
```

该命令会启动桌面应用开发环境。启动后可以在应用内：

- 选择 Computer Operator 或 Browser Operator
- 配置 VLM 参数
- 输入自然语言任务并执行

### 5. 可选：启动知识库相关环境

如果需要启用本地知识库能力：

```bash
cd UI-desktop
uv venv
uv sync
```

然后在 `.env` 中配置：

```bash
DASHSCOPE_API_KEY=sk_xxx
KB_ROOT=E:\\KnowledgeBase
KB_AUTO_LEARN=1
KB_EMBED_MODEL=qwen3-vl-embedding
KB_EMBED_DIM=1024
```

启用后，系统会在任务执行结束后将历史 run 进一步整理为语义块与步骤文档，并写入本地知识库索引。知识库检索与问答统一在应用第二页的 KB 页面中进行。

### 6. 可选：启用 MySQL records

如果需要保存更完整的任务历史、截图与回放信息，可在 `.env` 中配置：

```bash
MAGENT_MYSQL_HOST=127.0.0.1
MAGENT_MYSQL_PORT=3306
MAGENT_MYSQL_USER=root
MAGENT_MYSQL_PASSWORD=your_password
MAGENT_MYSQL_DATABASE=magent
MAGENT_ARTIFACT_ROOT=E:\\MySQL\\magent_artifacts
```

推荐在启用知识库时同时启用 `records`。这样知识库可以直接复用 run 标识、消息、截图与 artifact 引用，问答引用和回放也会更完整；即使未启用 `records`，知识库仍可在自身目录中维护基础索引数据。

### 7. 打包构建

```bash
cd UI-desktop
pnpm --filter magent-desktop build
```

### 8. 常用开发命令

```bash
# 主进程 watch
pnpm --filter magent-desktop dev:w

# 类型检查
pnpm --filter magent-desktop typecheck

# 格式化
pnpm format
```

## 使用说明

1. 启动应用后先进入设置页面，配置 VLM 的 `Base URL`、`API Key`、`Model Name`。
2. 选择本地电脑模式或本地浏览器模式。
3. 输入自然语言任务，例如打开网页、查找信息、执行界面操作，或输入延时任务如“`一分钟后打开浏览器`”。
4. 在运行过程中观察消息流、截图和动作结果；如果创建了延时任务，可在对应会话的任务面板中查看状态。
5. 如启用了 KB 和 `records`，可在知识库页面中进行语义检索、证据回放，以及基于引用证据的知识库问答；主输入框仍用于正常发起 Agent 任务。
6. 对于“搜索并总结成报告”类任务，系统会尽量输出结构化 Markdown 结果，便于后续整理与复核。

## 相关文档

- [UI-desktop/docs/knowledge-base.md](./UI-desktop/docs/knowledge-base.md)：知识库索引、检索、问答与回放说明
- [UI-desktop/docs/scheduled-tasks.md](./UI-desktop/docs/scheduled-tasks.md)：延时任务、主进程持久化调度与前端任务面板说明

## 项目声明

本项目 **M-Agent** 为我的**毕业设计项目**，仅用于：

- 学术研究
- 技术学习
- 项目展示
- 毕设答辩与成果归档

本项目**不涉及任何商业活动**，包括但不限于：

- 不用于商业销售
- 不提供商业化部署服务
- 不提供付费授权
- 不作为商业产品运营

若项目中使用到第三方开源组件、模型接口或相关资源，其权利归原作者或原项目所有，并应遵循各自对应的开源许可证与使用约束。

## 鸣谢

本项目在研究、实现与工程整理过程中，参考并受益于以下开源项目：

- [bytedance/UI-TARS-desktop](https://github.com/bytedance/UI-TARS-desktop)

对该项目及其贡献者表示感谢。
