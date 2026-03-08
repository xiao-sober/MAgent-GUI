# 知识库（本地多模态 KB）

该功能用于把每次 Agent 的操作过程（文本 + 截图 + 动作解析）沉淀为可检索的 step 文档，并通过 DashScope 的多模态向量模型 **`qwen3-vl-embedding`** 生成融合向量，实现“经验检索 -> 指导执行 / 边做边学”的闭环。

从当前版本开始，知识库不再被视为独立的历史主库，而是 records/MySQL 之上的**检索层**：

- `records/MySQL + artifactRoot`：运行历史与图片证据的结构化真源
- `KB_ROOT/raw`：供索引器消费的文件化投影 / 证据视图
- `kb.sqlite + hnsw/fused.bin`：检索索引

## 依赖

- Python `>= 3.10`
- `uv`（管理 `UI-desktop/.venv`）
- DashScope API Key（用于 embedding）

## 一次性安装（Python 依赖）

```bash
cd UI-desktop
uv venv
uv sync
```

## 环境变量

在 `UI-desktop/.env` 里配置（不要把真实 Key 提交到仓库）：

```bash
# DashScope
DASHSCOPE_API_KEY=sk_xxx

# Knowledge Base
KB_ROOT=E:\\KnowledgeBase
KB_AUTO_LEARN=1
KB_EMBED_MODEL=qwen3-vl-embedding
KB_EMBED_DIM=1024
```

注意：

- `qwen3-vl-embedding` **不支持 OpenAI 兼容接口**，这里是通过 Python DashScope SDK 调用。
- Windows 下如果 `E:\\KnowledgeBase` 没有写权限，请为该目录授予当前用户写权限，或把 `KB_ROOT` 改到一个可写路径（例如用户目录下）。
- 若同时启用了 records/MySQL，Python 索引器会通过 `MAGENT_RESOLVED_ARTIFACT_ROOT` 解析 `records://...` 图片引用，因此 `MAGENT_ARTIFACT_ROOT` 对当前用户也必须可读。
- 删除某个历史 session 后，KB 索引与 `KB_ROOT/raw` 不会即时逐条清理；若需要让 KB 搜索结果立即与数据库一致，请执行一次 `Rebuild Index`。

## 1. 职责边界

当前版本建议按下面的边界理解三者关系：

- 数据库（records）：负责 `session / run / message / action / artifact` 真源。
- 前端历史（`/local`、侧边栏）：负责展示与交互，优先读取 records，`IndexedDB` 仅作 cache / fallback。
- 知识库（KB）：负责“经验提炼、相似检索、回放入口”，不负责定义历史真相。

典型数据流如下：

```text
Agent live run
  -> records 写侧
     -> MySQL + artifactRoot
  -> KB 共享 run_id / run_seq
     -> raw/...（文件投影）
     -> kb.sqlite + hnsw

执行前
  -> KB search
     -> 命中相似 step
     -> 拼成经验提示块注入 prompt

KB 搜索命中
  -> recordsGetKnowledgeBaseRun
     -> 回放详情 / Open Session
```

## 2. 目录结构（`KB_ROOT`）

下面是知识库在本地磁盘上的默认目录结构（实际根目录以 `KB_ROOT` 为准）：

```text
KB_ROOT/
  kb.meta/
    schema.json                 # 知识库元信息（schema 版本、embedding 配置等）

  raw/                          # 文件化投影 / 原始证据视图
    sessions/
      <sessionId>/              # 会话目录（会做安全清洗：非法字符会被替换为 "_"）
        runs/
          <runSeq>-<runId>/     # 启用 records 时的默认命名
                                # 未启用 records 或旧数据兼容场景下也可能直接是 <runId>/
            run.json            # run 元信息（起止时间、状态、指令、operator、run_seq 等）
            conversations.jsonl # 逐条消息记录（含截图/SoM 引用、UI 上下文等）
            steps.jsonl         # 可检索的 step 文档最小单元
            screenshots/        # 仅在 KB 自己持有图片副本时写入；records 模式下可为空
              000001.jpg
              ...
            som/                # 同上；records 模式下可为空
              000001.jpg
              ...

  index/                        # 检索索引
    kb.sqlite                   # 文档元数据与倒排信息（doc_id、run_id、动作 JSON、图片引用等）
    hnsw/
      fused.bin                 # HNSW 向量索引（cosine，相似度检索）

  cache/                        # 缓存目录（预留）
  tmp/                          # 临时目录（预留）
  exports/                      # 导出目录（预留）
```

补充说明：

