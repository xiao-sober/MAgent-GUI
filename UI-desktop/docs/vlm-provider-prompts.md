# VLM Provider / Prompt 版本说明

MAGENT Desktop 的 **VLM Provider** 并不是“你在用哪个云厂商/哪家 API 服务”的硬绑定配置，它更像是一个 **Prompt 模板 + 动作输出格式 + 解析版本（UI-TARS/Doubao 变体）** 的选择开关。

也就是说：

- **`VLM Base URL` / `VLM API KEY` / `VLM Model Name`** 决定你“调用哪儿、用哪个模型”。
- **`VLM Provider`** 决定 MAGENT **给模型的 system prompt（Action Space、输出约束）** 以及 **期望模型输出的动作语法**，从而让动作解析器能稳定把模型输出变成可执行的点击/输入/滚动等操作。

## 为什么名称里会出现 “Doubao / Hugging Face”？

这些字样主要用于提示“这套 Prompt/动作格式最初是为哪类模型/部署形态适配的”，便于你快速选对 **输出格式兼容** 的模板：

- **Hugging Face**：常见于 UI-TARS 在 Hugging Face 上的部署示例（如 TGI Endpoint）。  
- **Doubao / VolcEngine Ark**：常见于豆包（Doubao）系列模型在火山引擎 Ark 的调用方式与输出习惯；同时它们使用的动作格式（例如 `<point>...</point>`）与 UI-TARS 1.0/1.5 不完全一致。

你完全可以在“非 Hugging Face / 非 VolcEngine Ark”的 OpenAI 兼容服务上使用这些 Provider——**前提是你实际调用的模型**更符合该 Provider 对应的输出格式与解析版本。

## 各 Provider 的特点（重点：动作输出格式）

> 名称以设置页/`VLM_PROVIDER` 可选值为准：`UI-desktop/backend/src/main/store/types.ts`

| Provider | 解析版本 | 动作输出格式特征（只列关键差异） | 适用建议 |
| --- | --- | --- | --- |
| `MAGENT UI-TARS 1.0 (Hugging Face)` | UI-TARS V1.0 | `click(start_box='[x1, y1, x2, y2]')` 这类方括号 box 格式 | 不确定时可作为保守起点；适合输出为 box 坐标的 UI-TARS 风格模型 |
| `MAGENT UI-TARS 1.5 (Hugging Face)` | UI-TARS V1.5 | `click(start_box='<|box_start|>(x1,y1)<|box_end|>')` 这类 token-box 格式 | 使用 UI-TARS 1.5 或更贴近其输出约定的模型时优先 |
| `MAGENT Doubao Seed 1.6 Vision (VolcEngine Ark)` | Doubao Seed 1.6 Vision | `click(point='<point>x y</point>')` 这类 point 格式（坐标范围 0-1000，表示相对坐标） | 适合 `doubao-seed-1-6-vision-*` 等模型，长期可用性更好 |
| `MAGENT Qwen GUI Plus` | GUI Plus | 严格 JSON 输出：`{ thought, action, parameters }`；动作是大写枚举（CLICK/TYPE/SCROLL/KEY_PRESS/FINISH/FAIL） | 适合 DashScope 的 `gui-plus` 等界面交互专用模型；桌面端会把 JSON 自动转成可执行动作 |

### GUI Plus 推荐配置
- `VLM Provider`: `MAGENT Qwen GUI Plus`
- `VLM Base URL`: `https://dashscope.aliyuncs.com/compatible-mode/v1`
- `VLM Model Name`: `gui-plus`
- `VLM API KEY`: `sk-2fc849a6d36049f185974d1a3f5d2ca6`

## 代码里如何决定用哪套 Prompt？

- Provider → UI-TARS/Doubao 解析版本映射：`UI-desktop/backend/src/main/utils/agent.ts`
- 对应的 system prompt 模板：`UI-desktop/backend/src/main/agent/prompts.ts`
- 运行时把 system prompt 传给 `GUIAgent`：`UI-desktop/backend/src/main/services/runAgent.ts`

## 选错 Provider 会怎样？

最常见的现象是：

- 模型输出的动作语法与期望不一致，导致解析失败（动作无法执行、循环卡住、报错）。
- 或者动作能解析，但坐标/格式不符合当前版本的假设，稳定性变差。

如果你不确定模型更像哪种输出格式，建议先在设置页配置好 `Base URL / API Key / Model Name` 后，使用 **Check Model Availability** 做连通性检查，再结合模型实际输出的动作形态调整 Provider。

## 自己制作一个 Qwen 系列 Prompt（推荐做法：新增一个 Provider）

如果你希望为某一类模型（例如 GUI Plus / Qwen-VL）做更“贴合输出习惯”的 system prompt，建议通过 **新增一个 VLM Provider** 来做隔离，这样不会影响现有 UI-TARS/Doubao 的默认行为。

最小改动路径：

1. **新增 Provider 名称**（用于设置页下拉框）：`UI-desktop/backend/src/main/store/types.ts`
2. **新增 Prompt 模板**（system prompt 字符串）：`UI-desktop/backend/src/main/agent/prompts.ts`
3. **把 Provider 绑定到 Prompt + 解析版本**：
   - 解析版本（决定动作解析/截图压缩等策略）：`UI-desktop/backend/src/main/utils/agent.ts#getModelVersion`
   - Prompt 选择（决定给模型的 system prompt）：`UI-desktop/backend/src/main/utils/agent.ts#getSpByModelVersion`
4. **更新文档与示例**：`UI-desktop/docs/setting.md`、`UI-desktop/docs/vlm-provider-prompts.md`、`UI-desktop/examples/presets/**`

调试建议：先让 Qwen 严格按一种已支持的动作语法输出（例如 UI-TARS 1.0 的 `[x1, y1, x2, y2]` box 格式），确保 action parser 能稳定解析，再逐步微调 Prompt（约束输出、减少啰嗦、明确“只输出一个 Action”等）。
