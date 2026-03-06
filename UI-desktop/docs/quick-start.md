# 快速开始

MAGENT Desktop 是一个 Electron 桌面应用，会运行一个多模态 AI Agent，通过自然语言控制你的 **本地电脑** 或 **本地浏览器**。

## 环境要求

- Node.js >= 20
- pnpm >= 9
- 用于 **Browser Operator** 的 Chromium 浏览器（Chrome / Edge）
- 推荐单显示器（多显示器可能降低坐标/点击稳定性）

## 从源码运行

```bash
cd UI-desktop
pnpm i
pnpm dev:magent
```

## 配置 VLM（视觉语言模型）

打开 **Settings → VLM Settings** 并配置：

- `VLM Base URL`（OpenAI 兼容接口）
- `VLM API KEY`
- `VLM Model Name`

## 使用本地 Operator

在首页选择：

- **Computer Operator**：控制本机桌面
- **Browser Operator**：控制本机浏览器

输入指令后开始运行；运行过程中可随时点击 **Stop** 中断。
