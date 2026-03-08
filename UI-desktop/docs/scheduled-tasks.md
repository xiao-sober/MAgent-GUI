# 定时任务与延时执行

本文说明 MAGENT Desktop 当前版本中“定时任务 / 延时执行”能力的使用方式、实现结构、状态流转与已知边界。

## 1. 功能概览

当前版本已经支持把一部分自然语言指令识别为“延时执行任务”，例如：

- `一分钟后帮我打开浏览器`
- `两小时后打开 GitHub`
- `in 2 hours open github`
- `30 分钟后搜索最近的热点 GitHub 项目，并总结成一个报告`

这套能力的特点是：

- 使用相对时间表达式自动识别，不需要单独进入“定时任务模式”
- 任务由 Electron Main 进程统一调度，不依赖 Renderer 页面里的 `setTimeout`
- 调度信息会持久化保存到本地 `electron-store`
- 应用重启后会恢复未完成任务
- 当前会话页可以查看、刷新、取消该会话下的任务
- 侧边栏会显示各会话的活跃定时任务数量
- 任务开始执行、完成、失败时，前端会有轻量提示

## 2. 用户侧行为

### 2.1 创建任务

当输入内容命中相对时间表达式时，前端不会立刻执行，而是会：

1. 解析出“延时部分”和“真正要执行的任务内容”
2. 调用主进程 `scheduleAgentRun`
3. 在聊天区插入一条结构化确认消息
4. 在“定时任务”面板中显示该任务

例如：

```text
一分钟后帮我打开浏览器
```

会被拆成：

- 调度时间：1 分钟后
- 实际执行内容：`帮我打开浏览器`

### 2.2 查看任务

当前会话页右侧新增了“定时任务”标签页，支持：

- 查看任务状态
- 查看计划执行时间、开始时间、结束时间
- 查看原始指令与实际执行内容
- 查看失败原因
- 刷新任务列表
- 取消尚未执行的任务

侧边栏历史会话列表中，如果某个会话还有活跃任务，也会显示数量标记。

### 2.3 状态定义

当前任务状态包括：

- `pending`：待执行
- `running`：执行中
- `needs_user`：执行到需要用户继续处理的阶段
- `completed`：执行完成
- `failed`：执行失败
- `canceled`：已取消

说明：

- 只有 `pending` 状态支持取消
- `running` / `needs_user` 会被视为活跃任务

## 3. 报告类任务的联动

如果定时任务本身要求“总结成报告 / 输出总结 / summary / report”，系统会在真正执行时自动补充结构化输出要求。

例如：

```text
两小时后搜索最近的热点 GitHub 项目，并总结成一个报告
```

在实际运行阶段会变成两部分能力叠加：

- 延时执行：两小时后开始
- 结构化报告：最终通过 `finished(content='...')` 返回 Markdown 报告，而不是一段普通对话文本

这部分逻辑由指令规划层统一处理，因此无论是立即执行还是定时执行，报告输出规范是一致的。

## 4. 实现结构

### 4.1 解析层

共享解析逻辑位于：

- `packages/ui-tars/shared/src/utils/task-planning.ts`

职责：

- 识别相对时间表达式
- 提取 `delayMs`
- 生成 `executeAtMs`
- 去掉调度短语，保留真正执行内容
- 判断任务是否有结构化报告意图

### 4.2 主进程调度层

核心服务位于：

- `backend/src/main/services/scheduledAgentTaskService.ts`

职责：

- 创建任务
- 持久化任务
- 恢复未完成任务
- 启动定时器
- 到点后执行任务
- 在主进程繁忙时自动重试

任务持久化使用：

- `electron-store`
- store 名称：`magent.scheduled-tasks`

### 4.3 执行层

为了复用“立即执行”和“定时执行”的主链路，执行入口被抽到了：

- `backend/src/main/services/agentExecution.ts`

这样：

- 手动点击执行
- 定时器到点触发执行

都会走同一套运行逻辑，包括：

- 初始化主进程状态
- 启动 records / knowledge-base live run
- 调用 `runAgent`
- 结束 run 并落库

### 4.4 IPC 接口

