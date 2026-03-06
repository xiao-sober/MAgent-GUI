# MySQL 操作记录（架构与表结构说明）

本项目支持将「控制电脑/浏览器」的运行过程按 **Session -> Run -> Message/Action/Artifact** 的层级结构存入本地自建 MySQL，并将截图/SoM 图片 **落磁盘**（MySQL 仅保存相对路径），用于后续统计、回放、知识库构建与历史记录展示。

从当前版本开始，`MySQL + artifactRoot` 也是桌面端历史记录与 KB 回放的**结构化主数据源**；前端 `IndexedDB` 仍然保留，但主要承担**本地缓存 / 回退层 / 旧数据迁移源**的职责。

> 表结构的真实建表语句与迁移版本见：`UI-desktop/backend/src/main/services/records/mysqlSchema.ts`

## 1. 启用与配置（`.env`）

在 `UI-desktop/.env` 中配置以下环境变量后重启应用即可启用（示例见 `UI-desktop/.env.example`）：

```bash
MAGENT_MYSQL_HOST=127.0.0.1
MAGENT_MYSQL_PORT=3306
MAGENT_MYSQL_USER=root
MAGENT_MYSQL_PASSWORD=your_password
MAGENT_MYSQL_DATABASE=magent
MAGENT_MYSQL_CONNECTION_LIMIT=10

# 图片/工件落盘根目录（MySQL 只存相对路径）
MAGENT_ARTIFACT_ROOT=E:\\MySQL\\magent_artifacts
```

- `MAGENT_ARTIFACT_ROOT` 可以设置到 `E:\MySQL\...`；只要当前用户对该目录有写权限即可。
- 若不配置 `MAGENT_ARTIFACT_ROOT`，默认写入 `app.getPath('userData')/magent_artifacts`。

## 2. 当前角色与数据流

当前建议按下面的边界理解这套实现：

- `MySQL`：`session / run / message / action / artifact` 的结构化真源。
- `artifactRoot`：截图、SoM 等二进制文件真源。
- 前端历史记录：优先从 records 读侧读取，再回写到本地 `IndexedDB` 作为 cache。
- `IndexedDB`：本地缓存、离线回退、旧历史迁移源；不再是唯一历史真源。
- `Knowledge Base`：从 records 投影出可检索 step 文档，再写入 `kb.sqlite + hnsw`。

典型数据流如下：

```text
/local + 侧边栏历史
  -> records 读侧
     -> MySQL + artifactRoot
  -> 成功后回写 IndexedDB cache

Agent live run
  -> records 写侧
     -> MySQL + artifactRoot
  -> KB 共享同一个 run_id / run_seq
     -> raw/...（物化文件视图）
     -> kb.sqlite + hnsw

KB 搜索命中 / 回放 / Open Session
  -> recordsGetKnowledgeBaseRun
     -> MySQL + artifactRoot
```

## 3. 前端历史与 IndexedDB 的当前含义

前端仍保留两套本地 store：

- Session：DB `magent_db` / store `sessions`（见 `UI-desktop/frontend/src/db/session.ts`）
- Chat：DB `magent_db_chat` / store `chats`（见 `UI-desktop/frontend/src/db/chat.ts`）

但当前版本中，它们的含义已经变化：

- `/local` 页面和侧边栏历史会优先调用 records 读侧：
  - `recordsListSessions`
  - `recordsGetSession`
  - `recordsGetSessionMessages`
- 读取成功后会把远端结果写回 `IndexedDB`，作为本地缓存。
- 若 MySQL/records 当前不可用，则前端会回退到本地 `IndexedDB` 数据。
- 新建、更新、清空、删除 session 时，前端会同时尝试调用 records 写侧与本地 cache。

设置页里的“迁移本地历史到 MySQL”仍然保留，用于把旧版只存在 `IndexedDB` 的历史导入到 MySQL；该迁移是**一次性补齐旧数据**，不是当前主链路。

## 4. 与知识库（KB）的关系

当前版本中，records 与知识库已经打通：

- live run 时，KB 与 records 共享同一个 `run_id / run_seq`。
- KB `raw/.../conversations.jsonl` 与 `steps.jsonl` 中，图片路径可能不是 KB 本地副本，而是形如 `records://sessions/...` 的 records artifact 引用。
- KB 搜索结果详情、回放面板与 `Open Session` 跳转都走 `recordsGetKnowledgeBaseRun`，直接读取 MySQL + artifactRoot 投影。
- 点击 `Rebuild Index` 时，如果 records 已启用，系统会先从 MySQL 物化全部 KB run，再重建 `kb.sqlite + hnsw`；不再只依赖历史遗留的 `raw/*.jsonl`。

