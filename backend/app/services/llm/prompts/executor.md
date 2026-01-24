# Executor Prompt

请根据给定的 plan 生成最小必要的 tool_calls。

要求：
- 只生成必要的工具调用。
- 对可能产生不可逆影响的动作标记为 HIGH 风险，并设置 need_user_confirm=true。
- 所有 tool_calls 必须包含 name 和 arguments。

