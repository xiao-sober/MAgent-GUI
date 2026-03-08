import { MessageCirclePlus } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Badge } from '@renderer/components/ui/badge';
import { Card } from '@renderer/components/ui/card';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@renderer/components/ui/tabs';
import { Button } from '@renderer/components/ui/button';
import { SidebarTrigger, useSidebar } from '@renderer/components/ui/sidebar';
import { NavHeader } from '@renderer/components/Detail/NavHeader';
import { ScrollArea } from '@renderer/components/ui/scroll-area';

import { useStore } from '@renderer/hooks/useStore';
import { useScheduledTasks } from '@renderer/hooks/useScheduledTasks';
import { useSession } from '@renderer/hooks/useSession';
import Prompts from '../../components/Prompts';
import { IMAGE_PLACEHOLDER } from '@ui-tars/shared/constants';
import {
  AssistantTextMessage,
  ErrorMessage,
  HumanTextMessage,
  LoadingText,
  ScreenshotMessage,
} from '../../components/RunMessages/Messages';
import ThoughtChain from '../../components/ThoughtChain';
import { api } from '../../api';
import ImageGallery from '../../components/ImageGallery';
import { PredictionParsed, StatusEnum } from '@ui-tars/shared/types';
import { RouterState } from '../../typings';
import ChatInput from '../../components/ChatInput';
import { NavDialog } from '../../components/AlertDialog/navDialog';
import {
  checkVLMSettings,
  LocalSettingsDialog,
} from '../../components/Settings/local';
import ScheduledTasksPanel from '../../components/ScheduledTasksPanel';
import { sleep } from '@ui-tars/shared/utils';
import { Operator } from '@main/store/types';
import {
  findBestImageMessageIndex,
  findMatchedMessageIndex,
  findRunStartIndex,
} from '@renderer/utils/replayFocus';
import { cn } from '@renderer/utils';

const getFinishedContent = (predictionParsed?: PredictionParsed[]) =>
  predictionParsed?.find(
    (step) =>
      step.action_type === 'finished' &&
      typeof step.action_inputs?.content === 'string' &&
      step.action_inputs.content.trim() !== '',
  )?.action_inputs?.content as string | undefined;

type ReplayRun = NonNullable<
  Awaited<ReturnType<typeof api.recordsGetKnowledgeBaseRun>>
>;