- `conversations.jsonl` 与 `steps.jsonl` 中的图片字段可能是：
  - `raw/...` 下的相对路径
  - 或 `records://sessions/...` 这种 records artifact 引用
- records 模式下，KB 会尽量复用 `artifactRoot` 中已有截图 / SoM，而不是再复制一份到 `KB_ROOT/raw/...`。
- `raw` 仍然保留，是因为 Python 索引器当前以它作为轻量文件契约；但当 records 已启用时，`raw` 更像是数据库投影后的物化缓存层。

## 3. 建库、重建与回放

### 3.1 实时写入

正常执行任务时：

1. 启动执行前，系统会先用当前指令检索知识库，并把相似历史片段拼接为“经验提示块”注入本次执行上下文（Guide-then-Act）。
2. 执行过程中，KB 会与 records 共享同一个 `run_id / run_seq`。
3. 运行消息与 step 文档会同步写入 `KB_ROOT/raw/...`。
4. 若 `KB_AUTO_LEARN=1`，run 结束后会自动触发 ingest。

### 3.2 图片引用策略

图片来源分两种：

- 未启用 records 时：截图 / SoM 直接写入 `KB_ROOT/raw/.../screenshots` 与 `som`。
- 启用 records 时：KB 会优先写入 `records://...` 引用，并由 Python 索引器去 `MAGENT_ARTIFACT_ROOT` 读取真实图片。

这意味着：

- KB 与 records 可以共享同一份图片证据；
- KB 搜索结果预览、详情回放与 `/local` 会话跳转看到的是同一套截图来源。

### 3.3 Rebuild Index 的当前语义

点击 **`Rebuild Index`** 时：

- 若 records 未启用：沿用旧逻辑，扫描 `raw/sessions/**/runs/*/steps.jsonl` 进行重建。
- 若 records 已启用：会先从 MySQL 查询全部 KB run，把它们物化为 `run.json / conversations.jsonl / steps.jsonl`，然后重置 `kb.sqlite + hnsw` 并重新 ingest。

因此，当前版本里 `Rebuild Index` 也是在下面场景中收敛数据一致性的推荐手段：

- 从旧版本升级后首次切到 records 驱动的 KB；
- 删除 / 清空某个 session 后，希望 KB 搜索结果立即同步；
- 手工修改过 `KB_ROOT/raw` 或 `artifactRoot` 后，需要彻底重建索引。

## 4. KB 页面当前能力

侧边栏进入 **“知识库”** 页面后，当前版本支持：

- 搜索：文本检索或文本 + 图片检索
- 问答：基于检索结果生成结构化 Markdown 回答，并附带可回放的引用证据
- 管理：打开 `KB_ROOT`、刷新状态、重建索引
- 结果详情：命中 step 的相似度、动作类型、预览图
- 回放面板：读取 records 投影后的完整 run 元信息、消息流与截图画廊
- `Open Session`：从 KB 命中直接跳转到 `/local`

### 4.1 问答模式

知识库问答不是直接把检索结果原样展示出来，而是走一条单独的编排链路：

1. 先调用现有 KB 检索接口，拿到 topK 候选 step。
2. 对候选结果按 `run_id` 去重和限流，避免单次回答被同一个 run 的连续步骤淹没。
3. 如果 records/MySQL 可用，再按命中的 `run_id` 展开 run 级上下文，补充相邻的人类指令、助手总结和动作链。
4. 把“用户问题 + 检索证据 + 可选图片”交给当前配置的 VLM 生成结构化 Markdown 回答。
5. 前端展示回答正文、warning、citation 列表，并允许点击 citation 联动右侧 replay panel。

当前问答模式的设计约束：

- 只做单轮问答，不维护多轮 KB QA 会话状态。
- 回答必须尽量引用 `[1] [2]` 这类证据编号；如果证据不足，要明确说明“不确定”。
- 如果模型调用失败，后端会回退为“基于检索证据整理的摘要”，不会直接返回空白结果。
- 右侧回放面板仍然复用现有 run replay 组件，所以问答与检索看到的是同一套证据源。

`Open Session` 的当前行为：

- 跳转目标不是另一套独立页面，而是与侧边栏历史记录共用的 `/local + sessionId + from:'history'` 入口。
- 路由状态会携带 `focusRunId` 与 `focusStepSeq`。
- `/local` 页面会再次通过 records 读取命中的 run，并在合并后的 session 历史中：
  - 定位到对应 run 的起点
  - 尽量定位到命中的 step 对应消息
  - 自动滚动到那条消息
  - 高亮消息
  - 右侧截图画廊同步选中最接近的截图

如果对应 run 已被删除或无法从 records 读取，页面仍会打开 session，但不会再有精确聚焦。
