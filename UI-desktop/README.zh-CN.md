# MAGENT Desktop

MAGENT Desktop 是一个 **本地优先（local-first）** 的多模态 AI Agent 桌面 GUI：通过自然语言驱动一个「看得见屏幕、会点会打字」的 Agent，来控制你的 **本地电脑** 与 **本地浏览器**。

本分支的目标是：**只保留本地控制能力**（不包含任何“远程电脑/远程浏览器”资源与控制链路）。

## 你能用它做什么

- **Computer Operator（本地电脑）**：截图 → 推理 → 键盘/鼠标执行（基于 `nut.js`）
- **Browser Operator（本地浏览器）**：驱动本机 Chrome/Edge 做网页任务（基于本地浏览器自动化）
- **运行过程可视化**：消息流、截图画廊、动作标注（Screen Marker）
- **控制与中断**：开始/停止/暂停/继续（AbortController + Agent 生命周期管理）
- **配置系统**：VLM 端点/模型、循环参数、Preset（electron-store + 导入/更新）

## 运行截图/操作指引

快速上手请看：`docs/quick-start.md`。

设置说明请看：`docs/setting.md`、`docs/preset.md`。

## 开发与启动（从源码运行）

### 环境要求

- Node.js `>= 20`
- pnpm `>= 9`
- Windows / macOS（目前本项目主要围绕这两者工作流）
- **浏览器（Browser Operator 必需）**：建议安装 Chrome/Edge
- 建议单屏（多屏可能降低坐标稳定性）

### 安装依赖

```bash
cd UI-desktop
pnpm i
```

### 一键启动（同时启动“后端+前端”）

> 这里的“后端”指 Electron **Main/Preload**，“前端”指 Electron 的 **Renderer（React）**。

```bash
cd UI-desktop
pnpm dev:magent
```

启动后：修改 `frontend/src/**` 会走前端 HMR；修改 `backend/src/main/**`、`backend/src/preload/**` 需要启用主进程 watch（见下）。

### 主进程/Preload 联动重载（开发更顺手：后端代码改了自动重启，不用手动关开应用。）

```bash
cd UI-desktop
pnpm --filter magent-desktop dev:w
```

### 调试模式（打开 sourcemap + 9222 端口：打开开发者工具，方便找bug）

```bash
cd UI-desktop
pnpm --filter magent-desktop debug
```

### 类型检查（检查TypeScript代码有没有类型错误，不运行只检查。）

```bash
cd UI-desktop
pnpm --filter magent-desktop typecheck
```

### 打包构建（生成安装包/可分发产物：把开发中的代码编译成用户可以安装的软件包。）

```bash
cd UI-desktop
pnpm --filter magent-desktop build
```

> 产物通常输出到 `UI-desktop/backend/out/**`（Electron Forge）以及 `UI-desktop/backend/dist/**`（构建中间产物）。

## 配置 VLM（模型端点）

MAGENT Desktop 需要一个可访问的 VLM（Vision-Language Model）推理端点。你可以使用本地部署或云端部署，只要它提供 OpenAI 兼容接口即可。

推荐方式：在应用内 **Settings → VLM Settings** 配置：

- `VLM Base URL`
- `VLM API KEY`
- `VLM Model Name`
- 以及循环参数（`maxLoopCount` / `loopIntervalInMs` 等）

也可以通过环境变量设置默认值（首次启动会作为默认配置来源之一）：

- 参考：`UI-desktop/.env.example`
- 读取逻辑：`backend/src/main/env.ts`

## 权限与系统要求（必须看）

- macOS：需要授予 **Screen Recording** 与 **Accessibility** 权限，否则无法截图/控制鼠标键盘  
  - 相关逻辑：`backend/src/main/utils/systemPermissions.ts`
- Browser Operator：依赖本机浏览器可用性检查  
  - 检查逻辑：`backend/src/main/services/browserCheck.ts`

## 运行流程（从 UI 到“控制设备”）

1. 前端页面输入指令（`frontend/src/pages/local/index.tsx`）
2. 前端通过 IPC Client 调用后端路由（`frontend/src/api.ts` → `backend/src/main/ipcRoutes/**`）
3. 后端创建并运行 GUIAgent（`backend/src/main/ipcRoutes/agent.ts` → `backend/src/main/services/runAgent.ts`）
4. GUIAgent 按循环执行：截图 → 调用 VLM → 解析动作 → 调用 Operator 执行（Computer/Browser）
5. 后端把每步对话、截图、解析结果写入主进程 Store，并推送给前端可视化  
   - Store：`backend/src/main/store/**`  
   - Bridge：`backend/src/preload/index.ts`（`zustandBridge`）  
   - 前端订阅：`frontend/src/hooks/useStore.ts`
6. 用户可随时 Stop/Pause/Resume  
   - 路由：`backend/src/main/ipcRoutes/agent.ts`（`stopRun/pauseRun/resumeRun`）

## 目录结构（精确到关键目录/文件）

下面以“能跑 MAGENT Desktop 的最小核心”为主线来解释。其余如 `multimodal/`、`infra/` 等属于上游仓库遗留/扩展模块，不影响 desktop 主流程。

### 顶层目录

