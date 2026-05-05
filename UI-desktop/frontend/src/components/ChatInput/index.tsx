/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { IMAGE_PLACEHOLDER } from '@ui-tars/shared/constants';
import { Conversation, StatusEnum } from '@ui-tars/shared/types';

import { useRunAgent } from '@renderer/hooks/useRunAgent';
import { useStore } from '@renderer/hooks/useStore';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@renderer/components/ui/tooltip';
import { Button } from '@renderer/components/ui/button';
import { api } from '@renderer/api';

import { Play, Send, Square, Loader2, Mic, MicOff } from 'lucide-react';
import { Textarea } from '@renderer/components/ui/textarea';
import { useSession } from '@renderer/hooks/useSession';

import { Operator } from '@main/store/types';
import { useSetting } from '../../hooks/useSetting';
import { useRealtimeAsr } from '@renderer/hooks/useRealtimeAsr';
import {
  buildGuidedFallbackReply,
  shouldUseGuidedFallback,
} from '@renderer/utils/assistantFallback';

const ChatInput = ({
  operator,
  sessionId,
  disabled,
  checkBeforeRun,
}: {
  operator: Operator;
  sessionId: string;
  disabled: boolean;
  checkBeforeRun?: () => Promise<boolean>;
}) => {
  const {
    status,
    instructions: savedInstructions,
    messages,
    restUserData,
    activeSessionId,
  } = useStore();
  const [localInstructions, setLocalInstructions] = useState('');
  const { run, stopAgentRuning } = useRunAgent();
  const { getSession, updateSession, chatMessages } = useSession();
  const { settings, updateSetting } = useSetting();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const running = status === StatusEnum.RUNNING;
  const isStoreSessionActive = activeSessionId === sessionId;
  const isCurrentSessionRunning = running && isStoreSessionActive;
  const scopedInstructions = isStoreSessionActive ? savedInstructions : '';
  const scopedMessages = isStoreSessionActive ? messages : chatMessages;
  const scopedRestUserData = isStoreSessionActive ? restUserData : null;
  const {
    listening: asrListening,
    starting: asrStarting,
    text: asrText,
    start: startAsr,
    stop: stopAsr,
  } = useRealtimeAsr();
  const asrBaseRef = useRef('');

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  }, []);

  useEffect(() => {
    if (status === StatusEnum.INIT) {
      return;
    }
  }, [status]);

  useEffect(() => {
    switch (operator) {
      case Operator.LocalComputer:
        updateSetting({ ...settings, operator: Operator.LocalComputer });
        break;
      case Operator.LocalBrowser:
        updateSetting({ ...settings, operator: Operator.LocalBrowser });
        break;
      default:
        updateSetting({ ...settings, operator: Operator.LocalComputer });
        break;
    }
  }, [operator]);

  const getInstantInstructions = () => {
    if (localInstructions?.trim()) {
      return localInstructions;
    }
    if (isCallUser && scopedInstructions?.trim()) {
      return scopedInstructions;
    }
    return '';
  };

  // console.log('running', 'status', status, running);

  const appendGuidedFallback = async (instructionText: string) => {
    const startedAtMs = Date.now();
    const reply = buildGuidedFallbackReply(operator);

    const newMessages: Conversation[] = [
      {
        from: 'human',
        value: instructionText,
        timing: { start: startedAtMs, end: startedAtMs, cost: 0 },
      },
      {
        from: 'gpt',
        value: reply,
        timing: { start: startedAtMs, end: startedAtMs, cost: 0 },
      },
    ];

    await Promise.all([
      api.setInstructions({ instructions: instructionText }),
      api.setMessages({
        sessionId,
        messages: [...(scopedMessages || []), ...newMessages],
      }),
    ]);

    setLocalInstructions('');
  };

  const startRun = async () => {
    const instructions = getInstantInstructions();
    if (!instructions) {
      return;
    }

    if (!isCallUser && shouldUseGuidedFallback(instructions)) {
      await appendGuidedFallback(instructions);
      return;
    }

    if (checkBeforeRun) {
      const checked = await checkBeforeRun();

      if (!checked) {
        return;
      }
    }

    if (asrListening) {
      await stopAsr();
    }

    console.log('startRun', instructions, scopedRestUserData);

    const history = chatMessages;

    const session = await getSession(sessionId);
    await updateSession(sessionId, {
      name: instructions,
      meta: {
        ...session!.meta,
        ...(scopedRestUserData || {}),
      },
    });

    run(sessionId, instructions, history, () => {
      setLocalInstructions('');
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) {
      return;
    }
    if (asrListening || asrStarting) {
      return;
    }

    // `enter` to submit
    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.metaKey &&
      getInstantInstructions()
    ) {
      e.preventDefault();

      startRun();
    }
  };

  const isCallUser = useMemo(
    () => status === StatusEnum.CALL_USER && isStoreSessionActive,
    [isStoreSessionActive, status],
  );

  const lastHumanMessage =
    [...(scopedMessages || [])]
      .reverse()
      .find((m) => m?.from === 'human' && m?.value !== IMAGE_PLACEHOLDER)
      ?.value || '';

  const stopRun = async () => {
    await stopAgentRuning(() => {
      setLocalInstructions('');
    });
    await api.clearHistory();
  };

  useEffect(() => {
    if (!asrListening) {
      return;
    }
    if (!asrText) {
      return;
    }

    const base = asrBaseRef.current;
    const joined = base
      ? `${base}${base.endsWith('\n') || base.endsWith(' ') ? '' : ' '}${asrText}`
      : asrText;
    setLocalInstructions(joined);
  }, [asrListening, asrText]);

  const toggleAsr = async () => {
    if (running || disabled || asrStarting) return;

    if (asrListening) {
      await stopAsr();
      return;
    }

    asrBaseRef.current = localInstructions;
    try {
      await startAsr({ language: 'zh' });
    } catch {
      // toast is already handled in hook
    }
  };

  const renderButton = () => {
    if (isCurrentSessionRunning) {
      return (
        <Button
          variant="secondary"
          size="icon"
          className="h-8 w-8"
          onClick={stopRun}
        >
          <Square className="h-4 w-4" />
        </Button>
      );
    }

    if (isCallUser && !localInstructions) {
      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="secondary"
                size="icon"
                className="h-8 w-8 bg-pink-100 hover:bg-pink-200 text-pink-500 border-pink-200"
                onClick={startRun}
                disabled={
                  !getInstantInstructions() ||
                  asrListening ||
                  asrStarting
                }
              >
                <Play className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p className="whitespace-pre-line">
                当智能体请求你接管（CALL_USER）时，请在完成操作后发送你的最终指令。
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      );
    }

    return (
      <Button
        variant="secondary"
        size="icon"
        className="h-8 w-8"
        onClick={startRun}
        disabled={
          !getInstantInstructions() ||
          disabled ||
          running ||
          asrListening ||
          asrStarting
        }
      >
        <Send className="h-4 w-4" />
      </Button>
    );
  };

  return (
    <div className="px-4 w-full">
      <div className="flex flex-col space-y-4">
        <div className="relative w-full">
          {running && !isStoreSessionActive ? (
            <div className="mb-3 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              另一个会话中的任务正在执行；当前会话暂时不能发起新任务。
            </div>
          ) : null}
          <Textarea
            ref={textareaRef}
            placeholder={
              isCallUser && scopedInstructions
                ? `${scopedInstructions}`
                : isCurrentSessionRunning &&
                    lastHumanMessage &&
                    scopedMessages?.length > 1
                  ? lastHumanMessage
                  : '今天我能帮你做什么？'
            }
            className="min-h-[120px] rounded-2xl resize-none px-4 pb-16"
            value={localInstructions}
            disabled={running || disabled}
            readOnly={asrListening}
            onChange={(e) => setLocalInstructions(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <div className="absolute right-4 bottom-4 flex items-center gap-2">
            {running && (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            )}
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    className={`h-8 w-8 ${
                      asrListening
                        ? 'bg-blue-100 hover:bg-blue-200 text-blue-600 border-blue-200'
                        : ''
                    }`}
                    onClick={toggleAsr}
                    disabled={running || disabled || asrStarting}
                  >
                    {asrListening ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>
                    {asrListening ? '停止语音输入' : '语音输入（实时转文字）'}
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {renderButton()}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChatInput;
