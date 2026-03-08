/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  parseScheduledTaskIntent,
  wantsStructuredReport,
} from '@ui-tars/shared/utils';

export interface AgentInstructionPlan {
  originalInstruction: string;
  taskInstruction: string;
  executionInstruction: string;
  hasStructuredReportRequirement: boolean;
}

function buildStructuredReportRequirement(language: 'zh' | 'en'): string {
  if (language === 'zh') {
    return `

## 最终输出要求
- 当前任务要求总结/报告时，你在完成任务后必须使用 \`finished(content='...')\` 返回最终结果。
- \`content\` 必须是结构化 Markdown，不要只返回一段普通对话。
- 请严格使用下面的结构：

# 任务报告
## 执行摘要
- 用 2 到 4 条要点概括结果

## 关键发现
- 列出核心信息、项目、结论或观察结果

## 证据与依据
- 说明你基于哪些页面、标题、线索或界面证据得到结论

## 风险与不确定项
- 明确写出未验证的信息、时效性风险或可能出错的地方

## 建议的下一步
- 给出后续可执行建议；如果没有，可以写“无”

- 使用简洁的要点式表述。
- 如果涉及网页搜索或 GitHub 项目，请在要点中写出项目名或页面标题，必要时补充链接文本。
- 不要把报告写在 \`Thought\` 中，最终报告必须放在 \`finished(content='...')\` 的 \`content\` 里。
`.trim();
  }

  return `

## Final Output Requirements
- If the task asks for a summary or report, you must finish with \`finished(content='...')\`.
- The \`content\` must be structured Markdown, not a single plain paragraph.
- Use exactly this structure:

# Task Report
## Executive Summary
- Summarize the outcome in 2 to 4 bullets

## Key Findings
- List the main facts, items, results, or observations

## Evidence
- State which pages, titles, or visible evidence support the findings

## Risks and Uncertainties
- Explicitly call out anything unverified, outdated, or uncertain

## Recommended Next Steps
- Provide actionable next steps; write "None" if there are none

- Keep the report concise and bullet-driven.
- If the task involves web research or GitHub projects, mention the project names or page titles in the bullets.
- Do not place the report in \`Thought\`; the full report must be inside \`finished(content='...')\`.
`.trim();
}

export function createAgentInstructionPlan(params: {
  instruction: string;
  language: 'zh' | 'en';
}): AgentInstructionPlan {
  const originalInstruction = params.instruction.trim();
  const scheduledIntent = parseScheduledTaskIntent(originalInstruction);
  const taskInstruction =
    scheduledIntent?.taskInstruction.trim() || originalInstruction;
  const hasStructuredReportRequirement = wantsStructuredReport(taskInstruction);

  const executionInstruction = hasStructuredReportRequirement
    ? `${taskInstruction}\n\n${buildStructuredReportRequirement(params.language)}`
    : taskInstruction;

  return {
    originalInstruction,
    taskInstruction,
    executionInstruction,
    hasStructuredReportRequirement,
  };
}
