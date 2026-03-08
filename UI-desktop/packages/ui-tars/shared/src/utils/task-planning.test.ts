/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';

import {
  parseScheduledTaskIntent,
  wantsStructuredReport,
} from './task-planning';

describe('parseScheduledTaskIntent', () => {
  it('parses chinese relative scheduling instructions', () => {
    const nowMs = Date.UTC(2026, 2, 8, 6, 0, 0);
    expect(parseScheduledTaskIntent('一分钟后帮我打开浏览器', nowMs)).toEqual({
      delayMs: 60 * 1000,
      executeAtMs: nowMs + 60 * 1000,
      matchedText: '一分钟后',
      taskInstruction: '帮我打开浏览器',
    });
  });

  it('parses english relative scheduling instructions', () => {
    const nowMs = Date.UTC(2026, 2, 8, 6, 0, 0);
    expect(parseScheduledTaskIntent('please in 2 hours open github', nowMs))
      .toEqual({
        delayMs: 2 * 60 * 60 * 1000,
        executeAtMs: nowMs + 2 * 60 * 60 * 1000,
        matchedText: 'please in 2 hours',
        taskInstruction: 'open github',
      });
  });

  it('returns null for immediate instructions', () => {
    expect(parseScheduledTaskIntent('打开浏览器')).toBeNull();
  });
});

describe('wantsStructuredReport', () => {
  it('detects report-like instructions', () => {
    expect(wantsStructuredReport('搜索最近的热点 github 项目，并总结成一个报告')).toBe(true);
    expect(wantsStructuredReport('Search GitHub and summarize the results')).toBe(
      true,
    );
  });

  it('ignores ordinary action instructions', () => {
    expect(wantsStructuredReport('打开浏览器并进入 GitHub')).toBe(false);
  });
});
