import type { ConversationWithSoM } from '../../../backend/src/main/shared/types';

import type { ScheduledTask } from './scheduledTasks';

const SCHEDULED_TASK_ID_KEY = '__magentScheduledTaskId';
const SCHEDULED_TASK_TYPE_KEY = '__magentScheduledTaskSyntheticType';

type ScheduledTaskSyntheticType = 'human' | 'assistant';

interface ScheduledTaskSyntheticConversation extends ConversationWithSoM {
  [SCHEDULED_TASK_ID_KEY]: string;
  [SCHEDULED_TASK_TYPE_KEY]: ScheduledTaskSyntheticType;
}

function formatScheduledTime(executeAtMs: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(executeAtMs));
}

function createTiming(timestampMs: number) {
  return {
    start: timestampMs,
    end: timestampMs,
    cost: 0,
  };
}

function normalizeText(value?: string) {
  return value?.trim() || '';
}

function createSyntheticConversation(
  taskId: string,
  type: ScheduledTaskSyntheticType,
  conversation: ConversationWithSoM,
): ScheduledTaskSyntheticConversation {
  return {
    ...conversation,
    [SCHEDULED_TASK_ID_KEY]: taskId,
    [SCHEDULED_TASK_TYPE_KEY]: type,
  };
}

function isSyntheticScheduledMessage(
  message: ConversationWithSoM,
): message is ScheduledTaskSyntheticConversation {
  const rawMessage = message as unknown as Record<string, unknown>;

  return (
    typeof rawMessage[SCHEDULED_TASK_ID_KEY] === 'string' &&
    (rawMessage[SCHEDULED_TASK_TYPE_KEY] === 'human' ||
      rawMessage[SCHEDULED_TASK_TYPE_KEY] === 'assistant')
  );
}

export function buildScheduledReply(params: {
  originalInstruction: string;
  taskInstruction: string;
  executeAtMs: number;
}) {
  return [
    '# 已安排延时执行',
    `- 执行时间：${formatScheduledTime(params.executeAtMs)}`,
    `- 原始指令：${params.originalInstruction}`,
    `- 到时将执行：${params.taskInstruction}`,
    '',
    '到点后我会自动开始执行；如果当时已有任务在运行，会在空闲后自动重试。',
  ].join('\n');
}

export function createScheduledTaskPreviewMessages(task: {
  id: string;
  originalInstruction: string;
  taskInstruction: string;
  executeAtMs: number;
  createdAtMs?: number;
}): ConversationWithSoM[] {
  const timestampMs = task.createdAtMs || Date.now();

  return [
    createSyntheticConversation(task.id, 'human', {
      from: 'human',
      value: task.originalInstruction,
      timing: createTiming(timestampMs),
    }),
    createSyntheticConversation(task.id, 'assistant', {
      from: 'gpt',
      value: buildScheduledReply({
        originalInstruction: task.originalInstruction,
        taskInstruction: task.taskInstruction,
        executeAtMs: task.executeAtMs,
      }),
      timing: createTiming(timestampMs),
    }),
  ];
}

export function mergeScheduledTaskMessages(
  baseMessages: ConversationWithSoM[],
  scheduledTasks: ScheduledTask[],
): ConversationWithSoM[] {
  if (!scheduledTasks.length) {
    return baseMessages.filter((message) => !isSyntheticScheduledMessage(message));
  }

  const messages = baseMessages.filter(
    (message) => !isSyntheticScheduledMessage(message),
  );
  const mergedMessages = [...messages];
  const usedHumanAnchors = new Set<ConversationWithSoM>();

  const sortedTasks = [...scheduledTasks].sort((left, right) => {
    const createdDiff = left.createdAtMs - right.createdAtMs;
    if (createdDiff !== 0) {
      return createdDiff;
    }

    const executeDiff = left.executeAtMs - right.executeAtMs;
    if (executeDiff !== 0) {
      return executeDiff;
    }

    return left.id.localeCompare(right.id);
  });

  for (const task of sortedTasks) {
    const previewMessages = createScheduledTaskPreviewMessages(task);
    const previewHuman = previewMessages[0];
    const previewAssistant = previewMessages[1];

    const humanAnchor = mergedMessages.find(
      (message) =>
        message.from === 'human' &&
        normalizeText(message.value) === normalizeText(task.originalInstruction) &&
        !usedHumanAnchors.has(message),
    );

    if (humanAnchor) {
      usedHumanAnchors.add(humanAnchor);
      const anchorIndex = mergedMessages.indexOf(humanAnchor);
      const nextMessage = mergedMessages[anchorIndex + 1];
      if (
        nextMessage?.from === 'gpt' &&
        normalizeText(nextMessage.value) === normalizeText(previewAssistant.value)
      ) {
        continue;
      }
      mergedMessages.splice(anchorIndex + 1, 0, previewAssistant);
      continue;
    }

    usedHumanAnchors.add(previewHuman);
    mergedMessages.push(previewHuman, previewAssistant);
  }

  return mergedMessages;
}
