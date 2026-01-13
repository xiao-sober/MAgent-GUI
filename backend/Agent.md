# 后端 Agent 说明文档（Agent.md）

## 一、项目定位说明

本项目为「基于多模态 AI Agent 的智能桌面任务助手」之后端系统。

后端采用：
- Python
- FastAPI
- uv 进行虚拟环境与依赖管理

后端是整个系统的 **智能核心**，负责：
- AI Agent 的规划、推理与执行
- 多模态大模型 API 调用
- 桌面环境感知与控制
- 任务状态管理与持久化

---

## 二、Agent 总体设计思想

后端 Agent 设计遵循以下理念：

1. **Agent 是有状态的长期运行体**
2. **推理（Planning）与执行（Execution）分离**
3. **多模态能力通过统一 Service 接口接入**
4. **Agent 行为应具备可追踪、可解释性**

---

## 三、目录职责约定

### 1. app/main/

- FastAPI 应用入口
- 路由、依赖注入、中间件统一管理
- 不允许在此目录中编写 Agent 核心逻辑

---

### 2. app/agents/（核心）

该目录定义 AI Agent 的内部结构，通常包含：

- base/：Agent 抽象基类
- planner/：任务规划与子目标拆分
- executor/：具体动作执行
- memory/：上下文、历史与长期记忆

Agent 的决策流程应体现：
> 感知 → 推理 → 规划 → 执行 → 反思（可选）

---

### 3. app/services/

用于封装 Agent 可调用的外部能力，包括但不限于：

- llm/：大语言模型 API
- vision/：图像、屏幕理解能力
- tools/：文件、系统等工具调用
- desktop/：Windows 桌面自动化能力

**Agent 不允许直接调用第三方 SDK，必须通过 services 层。**

---

### 4. app/state/

- 存储 Agent 的运行态
- 包括：
  - 当前任务
  - 执行步骤
  - 中间推理结果
- 该状态可被前端查询或订阅

---

### 5. schemas / models

- schemas/：对外 API 数据结构（Pydantic）
- models/：内部业务或持久化模型
- 两者职责必须严格区分

---

## 四、环境与依赖管理规范（uv）

- 所有依赖统一在 `pyproject.toml` 中声明
- `uv.lock` 为唯一可信的依赖锁定文件
- 禁止使用 requirements.txt / conda.yaml
- Python 版本通过 `.python-version` 固定

---

## 五、Agent 与前端的关系

后端 Agent：

- 决定 **做什么、如何做**
- 输出结构化结果与中间过程

前端：

- 只负责 **展示、交互与可视化**
- 不参与任何决策逻辑

---

## 六、禁止行为

AI Agent 严禁：

- 在 API 层直接写复杂业务逻辑
- 在 services 层引入 Agent 决策
- 绕过 Agent 调用系统或模型能力
- 修改项目结构而不同步更新本文件

