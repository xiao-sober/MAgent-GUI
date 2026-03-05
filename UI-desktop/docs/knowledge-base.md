# 知识库（本地多模态 KB）

该功能用于把每次 Agent 的操作过程（文本 + 截图 + 动作解析）沉淀到本地目录，并通过 DashScope 的多模态向量模型 **`qwen3-vl-embedding`** 生成融合向量，实现“经验检索 → 指导执行 / 边做边学”的闭环。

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
- 目前“历史记录”的删除不会自动同步删除 `KB_ROOT` 下的证据与索引（两者是解耦的）。

## 目录结构（`KB_ROOT`）

下面是知识库在本地磁盘上的默认目录结构（实际根目录以 `KB_ROOT` 为准）：

```text
KB_ROOT/
  kb.meta/
    schema.json                 # 知识库元信息（schema 版本、embedding 配置等）

  raw/                          # 原始证据与结构化日志（可备份/可回放）
    sessions/
      <sessionId>/              # 会话目录（会做安全清洗：非法字符会被替换为 "_"）
        runs/
          <runId>/              # 一次执行（格式：<startedAtMs>-<uuid>）
            run.json            # 本次 run 的元信息（起止时间、状态、指令、operator 等）
            conversations.jsonl # 逐条消息记录（含截图/SoM 的相对路径、UI 上下文等）
            steps.jsonl         # “可检索 step 文档”（用于向量化/检索的最小单元）
            screenshots/
              000001.jpg        # 关键帧/截图（按消息序号命名）
              ...
            som/
              000001.jpg        # SoM（点击/元素标注图，对齐动作证据）
              ...

  index/                        # 检索索引（可随时从 raw 重建）
    kb.sqlite                   # 文档元数据与倒排信息（doc_id、run_id、动作 JSON、图片路径等）
    hnsw/
      fused.bin                 # HNSW 向量索引（cosine，相似度检索）

  cache/                        # 缓存目录（预留）
  tmp/                          # 临时目录（预留）
  exports/                      # 导出目录（预留）
```

`steps.jsonl` 里的每一条记录会在索引阶段生成向量（默认是“文本 + before_image 的融合向量”），并写入 `index/kb.sqlite` + `index/hnsw/fused.bin`。
重建索引会扫描：`raw/sessions/**/runs/*/steps.jsonl`。

## 使用

1. 正常运行 MAGENT Desktop 并执行任意任务（`/local`）。
   - 启动执行前会先用当前指令检索知识库，并把相似历史片段拼接为“经验提示块”注入本次执行上下文（Guide-then-Act）。
2. 任务结束后会自动把过程写入 `KB_ROOT\\raw\\...`，并触发索引更新（若 `KB_AUTO_LEARN=1`）。
3. 在侧边栏进入 **“知识库”** 页面进行检索与管理（打开目录 / 重建索引 / 文本+图片检索）。
