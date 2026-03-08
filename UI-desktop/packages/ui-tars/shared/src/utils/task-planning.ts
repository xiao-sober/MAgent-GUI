/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ScheduledTaskIntent {
  delayMs: number;
  executeAtMs: number;
  matchedText: string;
  taskInstruction: string;
}

const REPORT_INTENT_REGEX =
  /(报告|汇报|总结|汇总|归纳|brief(?:ing)?|report|summary|summari[sz]e)/i;

const RELATIVE_VALUE_PATTERN =
  '(?:\\d+(?:\\.\\d+)?|半|[零一二两三四五六七八九十百]+)';

const RELATIVE_TIME_PATTERNS = [
  new RegExp(
    `(?<prefix>请\\s*)?(?<marker>在\\s*)?(?<value>${RELATIVE_VALUE_PATTERN})\\s*(?<unit>秒钟?|秒|分钟|分|小时|个小时|钟头|天|日)\\s*(?<suffix>后|之后)`,
    'i',
  ),
  new RegExp(
    `(?<prefix>please\\s+)?in\\s+(?<value>${RELATIVE_VALUE_PATTERN})\\s*(?<unit>seconds?|minutes?|hours?|days?)\\b`,
    'i',
  ),
  new RegExp(
    `(?<value>${RELATIVE_VALUE_PATTERN})\\s*(?<unit>seconds?|minutes?|hours?|days?)\\s+later\\b`,
    'i',
  ),
] as const;

const CHINESE_DIGIT_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseNumericToken(token: string): number | null {
  const normalized = token.trim();
  if (!normalized) {
    return null;
  }

  if (normalized === '半') {
    return 0.5;
  }

  const numericValue = Number.parseFloat(normalized);
  if (Number.isFinite(numericValue)) {
    return numericValue;
  }

  if (!/^[零一二两三四五六七八九十百]+$/.test(normalized)) {
    return null;
  }

  let total = 0;
  let current = 0;

  for (const char of normalized) {
    if (char === '百') {
      total += (current || 1) * 100;
      current = 0;
      continue;
    }

    if (char === '十') {
      total += (current || 1) * 10;
      current = 0;
      continue;
    }

    const digit = CHINESE_DIGIT_MAP[char];
    if (digit == null) {
      return null;
    }
    current = digit;
  }

  return total + current;
}

function toDelayMs(value: number, unit: string): number | null {
  const normalizedUnit = unit.toLowerCase();

  if (['秒', '秒钟', 'second', 'seconds'].includes(normalizedUnit)) {
    return value * 1000;
  }

  if (['分', '分钟', 'minute', 'minutes'].includes(normalizedUnit)) {
    return value * 60 * 1000;
  }

  if (
    ['小时', '个小时', '钟头', 'hour', 'hours'].includes(normalizedUnit)
  ) {
    return value * 60 * 60 * 1000;
  }

  if (['天', '日', 'day', 'days'].includes(normalizedUnit)) {
    return value * 24 * 60 * 60 * 1000;
  }

  return null;
}

function normalizeTaskInstruction(text: string): string {
  return text
    .replace(/^[\s,，。.!！?？;；:：-]+/, '')
    .replace(/^(然后|再|届时|到时|到时候|then)\s*/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseScheduledTaskIntent(
  instruction: string,
  nowMs = Date.now(),
): ScheduledTaskIntent | null {
  const trimmedInstruction = instruction.trim();
  if (!trimmedInstruction) {
    return null;
  }

  for (const pattern of RELATIVE_TIME_PATTERNS) {
    const match = pattern.exec(trimmedInstruction);
    if (!match?.groups?.value || !match.groups.unit) {
      continue;
    }

    const value = parseNumericToken(match.groups.value);
    if (value == null || !Number.isFinite(value) || value <= 0) {
      continue;
    }

    const delayMs = toDelayMs(value, match.groups.unit);
    if (!delayMs || delayMs < 1000) {
      continue;
    }

    const matchIndex = match.index ?? 0;
    const taskInstruction = normalizeTaskInstruction(
      trimmedInstruction.slice(0, matchIndex) +
        trimmedInstruction.slice(matchIndex + match[0].length),
    );

    return {
      delayMs,
      executeAtMs: nowMs + delayMs,
      matchedText: match[0].trim(),
      taskInstruction: taskInstruction || trimmedInstruction,
    };
  }

  return null;
}

export function wantsStructuredReport(instruction: string): boolean {
  return REPORT_INTENT_REGEX.test(instruction);
}