```text
UI-desktop/
├─ backend/                 # Electron Main + Preload（桌面端“后端”）
├─ frontend/                # React UI（桌面端“前端/渲染进程”）
├─ packages/                # 运行与 SDK/Operator/IPC 等核心依赖
├─ docs/                    # 本项目文档（quick-start/setting/preset/sdk 等）
├─ scripts/                 # 仓库脚本（发布/工具等）
├─ patches/                 # pnpm patch-package 补丁（如有）
├─ examples/                # 示例（不影响 desktop 运行）
├─ images/                  # 文档/站点可能用到的资源
├─ multimodal/              # 上游多模态相关工程（非 desktop 必需）
├─ infra/                   # 基础设施/工具链（非 desktop 必需）
├─ rfcs/                    # 设计提案（非 desktop 必需）
├─ pnpm-workspace.yaml      # Workspace 定义（本分支只纳入 backend/frontend/packages）
├─ turbo.json               # Turbo 任务编排（`pnpm dev:magent` 入口）
└─ package.json             # 根脚本（`dev:magent` 等）
```

### `backend/`（Electron Main/Preload）

运行入口与关键职责：

- `backend/src/main/main.ts`：应用主入口（创建主窗口/托盘、注册 IPC、权限检查、浏览器可用性检查等）
- `backend/src/preload/index.ts`：Preload，向 renderer 暴露安全 API（`window.electron` / `window.zustandBridge`）
- `backend/electron.vite.config.ts`：构建配置（把 renderer root 指向 `../frontend`）
- `backend/forge.config.ts`、`backend/electron-builder.yml`：打包与发布配置
- `backend/resources/`：图标、静态资源、主页展示图片等（Electron 打包资源）

核心模块目录：

- `backend/src/main/ipcRoutes/`：IPC 路由定义（供 `frontend/src/api.ts` 调用）  
  - `agent.ts`：Run/Pause/Resume/Stop、写入指令与消息等  
  - `screen.ts` / `window.ts` / `permission.ts`：截图、窗口、权限相关能力  
  - `setting.ts`：与设置系统相关的 IPC（部分设置也通过 `ipcMain.handle` 提供）
- `backend/src/main/services/`：业务服务层  
  - `runAgent.ts`：组装 `GUIAgent` + 选择 Operator + onData 可视化回传  
  - `browserCheck.ts`：检查本机浏览器是否可用  
  - `settings.ts`：`setting:get/update/importPreset...` 等 handler
- `backend/src/main/agent/`：Computer Operator 的 Electron 封装（截图与输入执行）
- `backend/src/main/store/`：主进程 Store（状态、设置类型、校验、默认值）
- `backend/src/main/window/`：窗口管理与屏幕标注（Screen Marker）
- `backend/src/main/utils/`：权限、屏幕尺寸、图像标注、状态清理等工具函数

### `frontend/`（Renderer / React UI）

运行入口与关键职责：

- `frontend/index.html`：渲染进程入口 HTML
- `frontend/src/main.tsx`：React 入口（挂载 App、全局样式等）
- `frontend/src/api.ts`：IPC Client（基于 `@ui-tars/electron-ipc`，类型来自 `backend/src/main/ipcRoutes`）

核心目录：

- `frontend/src/pages/`：页面级路由  
  - `home/`：选择 Operator/进入会话  
  - `local/`：本地运行页（消息流、截图、控制按钮、历史会话等）  
  - `settings/`：设置页（VLM、Preset、通用设置等）
- `frontend/src/components/`：组件库  
  - `ChatInput/`：输入框、Operator 选择、VLM 提示等  
  - `RunMessages/`：消息流渲染、分享、清空历史等  
  - `ImageGallery/`：截图画廊  
  - `Settings/`：设置面板与分类项  
  - `SideBar/`：侧边栏、历史会话、分享入口
- `frontend/src/hooks/`：与 IPC/Store/权限/录屏等相关的 hooks  
  - `useStore.ts`：订阅主进程 Zustand Store（通过 `window.zustandBridge`）  
  - `useRunAgent.ts`：触发 run/stop 的封装  
  - `usePermissions.ts`：权限拉取与缓存
- `frontend/src/db/`：IndexedDB 本地存储（会话/聊天记录）
- `frontend/src/store/`：前端局部状态（如 session 管理）
- `frontend/src/styles/`：全局样式（Tailwind 等）
- `frontend/src/typings/`：类型声明（包含 preload 暴露的全局类型）

### `packages/`（底层能力与共享库）

MAGENT Desktop 仍然复用上游的 `@ui-tars/*` 包名（短期内不影响功能，但你会在代码里看到很多 `ui-tars` 字样）。与 desktop 强相关的包通常包括：

- `packages/ui-tars/sdk/`：`GUIAgent` 核心（循环、截图、模型调用、动作执行、onData 回传等）
- `packages/ui-tars/operators/`：Operator 实现（Computer/Browser）
- `packages/ui-tars/electron-ipc/`：类型安全的 IPC（`backend/src/main/ipcRoutes` ⇄ `frontend/src/api.ts`）
- `packages/ui-tars/shared/`：共享类型、常量、工具函数
- `packages/ui-tars/action-parser/`：把模型输出解析成可执行动作

> 说明：本分支已在 desktop 层面移除“远程电脑/远程浏览器”入口与路由，但底层包里可能仍存在 Remote 相关实现（未接入 GUI 入口）。

## 文档索引

- `docs/quick-start.md`：从源码启动与基本使用
- `docs/setting.md`：设置项说明（VLM/循环/报告等）
- `docs/preset.md`：Preset 的导入/管理
- `docs/sdk.md`：SDK（实验性）说明
- `docs/deployment.md`：模型端点部署参考（可选）

## 范围说明（远程能力）

本分支**刻意移除了**远程电脑/远程浏览器操作能力：

- 不包含任何远程资源申请/授权/代理链路
- UI 中不提供远程相关入口
- 仅保留本地 Computer/Browser Operator 与运行可视化、控制中断、配置系统等核心功能
