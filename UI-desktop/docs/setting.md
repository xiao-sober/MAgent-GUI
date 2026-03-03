# 设置配置指南

## 概览

**MAGENT Desktop** 通过设置系统提供对应用行为的精细控制。本文档说明各配置项含义、Preset 管理以及一些使用建议。

<p align="center">
  <img src="../backend/images/settings/setting.png" alt="设置界面概览" width="650">
  <br>
  <em>设置主界面</em>
</p>

<br>

## 配置项

### VLM 设置

#### VLM Provider

选择后端 VLM Provider，以获得更稳定/更准确的 GUI 动作执行效果。

| 属性    | 说明                |
| ----------- | ---------------------- |
| **类型**    | `string`               |
| **可选值** | - `MAGENT UI-TARS 1.0 (Hugging Face)`<br /> - `MAGENT UI-TARS 1.5 (Hugging Face)`<br /> - `MAGENT Doubao 1.5 UI-TARS (VolcEngine Ark)`<br /> - `MAGENT Doubao 1.5 Thinking-Vision-Pro (VolcEngine Ark)`<br /> - `MAGENT Qwen-VL (OpenAI Compatible)` |
| **必填** | `true`         |

> [!NOTE]
> 该字段是为不同 VLM Provider 预留的统一接口。

<br>

更多 Prompt 版本差异说明见 [VLM Provider / Prompt 版本说明](./vlm-provider-prompts.md)。

#### VLM Base URL

填写需要请求的 VLM 服务基础地址。

模型部署可参考：[Deployment](./deployment.md)。

| 属性     | 说明  |
| ------------ | -------- |
| **类型**     | `string` |
| **必填** | `true`   |

> [!NOTE]
> `VLM Base URL` 需要是 **OpenAI 兼容** 的 API Endpoint。可参考 OpenAI 协议说明：<https://platform.openai.com/docs/guides/vision/uploading-base-64-encoded-images>。

<br>

#### VLM API KEY

填写 VLM 的 API Key。

| 属性     | 说明  |
| ------------ | -------- |
| **类型**     | `string` |
| **必填** | `true`   |

<br>

#### VLM Model Name

填写要调用的模型名称。

| 属性     | 说明  |
| ------------ | -------- |
| **类型**     | `string` |
| **必填** | `true`   |

<br>

#### 检查模型可用性

完成配置后，可点击 `Check Model Availability` 按钮验证模型服务是否可用。

<p align="center">
  <img src="../backend/images/settings/check_model.png" alt="检查模型可用性" width="650">
  <br>
  <em>检查模型可用性</em>
</p>

#### 使用 Responses API

如果模型/服务支持 Responses API，可以打开该选项。开启后通常能降低 token 消耗并提升响应速度。

#### 🌟 示例

在 UI-TARS 官方 HuggingFace 部署文档示例中，VLM 参数大致如下：

```yaml
Language: en
VLM Provider: MAGENT UI-TARS 1.5 (Hugging Face)
VLM Base URL: https:xxx
VLM API KEY: hf_xxx
VLM Model Name: tgi
```

<br>

在火山引擎（VolcEngine）示例中，VLM 参数大致如下：

```yaml
Language: cn
VLM Provider: MAGENT Doubao 1.5 UI-TARS (VolcEngine Ark)
VLM Base URL: https://ark.cn-beijing.volces.com/api/v3
VLM API KEY: ARK_API_KEY
VLM Model Name: doubao-1.5-ui-tars-250328
```

<br>

### Chat 设置

#### Language

控制 VLM 输出语言（影响 system prompt/回复语言）。

| 属性    | 说明                        |
| ----------- | ------------------------------ |
| **类型**    | `string`                       |
| **可选值** | `en`（英文）、`zh`（中文） |
| **默认值** | `en`                           |

> [!NOTE]
> 该配置 **只影响 VLM 输出语言**，不会改变桌面应用 UI 的显示语言。若你希望完善 App 自身的 i18n，欢迎贡献 PR。

<br>

#### Max Loop

每轮对话允许的最大执行步数。

| 属性     | 说明  |
| ------------ | -------- |
| **类型**     | `number` |
| **必填** | `true`   |
| **范围**  | `[25, 200]` |
| **默认值**  | `100`    |

<br>

#### Loop Wait Time

每一步执行后的等待时间（毫秒）。

对于需要等待 UI 刷新/页面加载的交互，这个延迟会在截图前生效，用于确保捕捉到最终状态。

| 属性     | 说明  |
| ------------ | -------- |
| **类型**     | `number` |
| **必填** | `true`   |
| **范围**  | `[0, 3000]` |
| **默认值**  | `1000`   |

<br>

### Operator 设置

#### 本地浏览器 Operator 搜索引擎

| 属性    | 说明                        |
| ----------- | ------------------------------ |
| **类型**    | `string`                       |
| **可选值** | `Google`、`Bing`、`Baidu`      |
| **默认值** | `Google`                       |

<br>

### Report 设置

> [!TIP]
> 该分区配置为可选项，主要用于便于分享/上传运行报告，或进行使用分析与体验改进。

#### Report Storage Base URL

用于上传「HTML 报告文件」的服务端基础地址。