需要注意：

- 删除 session / 清空 session run 时，records 会清理 MySQL 与 `artifactRoot` 下对应文件。
- KB 索引与 `KB_ROOT/raw` 不会按 session 删除即时逐条收缩；若需要让 KB 搜索结果立即与数据库一致，请执行一次 `Rebuild Index`。

## 5. 表关系总览

```text
magent_session 1 -- N magent_run 1 -- N magent_message 1 -- N magent_action
                     |
                     `------ N magent_artifact

magent_message.screenshot_artifact_id --> magent_artifact.artifact_id (可空)
magent_message.som_artifact_id        --> magent_artifact.artifact_id (可空)
```

核心原则：

- **每次 Send 强制生成 1 条 `magent_run`**，该次任务产生的所有消息、动作、图片都挂同一个 `run_id`。
- 图片不进库：`magent_artifact.rel_path` 存相对路径；文件真实内容在磁盘。

## 6. 表结构说明

### 6.1 `magent_schema_migrations`（内部表）

用于记录已应用的 schema 版本。

- `version`：迁移版本号（主键）
- `name`：迁移名称
- `applied_at_ms`：应用时间（Unix epoch 毫秒）

### 6.2 `magent_session`（会话）

每个会话对应前端一个 `sessionId`（如 `session_...`）。

- `session_id`：主键，前端 `sessionId`
- `name`：会话名称（TEXT；通常等于最新一次指令文本）
- `operator`：操作类型（如 `Local Computer Operator` / `Local Browser Operator`）
- `meta_json`：会话元信息（JSON，通常包含 `restUserData`、自定义字段等）
- `created_at_ms` / `updated_at_ms`：创建/更新时间（毫秒）

索引：

- `idx_session_updated (updated_at_ms)`
- `idx_session_operator (operator)`

### 6.3 `magent_run`（强制 Run / 每次任务）

每次 Send 必须对应一条 run，用于“每次任务”的统计与回放。

- `run_id`：主键，UUID（确定性生成，便于迁移幂等）
- `session_id`：外键 -> `magent_session.session_id`
- `run_seq`：同一 session 内递增序号（1, 2, 3...）
- `source`：`live`（实时运行）/ `idb`（迁移导入）
- `source_key`：来源侧幂等键（通常是 `started_at_ms` 字符串）
- `instruction_text`：本次任务的指令文本
- `operator`：操作类型
- `settings_snapshot_json`：运行开始时设置快照（已做脱敏，不存 `vlmApiKey`）
- `rest_user_data_json`：run 结束时的 `restUserData`（可空）
- `status`：状态（`running/init/end/call_user/user_stopped/error/...`，值来自 `StatusEnum`）
- `error_json`：错误信息（可空）
- `started_at_ms` / `ended_at_ms`：开始/结束时间（毫秒）

关键唯一约束（保证可重复导入不重复）：

- `uq_run_session_seq (session_id, run_seq)`
- `uq_run_source_key (session_id, source, source_key)`

### 6.4 `magent_message`（对话消息）

按 `seq_in_run` 严格排序，所有消息都必须属于某个 `run_id`。

- `message_id`：主键，自增
- `run_id`：外键 -> `magent_run.run_id`
- `seq_in_run`：run 内序号（从 1 开始）
- `role`：`human` / `gpt`
- `value_text`：文本内容（图片占位为 `<image>`）
- `value_is_image`：是否为图片占位（`value_text === '<image>'`）
- `timing_start_ms` / `timing_end_ms` / `timing_cost_ms`：时间统计（可空）
- `screenshot_context_json`：截图上下文（含尺寸、DPR、mime 等；可空）
- `screenshot_artifact_id`：截图 artifact（可空，外键 -> `magent_artifact.artifact_id`）
- `som_artifact_id`：SoM 标注图 artifact（可空，外键 -> `magent_artifact.artifact_id`）
- `raw_json`：原始 Conversation（已去除 base64 大字段，避免 MySQL 膨胀；可空）
- `created_at_ms`：创建时间（毫秒）

唯一约束：

- `uq_msg_run_seq (run_id, seq_in_run)`

### 6.5 `magent_action`（模型解析出的动作步骤）

每条 `gpt` 消息可解析出多步 action（`step_index` 对应数组下标）。

- `action_id`：主键，自增
- `message_id`：外键 -> `magent_message.message_id`
- `step_index`：消息内动作序号（0, 1, 2...）
- `action_type`：动作类型（如 `click/type/drag/wait/call_user/finished` 等；写入前按列长度截断避免失败）
- `thought` / `reflection`：文本（可空）
- `action_inputs_json`：动作输入（JSON，可空）
- `content_text`：常用字段冗余（通常来自 `action_inputs.content`，可空）
- `start_box` / `end_box` / `key_str` / `direction`：常用字段冗余（可空；`direction` 写入前按列长度截断避免失败）
- `created_at_ms`：创建时间（毫秒）

唯一约束：

- `uq_action_msg_step (message_id, step_index)`

### 6.6 `magent_artifact`（磁盘工件：截图 / SoM）

只保存元数据与**相对路径**，实际文件在 `MAGENT_ARTIFACT_ROOT` 下。

- `artifact_id`：主键，UUID（确定性生成，便于幂等）
- `run_id`：外键 -> `magent_run.run_id`
- `seq_in_run`：对应的消息序号（同 `magent_message.seq_in_run`）
- `kind`：`screenshot` / `som`
- `mime`：`image/jpeg` / `image/png` / ...（写入前按列长度截断避免失败）
- `rel_path`：相对路径（例如 `sessions/<sessionId>/runs/<runSeq>-<runId>/screenshot/<seq>-<artifactId>.jpg`）
- `size_bytes`：文件大小
- `sha256`：文件哈希（`BINARY(32)`，可空）
- `width` / `height` / `scale_factor`：图片元信息（可空）
- `created_at_ms`：创建时间（毫秒）

唯一约束：

- `uq_artifact_run_kind_seq (run_id, kind, seq_in_run)`

## 7. 图片落盘规则（路径与恢复）

落盘根目录：

- 自定义：`MAGENT_ARTIFACT_ROOT`
- 默认：`{userData}/magent_artifacts`

文件相对路径规则（简化表达）：

```text
sessions/<sessionId>/runs/<runSeq>-<runId>/<kind>/<seqInRun>-<artifactId>.<ext>
```

MySQL 只存 `rel_path`；绝对路径 = `artifactRoot + rel_path`。

> 备份 / 迁移时务必同时备份 **MySQL 数据库** 与 **artifactRoot 文件夹**，否则回放与 KB 图片解析都会找不到截图文件。

## 8. 迁移（IndexedDB -> MySQL）与幂等保证

迁移策略（前端 Settings 页触发）：

1. 读取 IndexedDB session + chat messages；
2. 按“human 且非 `<image>`”的消息作为 run 边界切分；
3. 以 `runStartedAtMs` 作为 `source_key`，写入 `magent_run(source='idb', source_key=runStartedAtMs)`；
4. 按 chunk 分批导入消息，避免 IPC payload 过大；
5. 最后一批 `finalize=true` 时更新 run 的 `status/ended_at_ms`。

可重复执行不重复的关键点：

- `magent_run`：`UNIQUE(session_id, source, source_key)` + 确定性 `run_id`
- `magent_message`：`UNIQUE(run_id, seq_in_run)`（导入时固定 seq）
- `magent_action`：`UNIQUE(message_id, step_index)`
- `magent_artifact`：`UNIQUE(run_id, kind, seq_in_run)` + 确定性 `artifact_id`

## 9. 常用查询示例

按时间查看最近 runs：

```sql
SELECT session_id, run_seq, run_id, status, started_at_ms, ended_at_ms
FROM magent_run
ORDER BY started_at_ms DESC
LIMIT 50;
```

统计每天 run 数：

```sql
SELECT
  FROM_UNIXTIME(started_at_ms / 1000, '%Y-%m-%d') AS day,
  COUNT(*) AS runs
FROM magent_run
GROUP BY day
ORDER BY day DESC;
```

回放某个 run 的消息与动作（按序）：

```sql
SELECT
  m.seq_in_run,
  m.role,
  m.value_text,
  a.step_index,
  a.action_type,
  a.action_inputs_json
FROM magent_message m
LEFT JOIN magent_action a ON a.message_id = m.message_id
WHERE m.run_id = ?
ORDER BY m.seq_in_run ASC, a.step_index ASC;
```