const LocalOperator = () => {
  const locationState = useLocation().state as RouterState | null;
  const state =
    locationState ||
    ({
      operator: Operator.LocalComputer,
      sessionId: '',
      from: 'history',
    } satisfies RouterState);
  const navigate = useNavigate();
  const { setOpen } = useSidebar();

  const {
    status,
    messages = [],
    thinking,
    errorMsg,
    activeSessionId,
  } = useStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const suggestions: string[] = [];
  const [selectImg, setSelectImg] = useState<number | undefined>(undefined);
  const [initId, setInitId] = useState('');
  const [focusedRun, setFocusedRun] = useState<ReplayRun | null>(null);
  const [focusedMessageIndex, setFocusedMessageIndex] = useState<
    number | undefined
  >(undefined);
  const [focusNotice, setFocusNotice] = useState<string | null>(null);
  const [resolvedFocusKey, setResolvedFocusKey] = useState('');
  const {
    currentSessionId,
    setActiveSession,
    updateMessages,
    createSession,
    chatMessages,
  } = useSession();
  const [pendingAction, setPendingAction] = useState<'newChat' | 'back' | null>(
    null,
  );
  const [isNavDialogOpen, setNavDialogOpen] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const { activeTaskCount } = useScheduledTasks(state.sessionId);
  const isSessionRunActive = activeSessionId === state.sessionId;
  const focusTargetKey = `${state.sessionId}:${state.focusRunId || ''}:${state.focusStepSeq || ''}`;

  useEffect(() => {
    const update = async () => {
      if (state.sessionId) {
        await setActiveSession(state.sessionId);
        setInitId(state.sessionId);
      }
    };
    update();
    setOpen(false);
  }, [state.sessionId]);

  useEffect(() => {
    if (initId !== state.sessionId) {
      return;
    }

    if (
      state.sessionId &&
      currentSessionId &&
      state.sessionId !== currentSessionId
    ) {
      return;
    }

    if (activeSessionId !== state.sessionId) {
      return;
    }

    if (messages.length) {
      const existingMessagesSet = new Set(
        chatMessages.map(
          (msg) => `${msg.value}-${msg.from}-${msg.timing?.start}`,
        ),
      );
      const newMessages = messages.filter(
        (msg) =>
          !existingMessagesSet.has(
            `${msg.value}-${msg.from}-${msg.timing?.start}`,
          ),
      );
      const allMessages = [...chatMessages, ...newMessages];

      updateMessages(state.sessionId, allMessages);
    }
  }, [
    initId,
    state.sessionId,
    currentSessionId,
    activeSessionId,
    chatMessages.length,
    messages.length,
  ]);

  useEffect(() => {
    setTimeout(() => {
      containerRef.current?.scrollIntoView(false);
    }, 100);
  }, [chatMessages.length, isSessionRunActive, thinking, errorMsg]);

  useEffect(() => {
    setFocusedRun(null);
    setFocusedMessageIndex(undefined);
    setFocusNotice(null);
    setResolvedFocusKey('');

    if (!state.focusRunId) {
      return;
    }

    let cancelled = false;
    void api
      .recordsGetKnowledgeBaseRun({ runId: state.focusRunId })
      .then((run) => {
        if (cancelled) return;
        setFocusedRun(run ?? null);
        if (!run) {
          setFocusNotice(
            'Opened session, but the matched KB run is unavailable.',
          );
        }
      })
      .catch((error) => {
        if (cancelled) return;
        console.error('recordsGetKnowledgeBaseRun failed', error);
        setFocusNotice(
          'Opened session, but the matched KB run could not be loaded.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [state.focusRunId, state.sessionId]);

  useEffect(() => {
    if (!state.focusRunId || !focusedRun) {
      return;
    }
    if (!chatMessages.length) {
      return;
    }
    if (currentSessionId !== state.sessionId) {
      return;
    }
    if (resolvedFocusKey === focusTargetKey) {
      return;
    }

    const runStartIndex = findRunStartIndex(
      chatMessages,
      focusedRun.conversations,
    );
    if (runStartIndex == null) {
      setFocusNotice(
        'Opened session, but the exact KB step could not be positioned in the merged history.',
      );
      setResolvedFocusKey(focusTargetKey);
      return;
    }

    const runMessageIndex =
      findMatchedMessageIndex(focusedRun.conversations, state.focusStepSeq) ??
      0;
    const globalMessageIndex = runStartIndex + runMessageIndex;
    const bestImageIndex = findBestImageMessageIndex(
      chatMessages,
      globalMessageIndex,
    );

    setFocusedMessageIndex(globalMessageIndex);
    setSelectImg(bestImageIndex);
    setFocusNotice(
      `Focused from KB result: run #${focusedRun.runSeq}, step ${state.focusStepSeq ?? 1}.`,
    );
    setResolvedFocusKey(focusTargetKey);
  }, [
    chatMessages,
    currentSessionId,
    focusTargetKey,
    focusedRun,
    resolvedFocusKey,
    state.focusRunId,
    state.focusStepSeq,
    state.sessionId,
  ]);

  useEffect(() => {
    if (focusedMessageIndex == null) {
      return;
    }

    const target = messageRefs.current[focusedMessageIndex];
    if (!target) {
      return;
    }

    const timer = window.setTimeout(() => {
      target.scrollIntoView({
        block: 'center',
        behavior: 'smooth',
      });
    }, 120);

    return () => {
      window.clearTimeout(timer);
    };
  }, [focusedMessageIndex, chatMessages.length]);

  const handleSelect = async (suggestion: string) => {
    await api.setInstructions({ instructions: suggestion });
  };

  const handleImageSelect = async (index: number) => {
    setSelectImg(index);
  };

  // check status before nav
  const needsConfirm =
    isSessionRunActive &&
    (status === StatusEnum.RUNNING ||
      status === StatusEnum.CALL_USER ||
      status === StatusEnum.PAUSE);

  const onNewChat = useCallback(async () => {
    const session = await createSession('新会话', {
      operator: state.operator,
    });

    navigate('/local', {
      state: {
        operator: state.operator,
        sessionId: session?.id,
        from: 'new',
      },
    });
  }, []);

  const onBack = useCallback(async () => {
    navigate('/');
  }, []);

  const handleNewChat = useCallback(() => {
    if (needsConfirm) {
      setPendingAction('newChat');
      setNavDialogOpen(true);
    } else {
      onNewChat();
    }
  }, [needsConfirm]);

  const handleBack = useCallback(() => {
    if (needsConfirm) {
      setPendingAction('back');
      setNavDialogOpen(true);
    } else {
      onBack();
    }
  }, [needsConfirm]);

  const onConfirm = useCallback(async () => {
    await api.stopRun();
    await api.clearHistory();

    if (pendingAction === 'newChat') {
      await onNewChat();
    } else if (pendingAction === 'back') {
      await onBack();
    }
    setPendingAction(null);
    setNavDialogOpen(false);
  }, [pendingAction]);

  const onCancel = useCallback(() => {
    setPendingAction(null);
    setNavDialogOpen(false);
  }, []);

  const handleLocalSettingsSubmit = async () => {
    setLocalOpen(false);

    await sleep(200);
  };

  const handleLocalSettingsClose = () => {
    setLocalOpen(false);
  };

  const checkVLM = async () => {
    const hasVLM = await checkVLMSettings();

    if (hasVLM) {
      return true;
    } else {
      setLocalOpen(true);
      return false;
    }
  };

  const renderChatList = () => {
    return (
      <ScrollArea className="h-full px-4">
        <div ref={containerRef}>
          {focusNotice ? (
            <div className="mx-1 mb-4 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
              {focusNotice}
            </div>
          ) : null}

          {!chatMessages?.length && suggestions?.length > 0 && (
            <Prompts suggestions={suggestions} onSelect={handleSelect} />
          )}

          {chatMessages?.map((message, idx) => {
            const isFocused = idx === focusedMessageIndex;

            if (message?.from === 'human') {
              return (
                <div
                  key={`message-${idx}`}
                  ref={(node) => {
                    messageRefs.current[idx] = node;
                  }}
                  className={cn(
                    'rounded-xl border border-transparent px-2 py-1 transition-colors',
                    isFocused && 'border-primary/50 bg-primary/5',
                  )}
                >
                  {message?.value === IMAGE_PLACEHOLDER ? (
                    <ScreenshotMessage onClick={() => handleImageSelect(idx)} />
                  ) : (
                    <HumanTextMessage text={message?.value} />
                  )}
                </div>
              );
            }

            const { predictionParsed, screenshotBase64WithElementMarker } =
              message;

            // Find the finished step (VL 1.5 Model)
            const finishedStep = getFinishedContent(predictionParsed);
            const assistantText =
              finishedStep ||
              (!predictionParsed?.length && message.value?.trim()
                ? message.value
                : '');

            return (
              <div
                key={idx}
                ref={(node) => {
                  messageRefs.current[idx] = node;
                }}
                className={cn(
                  'rounded-xl border border-transparent px-2 py-1 transition-colors',
                  isFocused && 'border-primary/50 bg-primary/5',
                )}
              >
                {predictionParsed?.length ? (
                  <ThoughtChain
                    steps={predictionParsed}
                    hasSomImage={!!screenshotBase64WithElementMarker}
                    onClick={() => handleImageSelect(idx)}
                  />
                ) : null}

                {!!assistantText && (
                  <AssistantTextMessage text={assistantText} />
                )}
              </div>
            );
          })}

          {isSessionRunActive && thinking && <LoadingText text={'思考中...'} />}
          {isSessionRunActive && errorMsg && <ErrorMessage text={errorMsg} />}
        </div>
      </ScrollArea>
    );
  };

  return (
    <div className="flex flex-col w-full h-full">
      <NavHeader
        title={
          state.operator === Operator.LocalBrowser ? '浏览器操控' : '电脑操控'
        }
        onBack={handleBack}
      ></NavHeader>
      <div className="px-6 pb-6 pt-4 flex flex-1 gap-6">
        <Card className="flex-1 basis-2/5 px-0 py-4 gap-4 h-[calc(100vh-76px)] overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between w-full px-4 pb-3 border-b border-border/50">
            <SidebarTrigger
              variant="secondary"
              className="size-8"
            ></SidebarTrigger>
            <Button variant="outline" size="sm" onClick={handleNewChat}>
              <MessageCirclePlus />
              新对话
            </Button>
          </div>
          {renderChatList()}
          <ChatInput
            disabled={false}
            operator={state.operator}
            sessionId={state.sessionId}
            checkBeforeRun={checkVLM}
          />
        </Card>
        <Card className="flex-1 basis-3/5 p-4 h-[calc(100vh-76px)] overflow-hidden rounded-2xl">
          <Tabs defaultValue="screenshot" className="flex-1">
            <TabsList>
              <TabsTrigger value="screenshot">屏幕截图</TabsTrigger>
              <TabsTrigger value="tasks" className="gap-2">
                定时任务
                {activeTaskCount > 0 ? (
                  <Badge variant="outline" className="px-1.5 py-0">
                    {activeTaskCount}
                  </Badge>
                ) : null}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="screenshot">
              <ImageGallery
                messages={chatMessages}
                selectImgIndex={selectImg}
              />
            </TabsContent>
            <TabsContent value="tasks" className="h-full">
              <ScheduledTasksPanel
                sessionId={state.sessionId}
                className="h-full"
              />
            </TabsContent>
          </Tabs>
        </Card>
      </div>
      <NavDialog
        open={isNavDialogOpen}
        onOpenChange={onCancel}
        onConfirm={onConfirm}
      />
      <LocalSettingsDialog
        isOpen={localOpen}
        onSubmit={handleLocalSettingsSubmit}
        onClose={handleLocalSettingsClose}
      />
    </div>
  );
};

export default LocalOperator;
