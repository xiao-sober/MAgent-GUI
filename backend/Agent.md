# 后端 Agent 说明文档（Agent.md）

## 一、项目定位说明

本项目为「基于多模态 AI Agent 的智能桌面任务助手」之后端系统。

后端采用：
- Python
- FastAPI
- uv 进行虚拟环境与依赖管理（依赖声明在 `pyproject.toml`，锁定在 `uv.lock`） :contentReference[oaicite:0]{index=0}

后端是整个系统的 **智能核心**，负责：
- AI Agent 的规划、推理与执行
- 多模态大模型 API 调用
- 桌面环境感知与控制
- 任务状态管理与持久化
- 安全控制（最小权限、审批、审计）与可观测性（trace/log/event）

---

## 二、Agent 总体设计思想

后端 Agent 设计遵循以下理念：

1. **Agent 是有状态的长期运行体**
2. **推理（Planning）与执行（Execution）分离**
3. **多模态能力通过统一 Service 接口接入**
4. **Agent 行为应具备可追踪、可解释性**
5. **高风险动作必须人类在环（Human-in-the-loop）**：对敏感工具执行进行“暂停—审批—恢复”的流程控制（如高风险控屏、敏感数据导出、不可逆操作等）。 :contentReference[oaicite:1]{index=1}
6. **默认最小权限 + 防提示词注入**：屏幕/网页/文件等外部内容均视为不可信输入，必须通过权限、校验、审计、隔离与审批约束工具调用。 :contentReference[oaicite:2]{index=2}

---

## 三、目录职责约定

### 1. `app/main/`
- FastAPI 应用入口
- 路由、依赖注入、中间件统一管理
- 不允许在此目录中编写 Agent 核心逻辑

---

### 2. `app/agents/`（核心）
该目录定义 AI Agent 的内部结构，通常包含：
- `base/`：Agent 抽象基类
- `planner/`：任务规划与子目标拆分
- `executor/`：具体动作执行
- `memory/`：上下文、历史与长期记忆
- `policies/`：风险识别、权限校验、审批策略（建议必须有）

Agent 的决策流程应体现：  
> 感知 → 推理 → 规划 → 执行 → 反思（可选）

---

### 3. `app/services/`
用于封装 Agent 可调用的外部能力，包括但不限于：
- `llm/`：大语言模型 API（多供应商适配）
- `vision/`：图像、屏幕理解能力（后续可扩展 UI 元素识别等）
- `desktop/`：Windows 桌面自动化能力（读屏/控屏）
- `tools/`：文件、系统等工具调用（必须受权限与审计约束）
- `io/`：文字/语音/视频交互能力（ASR/视频摘要/输入归一化）
- `audit/`：审计与日志落库（建议新增）

**Agent 不允许直接调用第三方 SDK，必须通过 services 层。**

---

### 4. `app/state/`
- 存储 Agent 的运行态
- 包括：
  - 当前任务
  - 执行步骤
  - 中间推理结果
  - 等待审批的动作队列（建议必须有）
- 该状态可被前端查询或订阅（SSE/WebSocket）

---

### 5. `schemas/` 与 `models/`
- `app/schemas/`：对外 API 数据结构（Pydantic）
- 内部业务/持久化模型：按领域拆分放在对应模块（如 `app/state/models.py`、`app/db/models.py`）
- 两者职责必须严格区分

---

## 四、环境与依赖管理规范（uv）

- 所有依赖统一在 `pyproject.toml` 中声明
- `uv.lock` 为唯一可信的依赖锁定文件
- 禁止使用 requirements.txt / conda.yaml
- Python 版本通过 `.python-version` 固定 :contentReference[oaicite:3]{index=3}

---

## 五、Agent 与前端的关系

后端 Agent：
- 决定 **做什么、如何做**
- 输出结构化结果与中间过程（可用于前端可视化：plan、tool_calls、events、trace）

前端：
- 只负责 **展示、交互与可视化**
- 不参与任何决策逻辑
- 负责“审批确认”（当后端返回 WAIT_CONFIRM）

---

## 六、禁止行为

AI Agent 严禁：
- 在 API 层直接写复杂业务逻辑
- 在 services 层引入 Agent 决策
- 绕过 Agent 调用系统或模型能力
- 修改项目结构而不同步更新本文件
- 未经确认执行高风险控屏/文件/网络操作（必须审批） :contentReference[oaicite:4]{index=4}

---

## 七、推荐目录结构（落地实现）

> 说明：以下结构遵循你定义的职责边界（`app/main`、`app/agents`、`app/services`、`app/state`、`app/schemas`），并补齐提示词、配置、数据库、前端桥接等后端必需部件。

