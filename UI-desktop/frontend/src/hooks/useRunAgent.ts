/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { toast } from 'sonner';

import { Conversation } from '@ui-tars/shared/types';
import { getState } from '@renderer/hooks/useStore';

import { usePermissions } from './usePermissions';
import { useSetting } from './useSetting';
import { api } from '@renderer/api';
import type { ConversationWithSoM } from '@main/shared/types';
import { Message } from '@ui-tars/shared/types';
import { Operator } from '@main/store/types';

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
  // const dispatch = useDispatch();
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
      (operator === Operator.LocalBrowser || Operator.LocalComputer) &&
      !(ensurePermissions?.accessibility && ensurePermissions?.screenCapture)
    ) {
      const permissionsText = [
        !ensurePermissions?.screenCapture ? '屏幕捕获' : '',
        !ensurePermissions?.accessibility ? '辅助功能' : '',
      ]
        .filter(Boolean)
        .join('、');

      toast.warning(`请授予所需权限（${permissionsText}）`);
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
    const currentMessages = getState().messages;
    console.log('initialMessages', initialMessages, currentMessages.length);

    const sessionHistory = filterAndTransformWithMap(history);

    // console.log('sessionHistory', sessionHistory);

    await Promise.all([
      api.setInstructions({ instructions: value }),
      api.setMessages({ messages: [...currentMessages, ...initialMessages] }),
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
