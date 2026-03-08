/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import assert from 'assert';

import { logger } from '@main/logger';
import { StatusEnum } from '@ui-tars/shared/types';
import { type ConversationWithSoM } from '@main/shared/types';
import { GUIAgent, type GUIAgentConfig } from '@ui-tars/sdk';
import { markClickPosition } from '@main/utils/image';
import { UTIOService } from '@main/services/utio';
import { NutJSElectronOperator } from '../agent/operator';
import { DefaultBrowserOperator } from '@ui-tars/operator-browser';
import { showPredictionMarker } from '@main/window/ScreenMarker';
import { SettingStore } from '@main/store/setting';
import { AppState, Operator } from '@main/store/types';
import { GUIAgentManager } from '../ipcRoutes/agent';
import { checkBrowserAvailability } from './browserCheck';
import {
  getModelVersion,
  getSpByModelVersion,
  beforeAgentRun,
  afterAgentRun,
  getLocalBrowserSearchEngine,
} from '../utils/agent';
import { UITarsModelConfig } from '@ui-tars/sdk/core';
import { recordsService } from '@main/services/records/recordsService';
import { knowledgeBaseService } from '@main/services/kb/knowledgeBaseService';
import { createAgentInstructionPlan } from './instructionPlanner';

const buildKbGuideBlock = (params: {
  language: 'zh' | 'en';
  results: any[];
  maxItems?: number;
}) => {
  const maxItems = Math.max(1, Math.min(8, params.maxItems ?? 4));
  const items = (params.results || []).slice(0, maxItems);
  if (!items.length) return '';

  const lines: string[] = [];
  const isZh = params.language === 'zh';
  lines.push(isZh ? '## 检索到的经验（知识库）' : '## Retrieved Experience (Knowledge Base)');
  lines.push(
    isZh
      ? [
          '下面是从本地知识库检索到的相似历史操作片段。',
          '仅作为参考：当前界面可能不同。',
          '如果界面不匹配，请以当前截图/可见证据为准，调整下一步动作。',
          '涉及删除/付款等高风险操作时，请先向用户确认再继续。',
        ].join('')
      : [
          'Below are similar past operation snippets retrieved from your local knowledge base.',
          'Use them as guidance only; the current UI may differ.',
          'If the UI does not match, rely on current visual evidence and adapt the next action.',
          'For destructive/paid actions, ask the user for confirmation before proceeding.',
        ].join(' '),
  );
  lines.push('');

  for (const [idx, r] of items.entries()) {
    const score =
      typeof r?.score === 'number' && Number.isFinite(r.score)
        ? r.score.toFixed(3)
        : null;
    const startedAt =
      typeof r?.run_started_at_ms === 'number' && Number.isFinite(r.run_started_at_ms)
        ? new Date(r.run_started_at_ms).toISOString().replace('T', ' ').slice(0, 19)
        : null;
    const title = String(r?.instruction_text || r?.doc_id || '').trim();
    const stepSeq =
      typeof r?.step_seq === 'number' && Number.isFinite(r.step_seq)
        ? r.step_seq
        : null;

    const actionTypes = Array.isArray(r?.action_types)
      ? (r.action_types as unknown[])
          .filter((x) => typeof x === 'string' && x)
          .slice(0, 12)
          .join(' → ')
      : '';

    const summaryRaw = String(r?.assistant_summary || '').trim();
    const summary =
      summaryRaw.length > 260 ? summaryRaw.slice(0, 260).trimEnd() + '…' : summaryRaw;

    const headParts = [
      `[${idx + 1}]`,
      title ? (isZh ? `任务: ${title}` : `Task: ${title}`) : '',
      startedAt ? (isZh ? `时间: ${startedAt}` : `Time: ${startedAt}`) : '',
      score ? (isZh ? `相似度: ${score}` : `Score: ${score}`) : '',
      stepSeq != null ? (isZh ? `步骤: ${stepSeq}` : `Step: ${stepSeq}`) : '',
    ].filter(Boolean);
    lines.push('- ' + headParts.join(' | '));
    if (actionTypes) lines.push(`  ${isZh ? '动作' : 'Actions'}: ${actionTypes}`);
    if (summary) lines.push(`  ${isZh ? '提示' : 'Hint'}: ${summary}`);
    lines.push('');
  }

  lines.push(isZh ? '## 经验片段结束' : '## End of Retrieved Experience');

  return lines.join('\n');
};

