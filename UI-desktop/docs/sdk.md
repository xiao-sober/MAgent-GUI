# @ui-tars/sdk 指南（实验性）

[![NPM Downloads](https://img.shields.io/npm/d18m/@ui-tars/sdk)](https://www.npmjs.com/package/@ui-tars/sdk) [![codecov](https://codecov.io/gh/bytedance/UI-TARS-desktop/graph/badge.svg?component=ui_tars_sdk)](https://app.codecov.io/gh/bytedance/UI-TARS-desktop/components/ui_tars_sdk)

## 概览

`@ui-tars/sdk` 是一个强大的跨平台（可运行在任意设备/平台）GUI 自动化 Agent 工具包。

它提供了一套可扩展框架：通过不同的 Operator（电脑/网页/移动端等）让 Agent 感知屏幕并执行动作。SDK 同时支持运行在 **Node.js** 与 **Web 浏览器** 环境中。

```mermaid
classDiagram
    class GUIAgent~T extends Operator~ {
        +model: UITarsModel
        +operator: T
        +signal: AbortSignal
        +onData
        +run()
    }

    class UITarsModel {
        +invoke()
    }

    class Operator {
        <<interface>>
        +screenshot()
        +execute()
    }

    class NutJSOperator {
        +screenshot()
        +execute()
    }

    class WebOperator {
        +screenshot()
        +execute()
    }

    class MobileOperator {
        +screenshot()
        +execute()
    }

    GUIAgent --> UITarsModel
    GUIAgent ..> Operator
    Operator <|.. NutJSOperator
    Operator <|.. WebOperator
    Operator <|.. MobileOperator
```

## 快速体验

```bash
npx @ui-tars/cli start
```

按照提示输入你的 UI-TARS 模型服务配置（`baseURL`、`apiKey`、`model`），即可在 CLI 中控制电脑。

```
Need to install the following packages:
Ok to proceed? (y) y

│
◆  Input your instruction
│  _ Open Chrome
└
```

## Agent 执行流程

```mermaid
sequenceDiagram
    participant user as User
    participant guiAgent as GUI Agent
    participant model as UI-TARS Model
    participant operator as Operator

    user -->> guiAgent: "`instruction` + <br /> `Operator.MANUAL.ACTION_SPACES`"

    activate user
    activate guiAgent

    loop status !== StatusEnum.RUNNING
        guiAgent ->> operator: screenshot()
        activate operator
        operator -->> guiAgent: base64, Physical screen size
        deactivate operator

        guiAgent ->> model: instruction + actionSpaces + screenshots.slice(-5)
        model -->> guiAgent: `prediction`: click(start_box='(27,496)')
        guiAgent -->> user: prediction, next action

        guiAgent ->> operator: execute(prediction)
        activate operator
        operator -->> guiAgent: success
        deactivate operator
    end

    deactivate guiAgent
    deactivate user
```

### 基础用法

基础用法主要来自 `@ui-tars/sdk` 包。下面是一个最小示例：

> 说明：示例使用 `nut-js`（跨平台电脑控制工具）作为 Operator。你也可以使用/自定义其他 Operator。NutJS Operator 通常支持：
> - 鼠标：单击、双击、右键、拖拽、悬停
> - 键盘：输入、快捷键
> - 滚动
> - 截图

```ts
import { GUIAgent } from '@ui-tars/sdk';
import { NutJSOperator } from '@ui-tars/operator-nut-js';

const guiAgent = new GUIAgent({
  model: {
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    model: config.model,
  },
  operator: new NutJSOperator(),
  onData: ({ data }) => {
    console.log(data)
  },
  onError: ({ data, error }) => {
    console.error(error, data);
  },
});

await guiAgent.run('send "hello world" to x.com');
```

### 处理中断（Abort Signal）

你可以在 `GUIAgent` 的 `signal` 选项中传入 `AbortSignal` 来中断 Agent。

```ts
const abortController = new AbortController();

const guiAgent = new GUIAgent({
  // ... other config
  signal: abortController.signal,
});

// ctrl/cmd + c to cancel operation
process.on('SIGINT', () => {
  abortController.abort();
});
```

## 配置项

`GUIAgent` 构造函数支持如下配置：

- `model`：模型配置（OpenAI 兼容 API）或自定义 Model 实例
  - `baseURL`：API Endpoint 地址
  - `apiKey`：API 鉴权 key
  - `model`：模型名
  - 更多选项可参考 [OpenAI API](https://platform.openai.com/docs/guides/vision/uploading-base-64-encoded-images)
- `operator`：实现 Operator 接口的实例
- `signal`：用于取消的 AbortController 信号
- `onData`：接收执行过程数据/状态更新的回调
  - `data.conversations` 是一个数组，**注意：它是增量 delta，不是完整历史**。每个对象包含：
    - `from`：消息角色，例如：
      - `human`：用户消息
      - `gpt`：Agent 回复
      - `screenshotBase64`：截图 base64
    - `value`：消息内容
  - `data.status` 是当前 Agent 状态，例如：
    - `StatusEnum.INIT`：初始化
    - `StatusEnum.RUNNING`：执行中
    - `StatusEnum.END`：结束
    - `StatusEnum.MAX_LOOP`：达到最大循环次数
- `onError`：错误回调
- `systemPrompt`：可选自定义 system prompt
- `maxLoopCount`：最大交互循环次数（默认：25）

### 状态流转

```mermaid
stateDiagram-v2
    [*] --> INIT
    INIT --> RUNNING
    RUNNING --> RUNNING: Execute Actions
    RUNNING --> END: Task Complete
    RUNNING --> MAX_LOOP: Loop Limit Reached
    END --> [*]
    MAX_LOOP --> [*]
```

## 高级用法

### Operator 接口

实现自定义 Operator 时，需要实现两个核心方法：`screenshot()` 与 `execute()`。

#### 初始化

使用 `npm init` 创建一个新的 operator 包，配置示例：

```json
{
  "name": "your-operator-tool",
  "version": "1.0.0",
  "main": "./dist/index.js",
  "module": "./dist/index.mjs",
  "types": "./dist/index.d.ts",
  "scripts": {
    "dev": "rslib build --watch",
    "prepare": "npm run build",
    "build": "rsbuild",
    "test": "vitest"
  },
  "files": [
    "dist"
  ],
  "publishConfig": {
    "access": "public",
    "registry": "https://registry.npmjs.org"
  },
  "dependencies": {
    "jimp": "^1.6.0"
  },
  "peerDependencies": {
    "@ui-tars/sdk": "^1.2.0-beta.17"
  },
  "devDependencies": {
    "@ui-tars/sdk": "^1.2.0-beta.17",
    "@rslib/core": "^0.5.4",
    "typescript": "^5.7.2",
    "vitest": "^3.0.2"
  }
}
```

#### screenshot()

此方法用于获取当前屏幕状态并返回 `ScreenshotOutput`：

```typescript
interface ScreenshotOutput {
  // Base64 encoded image string
  base64: string;
  // Device pixel ratio (DPR)
  scaleFactor: number;
}
```

#### execute()

此方法根据模型预测执行动作，接收 `ExecuteParams`：

```typescript
interface ExecuteParams {
  /** Raw prediction string from the model */
  prediction: string;
  /** Parsed prediction object */
  parsedPrediction: {
    action_type: string;
    action_inputs: Record<string, any>;
    reflection: string | null;
    thought: string;
  };
  /** Device Physical Resolution */
  screenWidth: number;
  /** Device Physical Resolution */
  screenHeight: number;
  /** Device DPR */
  scaleFactor: number;
  /** model coordinates scaling factor [widthFactor, heightFactor] */
  factors: Factors;
}
```

更高级的用法通常来自 `@ui-tars/sdk/core`。你可以通过继承基础 `Operator` 类来实现自定义 Operator：

```typescript
import {
  Operator,
  type ScreenshotOutput,
  type ExecuteParams
  type ExecuteOutput,
} from '@ui-tars/sdk/core';
import { Jimp } from 'jimp';

export class CustomOperator extends Operator {
  // Define the action spaces and description for UI-TARS System Prompt splice
  static MANUAL = {
    ACTION_SPACES: [
      'click(start_box="") # click on the element at the specified coordinates',
      'type(content="") # type the specified content into the current input field',
      'scroll(direction="") # scroll the page in the specified direction',
      'finished() # finish the task',
      // ...more_actions
    ],
  };

  public async screenshot(): Promise<ScreenshotOutput> {
    // Implement screenshot functionality
    const base64 = 'base64-encoded-image';
    const buffer = Buffer.from(base64, 'base64');
    const image = await sharp(buffer).toBuffer();

    return {
      base64: 'base64-encoded-image',
      scaleFactor: 1
    };
  }

  async execute(params: ExecuteParams): Promise<ExecuteOutput> {
    const { parsedPrediction, screenWidth, screenHeight, scaleFactor } = params;
    // Implement action execution logic

    // if click action, get coordinates from parsedPrediction
    const [startX, startY] = parsedPrediction?.action_inputs?.start_coords || '';

    if (parsedPrediction?.action_type === 'finished') {
      // finish the GUIAgent task
      return { status: StatusEnum.END };
    }
  }
}
```

必需方法：
- `screenshot()`：截图
- `execute()`：执行动作

可选静态属性：
- `MANUAL`：定义动作空间与描述（用于 UI-TARS 模型理解）
  - `ACTION_SPACES`：动作空间列表

在 `GUIAgent` 中加载：

```ts
const guiAgent = new GUIAgent({
  // ... other config
  systemPrompt: `
  // ... other system prompt
  ${CustomOperator.MANUAL.ACTION_SPACES.join('\n')}
  `,
  operator: new CustomOperator(),
});
```

### 自定义模型实现

你可以通过继承 `UITarsModel` 类来实现自定义模型调用逻辑：

```typescript
class CustomUITarsModel extends UITarsModel {
  constructor(modelConfig: { model: string }) {
    super(modelConfig);
  }

  async invoke(params: any) {
    // Implement custom model logic
    return {
      prediction: 'action description',
      parsedPredictions: [{
        action_type: 'click',
        action_inputs: { /* ... */ },
        reflection: null,
        thought: 'reasoning'
      }]
    };
  }
}

const agent = new GUIAgent({
  model: new CustomUITarsModel({ model: 'custom-model' }),
  // ... other config
});
```

> 注意：一般不推荐实现自定义 Model，因为其中包含大量数据处理逻辑（包括图片变换、缩放因子、坐标映射等）。

### 规划（Planning）

你可以组合规划/推理模型（例如 OpenAI-o1、DeepSeek-R1）来实现复杂的「规划 → 执行」工作流：

```ts
const guiAgent = new GUIAgent({
  // ... other config
});

const planningList = await reasoningModel.invoke({
  conversations: [
    {
      role: 'user',
      content: 'buy a ticket from beijing to shanghai',
    }
  ]
})
/**
 * [
 *  'open chrome',
 *  'open trip.com',
 *  'click "search" button',
 *  'select "beijing" in "from" input',
 *  'select "shanghai" in "to" input',
 *  'click "search" button',
 * ]
 */

for (const planning of planningList) {
  await guiAgent.run(planning);
}
```
