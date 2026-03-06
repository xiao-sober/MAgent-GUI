# 模型部署（可选）

**MAGENT Desktop** 本地运行，不需要任何远程电脑/远程浏览器资源。

为了让 Agent 具备多模态能力，你需要准备一个可访问的 VLM（Vision-Language Model）推理端点（可以是本地部署，也可以是云端服务），并在应用内进行配置。

## 推荐

- 在应用内 **Settings → VLM Settings** 配置一个 **OpenAI 兼容** 的接口地址与模型信息
- 如果你部署的是 UI-TARS / UI-TARS-1.5 模型，可参考官方部署文档：
  - https://github.com/bytedance/UI-TARS/blob/main/README_deploy.md
