/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { toast } from 'sonner';

import type { ConversationWithSoM } from '@main/shared/types';
import { Operator } from '@main/store/types';
import { api } from '@renderer/api';
import { getState } from '@renderer/hooks/useStore';
import { useScheduledTaskStore } from '@renderer/store/scheduledTasks';
import { createScheduledTaskPreviewMessages } from '@renderer/utils/scheduledTaskMessages';
import { parseScheduledTaskIntent } from '@ui-tars/shared/utils';
import { Conversation, Message } from '@ui-tars/shared/types';

import { usePermissions } from './usePermissions';
import { useSetting } from './useSetting';

const formatScheduledTime = (executeAtMs: number) =>
  new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(executeAtMs));

const filterAndTransformWithMap = (
  history: ConversationWithSoM[],
): Message[] => {
  return history
    .map((conv) => {
      if (conv.from === 'human' && conv.value && conv.value !== '<image>') {
        return {
          from: conv.from,
          value: conv.value,
        };
      } else if (conv.from === 'gpt' && conv.predictionParsed?.length) {
        const finished = conv.predictionParsed.find(
          (p) => p.action_type === 'finished' && p.action_inputs?.content,
        );
        if (finished) {
          return {
            from: conv.from,
            value: finished.action_inputs!.content!,
          };
        }

        const callUser = conv.predictionParsed.find(
          (p) => p.action_type === 'call_user' && p.thought,
        );
        if (callUser) {
          return {
            from: conv.from,
            value: callUser.thought!,
          };
        }
        return undefined;
      } else if (
        conv.from === 'gpt' &&
        conv.value?.trim() &&
        conv.value !== '<image>'
      ) {
        return {
          from: conv.from,
          value: conv.value,
        };
      } else {
        return undefined;
      }
    })
    .filter((msg): msg is Message => msg !== undefined);
};

export const useRunAgent = () => {
  const { settings } = useSetting();
  const { ensurePermissions } = usePermissions();

  const run = async (
    sessionId: string,
    value: string,
    history: ConversationWithSoM[],
    callback: () => void = () => {},
  ) => {
    const operator = settings.operator;
    if (
      (operator === Operator.LocalBrowser ||
        operator === Operator.LocalComputer) &&
      !(ensurePermissions?.accessibility && ensurePermissions?.screenCapture)
    ) {
      const permissionsText = [
        !ensurePermissions?.screenCapture ? '屏幕捕获' : '',
        !ensurePermissions?.accessibility ? '辅助功能' : '',
      ]
        .filter(Boolean)
        .join('、');

      toast.warning(`请授予所需权限：${permissionsText}`);
      return;
    }

    const startedAtMs = Date.now();

    const initialMessages: Conversation[] = [
      {
        from: 'human',
        value,
        timing: { start: startedAtMs, end: startedAtMs, cost: 0 },
      },
    ];
    const currentState = getState();
    const currentMessages =
      currentState.activeSessionId === sessionId ? currentState.messages : [];

    const sessionHistory = filterAndTransformWithMap(history);
    const scheduledIntent = parseScheduledTaskIntent(value);

    if (scheduledIntent) {
      const scheduledTask = await api.scheduleAgentRun({
        sessionId,
        instruction: value,
        sessionHistoryMessages: sessionHistory,
      });

      const scheduledMessages =
        createScheduledTaskPreviewMessages(scheduledTask) as Conversation[];

      await Promise.all([
        api.setInstructions({ instructions: value }),
        api.setMessages({
          sessionId,
          messages: [...currentMessages, ...scheduledMessages],
        }),
        api.setSessionHistoryMessages({
          messages: sessionHistory,
        }),
      ]);
      void useScheduledTaskStore.getState().refreshTasks({ silent: true });

      toast.success(
        `已安排在 ${formatScheduledTime(scheduledTask.executeAtMs)} 执行`,
      );
      callback();
      return;
    }

    await Promise.all([
      api.setInstructions({ instructions: value }),
      api.setMessages({
        sessionId,
        messages: [...currentMessages, ...initialMessages],
      }),
      api.setSessionHistoryMessages({
        messages: sessionHistory,
      }),
    ]);

    await api.runAgent({ sessionId, instructionTimingStartMs: startedAtMs });

    callback();
  };

  const stopAgentRuning = async (callback: () => void = () => {}) => {
    await api.stopRun();
    callback();
  };

  return { run, stopAgentRuning };
};