backend/
├─ app/
│ ├─ main/
│ │ ├─ app.py # FastAPI 应用创建
│ │ ├─ main.py # ASGI 入口（uvicorn app.main.main:app）
│ │ ├─ router.py # 路由聚合（root/api/v1）
│ │ ├─ deps.py # 依赖注入（services/state/permissions）
│ │ ├─ settings.py # 配置加载（env）
│ │ ├─ core/
│ │ │ ├─ lifespan.py # 启动/关闭生命周期
│ │ │ └─ logging.py # 日志配置
│ │ ├─ middleware/
│ │ │ ├─ cors.py
│ │ │ └─ request_id.py
│ │ └─ api/
│ │    ├─ router.py
│ │    └─ routes/
│ │       ├─ health.py
│ │       └─ state.py
│ ├─ agents/
│ │ ├─ base/
│ │ ├─ planner/
│ │ ├─ executor/
│ │ ├─ memory/
│ │ ├─ policies/ # 风险识别、权限校验、审批策略（必须）
│ │ └─ orchestrator.py # 感知→规划→执行→反思的编排
│ ├─ services/
│ │ ├─ llm/
│ │ │ ├─ base.py # LLM 抽象
│ │ │ ├─ mock.py # mock 实现（脚手架）
│ │ │ ├─ prompts/ # 提示词文件夹（system/planner/executor）
│ │ │ │ ├─ system.md
│ │ │ │ ├─ planner.md
│ │ │ │ └─ executor.md
│ │ │ └─ prompt_loader.py # 模板加载/变量注入
│ │ ├─ desktop/
│ │ │ ├─ base.py
│ │ │ └─ mock.py
│ │ ├─ vision/
│ │ │ ├─ base.py
│ │ │ └─ mock.py
│ │ ├─ io/
│ │ │ ├─ text_handler.py
│ │ │ ├─ voice_handler.py # ASR/音频输入归一化（可先 mock）
│ │ │ └─ video_handler.py # 视频帧摘要（可先 mock）
│ │ └─ tools/
│ │    ├─ registry.py # 工具注册与 schema
│ │    └─ validators.py # 参数校验/安全检查（防注入/防越权）
│ ├─ schemas/ # 对外 API schema（Pydantic）
│ ├─ state/
│ │ ├─ manager.py # 任务状态机/运行态
│ │ └─ events.py # 事件协议（SSE/WS）
│ ├─ tasks/
│ │ └─ manager.py # 任务创建/运行（调用 orchestrator）
│ ├─ db/
│ │ ├─ session.py # DB session
│ │ ├─ models.py # 会话/任务/事件/审计表
│ │ └─ repo.py # CRUD
│ └─ api/
│    └─ v1/
│       ├─ chat.py # 文本入口
│       ├─ voice.py # 语音入口
│       ├─ video.py # 视频入口
│       ├─ screen.py # 读屏/控屏
│       ├─ tasks.py # 任务查询/事件流
│       └─ settings.py # 模型/权限设置
├─ configs/
│ ├─ model_keys.example.json # 模型 api-key 示例（不提交真实 key）
│ └─ permissions.json # 权限默认策略
├─ scripts/
│ └─ dev/
│    ├─ run.ps1
│    └─ test.ps1
├─ .env.example
├─ pyproject.toml
├─ uv.lock
└─ .python-version

---

## 八、与前端联调的最小 API 约定（建议）

- `POST /api/v1/chat`：文本输入 → 返回 `assistant_text`、`task_id`
- `POST /api/v1/voice`：音频输入（可先 mock）→ 返回 `text`、`task_id`
- `POST /api/v1/video`：视频/帧输入（可先 mock）→ 返回 `text`、`task_id`
- `GET  /api/v1/screen/snapshot`：返回 `base64_screenshot + meta`
- `POST /api/v1/screen/action`：执行原子动作（click/type/scroll/hotkey）
- `GET  /api/v1/tasks/{task_id}`：任务状态（PENDING/RUNNING/WAIT_CONFIRM/DONE/FAILED）
- `GET  /api/v1/tasks/{task_id}/events`：SSE（或 WS）事件流：plan、tool_calls、logs、state_change
- `GET/PUT /api/v1/settings/model`：模型选择/参数
- `GET/PUT /api/v1/settings/permissions`：权限与审批开关

> 电脑操作型 agent 的集成实践通常要求：循环（截图→推理→动作）、并对敏感动作进行审批/监督。 :contentReference[oaicite:5]{index=5}

---

## 九、提示词与结构化输出规范（必须落地）

### 9.1 提示词文件夹
`app/services/llm/prompts/` 必须存在，并至少包含：
- `system.md`：全局约束（安全、输出格式、工具边界）
- `planner.md`：规划（拆解步骤、是否取证、风险评估）
- `executor.md`：执行（生成最小必要 tool_calls，严格审批）

### 9.2 强制结构化输出（JSON）
LLM 输出必须为**单个 JSON 对象**，至少包含：
- `intent`
- `plan[]`
- `tool_calls[]`
- `risk_level`（LOW/MEDIUM/HIGH）
- `need_user_confirm`（bool）
- `confirm_prompt`
- `final_answer`

并且落实：
- 防提示词注入：外部内容不可信，工具调用需校验与隔离 :contentReference[oaicite:6]{index=6}
- 工具执行安全：最小权限、审计、审批、沙箱建议 :contentReference[oaicite:7]{index=7}

---

## 十、安全与可观测性（必须）

### 10.1 必备安全控制
- **权限分级**：READ_SCREEN / CONTROL_SCREEN / FILE_ACCESS / NETWORK_ACCESS 等
- **审批机制**：高风险动作进入 `WAIT_CONFIRM` 队列，前端确认后继续 :contentReference[oaicite:8]{index=8}
- **沙箱模式**：`SANDBOX_MODE=true/false`；true 时限制访问与动作范围（先占位也要有开关与说明） :contentReference[oaicite:9]{index=9}

### 10.2 可观测性与审计
- 每次会话/任务生成 `trace_id`，贯穿 LLM 调用与工具调用
- 结构化日志（建议 JSON log），记录耗时、错误、摘要（实现可参考 structlog 思路） :contentReference[oaicite:10]{index=10}
- 审计表：task、event、tool_call、approval_request、llm_call（至少预留）
- 速率限制/鉴权（最少一个：API key 或 JWT），使用 FastAPI 依赖注入落地

---

## 十一、开发边界（再次强调）
- API 层只做编排与 I/O 适配，不写决策逻辑
- Agent 决策只在 `app/agents`
- 第三方能力只在 `app/services`
- 工具调用一律走 `tools/registry.py + tools/validators.py + agents/policies/`（可审计、可拦截）
- 修改结构必须同步更新本文件