- 默认情况下（该项为空）：当你点击 **Export as HTML**（也就是 <b>Share</b>）时，会直接下载报告文件到本地：

<p align="center">
  <img src="../backend/images/download-report.png" alt="下载报告" width="400">
  <br>
</p>

- 当该项已设置：点击 **Export as HTML** 时会弹出确认框；选择“**Yes, continue!**”后将直接上传报告文件。等待几秒后会提示“报告链接已复制到剪贴板”。

<p align="center">
  <img src="../backend/images/upload-report-success.png" alt="上传报告成功" width="800">
  <br>
</p>

##### 报告存储服务接口规范

Report Storage Server 需要实现如下 HTTP API：

| 属性     | 说明                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| **Endpoint** | `POST /your-storage-enpoint`                                                                                 |
| **Headers**  | Content-Type: `multipart/form-data` <br> <!-- - Authorization: Bearer \<access_token\> (Not Supported) --> |

##### 请求体

请求需使用 `multipart/form-data`，包含字段：

| 字段 | 类型 | 必填 | 说明      | 约束                        |
| ----- | ---- | -------- | ---------------- | ---------------------------------- |
| file  | File | 是      | HTML 报告文件 | - 格式：HTML<br>- 最大：30MB |

##### 返回

**成功返回（200 OK）**
```json
{
  "url": "https://example.com/reports/xxx.html"
}
```

返回 JSON 中应包含一个可公开访问的 URL，用于访问该报告。

> [!NOTE]
> 当前 Report Storage Server 的接口规范中未设计鉴权。如果你有鉴权需求，欢迎提交 [issue](https://github.com/MAgent-GUI/MAgent-GUI/issues)。

<br>

#### UTIO Base URL

**UTIO**（_MAGENT Insights and Observation_）是一套用于 **MAGENT Desktop** 洞察与观测的数据采集机制，也与“分享报告”能力相关。整体流程如下：

<p align="center">
  <img src="../backend/images/utio-flow.png" alt="UTIO 流程" width="800">
  <br>
  <em>UTIO Flow</em>
</p>

该配置用于指定 UTIO 服务的 Base URL，用于接收应用事件与指令等数据。

##### 服务接口规范

UTIO Server 通过 HTTP POST 接收事件，支持三类事件：

| 属性     | 说明                          |
| ------------ | -------------------------------- |
| **Endpoint** | `POST /your-utio-endpoint`       |
| **Headers**  | Content-Type: `application/json` |

##### 事件类型

###### **应用启动（Application Launch）**
```typescript
interface AppLaunchedEvent {
  type: 'appLaunched';
  /** Platform type */
  platform: string;
  /** OS version, e.g. "major.minor.patch" format */
  osVersion: string;
  /** Screen width in pixels */
  screenWidth: number;
  /** Screen height in pixels */
  screenHeight: number;
}
```

###### **发送指令（Send Instruction）**
```typescript
interface SendInstructionEvent {
  type: 'sendInstruction';
  /** User-submitted instruction content */
  instruction: string;
}
```

###### **分享报告（Share Report）**
```typescript
interface ShareReportEvent {
  type: 'shareReport';
  /** Optional last screenshot url or base64 content */
  lastScreenshot?: string;
  /** Optional report url */
  report?: string;
  /** Related instruction */
  instruction: string;
}
```

##### 请求示例

```json
{
  "type": "appLaunched",
  "platform": "iOS",
  "osVersion": "16.0.0",
  "screenWidth": 390,
  "screenHeight": 844
}
```

##### 返回

**成功返回（200 OK）**
```json
{
  "success": true
}
```

> [!NOTE]
> 所有事件均异步处理。服务端应尽快返回以确认已接收事件。

##### 服务端示例

###### Node.js

```js
const express = require('express');
const cors = require('cors');
const app = express();
const port = 3000;

app.use(cors());
app.use(express.json());

app.post('/your-utio-endpoint', (req, res) => {
  const event = req.body;
  
  if (!event || !event.type) {
    return res.status(400).json({ error: 'Missing event type' });
  }

  switch (event.type) {
    case 'appLaunched':
      return handleAppLaunch(event, res);
    case 'sendInstruction':
      return handleSendInstruction(event, res);
    case 'shareReport':
      return handleShareReport(event, res);
    default:
      return res.status(400).json({ error: 'Unsupported event type' });
  }
});

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
```

###### Python

```python
from flask import Flask, request, jsonify
from flask_cors import CORS
import re

app = Flask(__name__)
CORS(app)

@app.route('/events', methods=['POST'])
def handle_event():
    data = request.get_json()
    
    if not data or 'type' not in data:
        return jsonify({'error': 'Missing event type'}), 400
    
    event_type = data['type']
    
    if event_type == 'appLaunched':
        return handle_app_launch(data)
    elif event_type == 'sendInstruction':
        return handle_send_instruction(data)
    elif event_type == 'shareReport':
        return handle_share_report(data)
    else:
        return jsonify({'error': 'Unsupported event type'}), 400

if __name__ == '__main__':
    app.run(port=3000)
```

### 通用设置

你可以点击 “Check Update” 按钮检查新版本。
