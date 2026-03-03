# Preset 管理指南

> [!IMPORTANT]  
> 当前 **MAGENT Desktop** 本身不提供服务端能力，因此我们不会提供面向开源社区的内置 Preset。欢迎社区开发者把自己的 Preset 提交到 `examples/presets/`。

Preset 是一组 [`setting.md`](./setting.md) 中配置项的集合。**MAGENT Desktop** 支持通过 `文件` 或 `URL` 导入 Preset：

```mermaid
graph TD
    A[导入 Preset] --> B{Preset 类型}
    B -->|文件| C[YAML 文件]
    B -->|URL| D[URL 地址]
    C --> E[手动更新 🔧]
    D --> F[自动同步 ⚡]
```

<br>

## Preset 类型对比

| 特性 | 本地 Preset | 远程 Preset |
|-----------------------|------------------------|------------------------|
| **存储位置** | 设备本地 | 云端/HTTP 地址 |
| **更新方式** | 手动 | 自动（可选） |
| **读写权限** | 可读写 | 只读 |
| **版本管理** | 手动 | 可结合 Git |

<br>

## 示例

### 从文件导入

**MAGENT Desktop** 支持从本地文件导入 Preset。文件解析成功后，设置会自动更新。

| 功能 | 截图 |
| --- | ---|
| 打开设置 |<img width="320" alt="image" src="../backend/images/preset/import-preset-from-local.png" /> |
| 导入成功 | <img width="320" alt="image" src="../backend/images/preset/local_success.png" />|
| 异常：内容非法 | <img width="320" alt="image" src="../backend/images/preset/local_error.png" /> |

<br>

### 从 URL 导入

**MAGENT Desktop** 也支持从 URL 导入 Preset。如果开启“自动更新”，应用每次启动时会自动拉取并同步。

| 功能 | 截图 |
| --- | ---|
| 打开设置 | <img width="320" alt="image" src="../backend/images/preset/import-preset-from-local.png" /> |
| 导入成功（默认） | <img width="320" alt="image" src="../backend/images/preset/remote_success.png" /> |

<br>

### Preset 示例

```yaml
name: MAGENT Desktop Example Preset
language: en
vlmProvider: MAGENT UI-TARS 1.5 (Hugging Face)
vlmBaseUrl: https://your-endpoint.huggingface.cloud/v1
vlmApiKey: your_api_key
vlmModelName: your_model_name
reportStorageBaseUrl: https://your-report-storage-endpoint.com/upload
utioBaseUrl: https://your-utio-endpoint.com/collect
```

查看所有示例 Preset：`examples/presets/`。