主进程开放了以下接口：

- `scheduleAgentRun`
- `listScheduledAgentRuns`
- `cancelScheduledAgentRun`

定义位于：

- `backend/src/main/ipcRoutes/agent.ts`

### 4.5 前端同步层

前端新增了两层配套能力：

- `frontend/src/components/ScheduledTaskSync.tsx`
  - 负责轮询任务状态
  - 负责全局提示
  - 负责在任务状态变化后刷新会话/消息缓存
- `frontend/src/components/ScheduledTasksPanel/`
  - 负责当前会话任务列表展示与取消操作

## 5. 关键执行流程

```text
用户输入“1 分钟后打开浏览器”
  -> 前端识别为定时任务
  -> 调用 scheduleAgentRun
  -> 主进程持久化任务并启动 timer
  -> 聊天区显示“已安排延时执行”
  -> 到点后主进程检查是否空闲
     -> 若忙：10 秒后重试
     -> 若空闲：开始执行
  -> 执行时复用 runAgent 主链路
  -> 前端轮询到状态变化，刷新列表/提示/会话缓存
```

如果应用在任务到点前被关闭：

- 任务不会在系统后台常驻执行
- 但任务信息仍然保存在本地
- 下次应用启动时，主进程会恢复 `pending` 任务
- 如果执行时间已经过去，则会在应用重新启动后尽快补跑

## 6. 会话隔离与状态同步

这次更新除了“能调度任务”，还补了一层关键隔离：

- 主进程状态新增 `activeSessionId`
- 前端只会把主进程当前消息同步到对应会话
- 切换会话时，如果后台有其他会话正在执行，不会错误清空主进程运行状态
- 当前页面只显示自己会话对应的运行中状态、错误状态、CALL_USER 状态

这一层的目标是避免：

- 后台任务执行时串会话
- 切换页面导致任务状态被清掉
- 另一个会话的运行状态污染当前输入框和消息区

## 7. 已知边界

当前版本有以下边界：

- 只支持相对时间表达式，不支持 cron / 每天 / 每周等周期任务
- 当前以“应用内持久化调度”为目标，不是系统级计划任务
- 如果应用完全退出，任务会等到下次启动后再恢复
- 取消仅支持 `pending` 任务
- 前端任务状态同步采用轮询方式
  - 默认轮询间隔：10 秒
  - 窗口重新聚焦或重新可见时会主动刷新
- 目前没有单独的“全局任务中心”页面，主要入口仍是当前会话页与侧边栏提示

## 8. 调试与验证

推荐验证命令：

```bash
cd UI-desktop
pnpm --filter magent-desktop run typecheck:web
pnpm --filter magent-desktop run typecheck:node

cd backend
pnpm exec vitest run src/main/services/instructionPlanner.test.ts src/main/services/scheduledAgentTaskService.test.ts --config src/main/vitest.config.mts

cd ..
pnpm exec vitest run packages/ui-tars/shared/src/utils/task-planning.test.ts --config vitest.config.mts
```

推荐手工验证场景：

1. `一分钟后帮我打开浏览器`
2. `两分钟后搜索最近的热点 GitHub 项目，并总结成一个报告`
3. 创建任务后切换到其他会话，确认侧边栏计数正常
4. 回到原会话，在“定时任务”标签页确认状态变化
5. 在任务仍为 `pending` 时点击取消

## 9. 相关代码入口

- 调度解析：`packages/ui-tars/shared/src/utils/task-planning.ts`
- 指令规划：`backend/src/main/services/instructionPlanner.ts`
- 主进程调度：`backend/src/main/services/scheduledAgentTaskService.ts`
- 执行入口：`backend/src/main/services/agentExecution.ts`
- IPC：`backend/src/main/ipcRoutes/agent.ts`
- 前端执行入口：`frontend/src/hooks/useRunAgent.ts`
- 前端任务同步：`frontend/src/components/ScheduledTaskSync.tsx`
- 前端任务面板：`frontend/src/components/ScheduledTasksPanel/index.tsx`
- 会话隔离：`backend/src/main/store/types.ts`、`frontend/src/store/session.ts`
