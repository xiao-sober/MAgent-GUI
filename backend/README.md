# MAgent-GUI Backend

基于 FastAPI 的后端框架骨架（Agent 核心逻辑在 `app/agents/`，外部能力统一走 `app/services/`）。

## 后端启动命令（uv）

1) 安装依赖（首次/依赖变更后执行）：

```powershell
cd backend
uv sync
```

2) 启动开发服务（推荐，带热重载）：

```powershell
./scripts/dev/run.ps1
```

也可以直接运行：

```powershell
cd backend
uv run uvicorn app.main.main:app --reload --host 127.0.0.1 --port 8000
```

3) 运行测试：

```powershell
./scripts/dev/test.ps1
```

4) 健康检查：

- `GET http://127.0.0.1:8000/health`
- `GET http://127.0.0.1:8000/api/state`

## 主要入口

- `app/main/main.py`：ASGI 入口（`app`）
- `app/main/app.py`：`create_app()` 工厂

