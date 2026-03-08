/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';

import { createAgentInstructionPlan } from './instructionPlanner';

describe('createAgentInstructionPlan', () => {
  it('removes scheduling phrases from the execution instruction', () => {
    const plan = createAgentInstructionPlan({
      instruction: '一分钟后帮我打开浏览器',
      language: 'zh',
    });

    expect(plan.taskInstruction).toBe('帮我打开浏览器');
    expect(plan.executionInstruction).toBe('帮我打开浏览器');
  });

  it('appends structured report requirements for report tasks', () => {
    const plan = createAgentInstructionPlan({
      instruction: '搜索最近的热点github项目，并总结成一个报告',
      language: 'zh',
    });

    expect(plan.hasStructuredReportRequirement).toBe(true);
    expect(plan.executionInstruction).toContain('## 最终输出要求');
    expect(plan.executionInstruction).toContain('# 任务报告');
    expect(plan.executionInstruction).toContain("finished(content='...')");
  });
});