export const runAgent = async (
  setState: (state: AppState) => void,
  getState: () => AppState,
) => {
  logger.info('runAgent');
  const settings = SettingStore.getStore();
  const { instructions, abortController } = getState();
  assert(instructions, 'instructions is required');

  const language = settings.language ?? 'en';
  const instructionPlan = createAgentInstructionPlan({
    instruction: instructions,
    language,
  });
  const executionInstruction = instructionPlan.executionInstruction;

  logger.info('settings.operator', settings.operator);

  // Kick off KB retrieval early (non-blocking). We'll await it before starting the model run.
  const kbGuidePromise = knowledgeBaseService
    .search({ text: instructionPlan.taskInstruction, topK: 5 })
    .catch((error) => {
      logger.info('[KB][guide] search failed; continuing without guide', {
        error: error instanceof Error ? error.message : String(error),
      });
      return { results: [] as any[] } as any;
    });

  const handleData: GUIAgentConfig<NutJSElectronOperator>['onData'] = async ({
    data,
  }) => {
    const lastConv = getState().messages[getState().messages.length - 1];
    const { status, conversations, ...restUserData } = data;
    logger.info('[onGUIAgentData] status', status, conversations.length);

    // add SoM to conversations
    const conversationsWithSoM: ConversationWithSoM[] = await Promise.all(
      conversations.map(async (conv) => {
        const { screenshotContext, predictionParsed } = conv;
        if (
          lastConv?.screenshotBase64 &&
          screenshotContext?.size &&
          predictionParsed
        ) {
          const screenshotBase64WithElementMarker = await markClickPosition({
            screenshotContext,
            base64: lastConv?.screenshotBase64,
            parsed: predictionParsed,
          }).catch((e) => {
            logger.error('[markClickPosition error]:', e);
            return '';
          });
          return {
            ...conv,
            screenshotBase64WithElementMarker,
          };
        }
        return conv;
      }),
    ).catch((e) => {
      logger.error('[conversationsWithSoM error]:', e);
      return conversations;
    });

    // Persist to MySQL (non-blocking, queued).
    conversationsWithSoM.forEach((conv) => {
      void recordsService.appendConversation(conv);
    });

    // Persist to local Knowledge Base (non-blocking, queued).
    knowledgeBaseService.appendConversations(conversationsWithSoM);

    const {
      screenshotBase64,
      predictionParsed,
      screenshotContext,
      screenshotBase64WithElementMarker,
      ...rest
    } = conversationsWithSoM?.[conversationsWithSoM.length - 1] || {};
    logger.info(
      '[onGUIAgentData] ======data======\n',
      predictionParsed,
      screenshotContext,
      rest,
      status,
      '\n========',
    );

    if (
      settings.operator === Operator.LocalComputer &&
      predictionParsed?.length &&
      screenshotContext?.size &&
      !abortController?.signal?.aborted
    ) {
      showPredictionMarker(predictionParsed, screenshotContext);
    }

    setState({
      ...getState(),
      status,
      restUserData,
      messages: [...(getState().messages || []), ...conversationsWithSoM],
    });
  };

  let operator: NutJSElectronOperator | DefaultBrowserOperator =
    new NutJSElectronOperator();

  switch (settings.operator) {
    case Operator.LocalComputer:
      operator = new NutJSElectronOperator();
      break;
    case Operator.LocalBrowser:
      await checkBrowserAvailability();
      const { browserAvailable } = getState();
      if (!browserAvailable) {
        setState({
          ...getState(),
          status: StatusEnum.ERROR,
          errorMsg:
            'Browser is not available. Please install Chrome and try again.',
        });
        return;
      }

      operator = await DefaultBrowserOperator.getInstance(
        false,
        false,
        false,
        getState().status === StatusEnum.CALL_USER,
        getLocalBrowserSearchEngine(settings.searchEngineForBrowser),
      );
      break;
    default:
      // Fallback to local computer operator.
      operator = new NutJSElectronOperator();
      break;
  }

  const modelVersion = getModelVersion(settings.vlmProvider);
  const modelConfig: UITarsModelConfig = {
    baseURL: settings.vlmBaseUrl,
    apiKey: settings.vlmApiKey,
    model: settings.vlmModelName,
    useResponsesApi: settings.useResponsesApi,
  };
  const modelAuthHdrs: Record<string, string> = {};

  const systemPrompt = getSpByModelVersion(
    modelVersion,
    language,
    settings.vlmProvider,
  );

  let kbGuideBlock = '';
  try {
    const kbResp = await Promise.race([
      kbGuidePromise,
      new Promise<{ results: any[] }>((resolve) =>
        setTimeout(() => resolve({ results: [] }), 20_000),
      ),
    ]);

    const guideBlock = buildKbGuideBlock({
      language,
      results: (kbResp as any)?.results || [],
      maxItems: 4,
    });
    if (guideBlock) {
      kbGuideBlock = guideBlock;
      logger.info('[KB][guide] injected', {
        results: ((kbResp as any)?.results || []).length,
      });
    } else {
      logger.info('[KB][guide] no results');
    }
  } catch (error) {
    logger.info('[KB][guide] injection skipped', {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  const guiAgent = new GUIAgent({
    model: modelConfig,
    systemPrompt: systemPrompt,
    logger,
    signal: abortController?.signal,
    operator: operator!,
    onData: handleData,
    onError: (params) => {
      const { error } = params;
      logger.error('[onGUIAgentError]', settings, error);
      setState({
        ...getState(),
        status: StatusEnum.ERROR,
        errorMsg: JSON.stringify({
          status: error?.status,
          message: error?.message,
          stack: error?.stack,
        }),
      });
    },
    retry: {
      model: {
        maxRetries: 5,
      },
      screenshot: {
        maxRetries: 5,
      },
      execute: {
        maxRetries: 1,
      },
    },
    maxLoopCount: settings.maxLoopCount,
    loopIntervalInMs: settings.loopIntervalInMs,
    uiTarsVersion: modelVersion,
  });

  GUIAgentManager.getInstance().setAgent(guiAgent);
  UTIOService.getInstance().sendInstruction(executionInstruction);

  const { sessionHistoryMessages } = getState();
  const sessionHistoryMessagesWithKbGuide = kbGuideBlock
    ? [
        ...sessionHistoryMessages,
        {
          from: 'human' as const,
          value: kbGuideBlock,
        },
      ]
    : sessionHistoryMessages;

  beforeAgentRun(settings.operator);

  const startTime = Date.now();

  await guiAgent
    .run(executionInstruction, sessionHistoryMessagesWithKbGuide, modelAuthHdrs)
    .catch((e) => {
      logger.error('[runAgentLoop error]', e);
      setState({
        ...getState(),
        status: StatusEnum.ERROR,
        errorMsg: e.message,
      });
    });

  logger.info('[runAgent Totoal cost]: ', (Date.now() - startTime) / 1000, 's');

  afterAgentRun(settings.operator);
};
