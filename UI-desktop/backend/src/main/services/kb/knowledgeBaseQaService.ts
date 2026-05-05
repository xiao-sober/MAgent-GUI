import { OpenAI } from 'openai';
import type { Responses } from 'openai/resources/responses/responses';

import { logger } from '@main/logger';
import { recordsService, type RecordsKnowledgeBaseRun } from '@main/services/records/recordsService';
import { SettingStore } from '@main/store/setting';

import { knowledgeBaseService } from './knowledgeBaseService';

type RawKbSearchResult = {
  doc_id?: string;
  doc_type?: 'step' | 'chunk' | string;
  session_id?: string;
  run_id?: string;
  step_seq?: number | null;
  step_seq_start?: number | null;
  step_seq_end?: number | null;
  run_started_at_ms?: number | null;
  instruction_text?: string;
  assistant_summary?: string;
  context_text?: string | null;
  before_image_rel_path?: string | null;
  before_image_mime?: string | null;
  som_rel_path?: string | null;
  action_types?: string[];
  score?: number;
};

export interface KnowledgeBaseQaEvidence {
  citation_id?: number;
  doc_id: string;
  doc_type: 'step' | 'chunk';
  session_id: string;
  run_id: string;
  step_seq: number | null;
  step_seq_start: number | null;
  step_seq_end: number | null;
  run_started_at_ms: number | null;
  instruction_text: string;
  assistant_summary: string;
  context_text: string;
  before_image_rel_path: string | null;
  before_image_mime: string | null;
  som_rel_path: string | null;
  action_types: string[];
  score: number;
  supporting_excerpt: string;
  run_status: string | null;
}

export interface KnowledgeBaseQaAnswer {
  question: string;
  answer_markdown: string;
  citations: KnowledgeBaseQaEvidence[];
  retrieval_results: KnowledgeBaseQaEvidence[];
  warnings: string[];
}

const MAX_TOP_K = 12;
const MAX_CITATIONS = 4;
const MAX_RESULTS_PER_RUN = 2;
const MAX_EXCERPT_LENGTH = 420;
const MODEL_TIMEOUT_MS = 45_000;

function clampTopK(topK?: number) {
  if (!Number.isFinite(topK)) {
    return 8;
  }
  return Math.max(1, Math.min(MAX_TOP_K, Math.trunc(topK!)));
}

function truncateText(value: string, maxLength = MAX_EXCERPT_LENGTH) {
  const normalized = String(value || '').trim().replace(/\s+/g, ' ');
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function normalizeScore(score: unknown) {
  if (typeof score === 'number' && Number.isFinite(score)) {
    return score;
  }
  if (typeof score === 'string') {
    const parsed = Number(score);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return 0;
}

function normalizeActionTypes(actionTypes: unknown) {
  if (!Array.isArray(actionTypes)) {
    return [];
  }

  return actionTypes
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim())
    .slice(0, 12);
}

function normalizeStepSeq(value: unknown) {
  if (value == null || !Number.isFinite(Number(value))) {
    return null;
  }
  return Number(value);
}

function normalizeSearchResult(
  result: RawKbSearchResult,
): KnowledgeBaseQaEvidence {
  const stepSeq = normalizeStepSeq(result.step_seq);
  const stepSeqStart = normalizeStepSeq(result.step_seq_start) ?? stepSeq;
  const stepSeqEnd = normalizeStepSeq(result.step_seq_end) ?? stepSeqStart;

  return {
    doc_id: String(result.doc_id || ''),
    doc_type: result.doc_type === 'chunk' ? 'chunk' : 'step',
    session_id: String(result.session_id || ''),
    run_id: String(result.run_id || ''),
    step_seq: stepSeq,
    step_seq_start: stepSeqStart,
    step_seq_end: stepSeqEnd,
    run_started_at_ms:
      result.run_started_at_ms == null ||
      !Number.isFinite(Number(result.run_started_at_ms))
        ? null
        : Number(result.run_started_at_ms),
    instruction_text: String(result.instruction_text || '').trim(),
    assistant_summary: String(result.assistant_summary || '').trim(),
    context_text: String(result.context_text || '').trim(),
    before_image_rel_path: result.before_image_rel_path || null,
    before_image_mime: result.before_image_mime || null,
    som_rel_path: result.som_rel_path || null,
    action_types: normalizeActionTypes(result.action_types),
    score: normalizeScore(result.score),
    supporting_excerpt: '',
    run_status: null,
  };
}

function getEvidenceRange(evidence: Pick<
  KnowledgeBaseQaEvidence,
  'step_seq' | 'step_seq_start' | 'step_seq_end'
>) {
  const start = evidence.step_seq_start ?? evidence.step_seq;
  const end = evidence.step_seq_end ?? start;
  return {
    start,
    end,
  };
}

function rangesOverlap(
  left: Pick<KnowledgeBaseQaEvidence, 'step_seq' | 'step_seq_start' | 'step_seq_end'>,
  right: Pick<KnowledgeBaseQaEvidence, 'step_seq' | 'step_seq_start' | 'step_seq_end'>,
) {
  const leftRange = getEvidenceRange(left);
  const rightRange = getEvidenceRange(right);
  if (
    leftRange.start == null ||
    leftRange.end == null ||
    rightRange.start == null ||
    rightRange.end == null
  ) {
    return false;
  }
  return leftRange.start <= rightRange.end && rightRange.start <= leftRange.end;
}

export function selectKnowledgeBaseQaEvidence(
  results: KnowledgeBaseQaEvidence[],
  limit = MAX_CITATIONS,
) {
  const sortedResults = [...results].sort((left, right) => right.score - left.score);
  const selected: KnowledgeBaseQaEvidence[] = [];
  const seenDocIds = new Set<string>();
  const runCounts = new Map<string, number>();

  for (const result of sortedResults) {
    if (!result.doc_id || seenDocIds.has(result.doc_id)) {
      continue;
    }

    const runKey = result.run_id || result.doc_id;
    const currentRunCount = runCounts.get(runKey) || 0;
    if (currentRunCount >= MAX_RESULTS_PER_RUN) {
      continue;
    }
    if (
      selected.some(
        (existing) =>
          existing.run_id === result.run_id && rangesOverlap(existing, result),
      )
    ) {
      continue;
    }

    selected.push(result);
    seenDocIds.add(result.doc_id);
    runCounts.set(runKey, currentRunCount + 1);

    if (selected.length >= limit) {
      break;
    }
  }

  return selected;
}

function findConversationIndexForStep(
  run: RecordsKnowledgeBaseRun,
  stepSeq: number | null,
) {
  if (!stepSeq || stepSeq <= 0) {
    return -1;
  }

  let currentStep = 0;
  for (let index = 0; index < run.conversations.length; index += 1) {
    const conversation = run.conversations[index];
    if (
      conversation.role === 'gpt' &&
      Array.isArray(conversation.predictionParsed) &&
      conversation.predictionParsed.length > 0
    ) {
      currentStep += 1;
      if (currentStep === stepSeq) {
        return index;
      }
    }
  }

  return -1;
}

function getMatchedRunSteps(
  run: RecordsKnowledgeBaseRun,
  evidence: Pick<KnowledgeBaseQaEvidence, 'step_seq' | 'step_seq_start' | 'step_seq_end'>,
) {
  const { start, end } = getEvidenceRange(evidence);
  if (start == null) {
    return [] as RecordsKnowledgeBaseRun['steps'];
  }

  return run.steps.filter((step) => {
    if (end == null) {
      return step.stepSeq === start;
    }
    return step.stepSeq >= start && step.stepSeq <= end;
  });
}

export function buildKnowledgeBaseQaExcerpt(params: {
  evidence: KnowledgeBaseQaEvidence;
  run?: RecordsKnowledgeBaseRun | null;
  language: 'zh' | 'en';
}) {
  const { evidence, run, language } = params;
  const isZh = language === 'zh';
  const lines: string[] = [];
  const stepRange = getEvidenceRange(evidence);
  const hasMultiStepRange =
    stepRange.start != null &&
    stepRange.end != null &&
    stepRange.end > stepRange.start;

  const pushLine = (labelZh: string, labelEn: string, value?: string | null) => {
    const normalized = truncateText(String(value || ''));
    if (!normalized) {
      return;
    }
    lines.push(`${isZh ? labelZh : labelEn}：${normalized}`);
  };

  pushLine('任务', 'Task', evidence.instruction_text);
  if (hasMultiStepRange) {
    pushLine(
      '步骤范围',
      'Step range',
      `${stepRange.start}-${stepRange.end}`,
    );
  }

  if (run) {
    const conversationIndex = findConversationIndexForStep(
      run,
      stepRange.start ?? evidence.step_seq,
    );
    const previousHuman =
      conversationIndex >= 0
        ? [...run.conversations.slice(0, conversationIndex)]
            .reverse()
            .find(
              (conversation) =>
                conversation.role === 'human' &&
                conversation.valueText &&
                conversation.valueText !== '<image>',
            )
        : null;

    if (previousHuman?.valueText) {
      pushLine('前序用户上下文', 'Previous user context', previousHuman.valueText);
    } else if (evidence.context_text) {
      pushLine('前序用户上下文', 'Previous user context', evidence.context_text);
    }

    const matchedSteps = getMatchedRunSteps(run, evidence);
    const matchedStep = matchedSteps[matchedSteps.length - 1] || null;
    const matchedConversation =
      conversationIndex >= 0 ? run.conversations[conversationIndex] : null;
    const matchedSummary = truncateText(
      matchedSteps.length > 1
        ? matchedSteps
            .map((step) => step.assistantSummary)
            .filter(Boolean)
            .join(' -> ')
        : matchedStep?.assistantSummary ||
            matchedConversation?.valueText ||
            evidence.assistant_summary,
      MAX_EXCERPT_LENGTH,
    );

    pushLine(
      hasMultiStepRange ? '命中片段' : '命中步骤',
      hasMultiStepRange ? 'Matched segment' : 'Matched step',
      matchedSummary,
    );

    const actionSummary = [
      ...new Set(
        matchedSteps.flatMap((step) =>
          step.actions
            ?.map((action) => action.action_type)
            .filter(Boolean) || [],
        ),
      ),
    ].join(' -> ');
    pushLine('动作链', 'Action chain', actionSummary);
  } else {
    if (evidence.context_text) {
      pushLine('前序用户上下文', 'Previous user context', evidence.context_text);
    }
    pushLine(
      hasMultiStepRange ? '命中片段' : '命中步骤',
      hasMultiStepRange ? 'Matched segment' : 'Matched step',
      evidence.assistant_summary,
    );
    pushLine(
      '动作链',
      'Action chain',
      evidence.action_types.length ? evidence.action_types.join(' -> ') : '',
    );
  }

  if (!lines.length) {
    return isZh
      ? '暂无足够的知识库上下文可供回答。'
      : 'Not enough knowledge base context is available for answering.';
  }

  return truncateText(lines.join('\n'), MAX_EXCERPT_LENGTH);
}

function buildNoEvidenceAnswer(language: 'zh' | 'en') {
  if (language === 'zh') {
    return [
      '# 知识库问答结果',
      '## 结论',
      '- 当前知识库中没有检索到足够相关的证据，无法给出可靠回答。',
      '',
      '## 建议',
      '- 换一组更具体的关键词重新提问。',
      '- 如果问题依赖界面截图，可以附上一张当前页面截图后再试。',
      '- 确认知识库索引已经重建并包含相关历史任务。',
    ].join('\n');
  }

  return [
    '# Knowledge Base Answer',
    '## Conclusion',
    '- The knowledge base does not currently contain enough relevant evidence for a reliable answer.',
    '',
    '## Suggestions',
    '- Try asking again with more specific keywords.',
    '- If the question depends on UI state, attach a screenshot and retry.',
    '- Make sure the knowledge base index has been rebuilt and contains related runs.',
  ].join('\n');
}

function buildFallbackAnswer(params: {
  language: 'zh' | 'en';
  citations: KnowledgeBaseQaEvidence[];
}) {
  const { language, citations } = params;
  const isZh = language === 'zh';
  const lines = [
    isZh ? '# 知识库问答结果' : '# Knowledge Base Answer',
    isZh ? '## 结论' : '## Conclusion',
    isZh
      ? '- 模型回答不可用，下面给出基于检索证据整理的摘要。'
      : '- Model-based answer generation is unavailable, so the summary below is compiled directly from retrieved evidence.',
    '',
    isZh ? '## 已检索证据' : '## Retrieved Evidence',
  ];

  for (const citation of citations) {
    lines.push(
      `- [${citation.citation_id}] ${citation.instruction_text || citation.doc_id}`,
    );
    if (citation.assistant_summary) {
      lines.push(`  ${isZh ? '摘要' : 'Summary'}：${truncateText(citation.assistant_summary, 220)}`);
    }
    if (citation.supporting_excerpt) {
      lines.push(`  ${isZh ? '上下文' : 'Context'}：${truncateText(citation.supporting_excerpt, 220)}`);
    }
  }

  lines.push('');
  lines.push(isZh ? '## 不确定项' : '## Uncertainties');
  lines.push(
    isZh
      ? '- 当前结果是检索摘要，不是模型生成的最终答案，请结合右侧证据回放核对。'
      : '- This is a retrieval summary rather than a model-generated final answer. Please verify it against the evidence replay panel.',
  );

  return lines.join('\n');
}

function buildQaSystemPrompt(language: 'zh' | 'en') {
  if (language === 'zh') {
    return [
      '你是一个本地知识库问答助手。',
      '你的任务是只基于给定证据回答用户问题，不能编造事实。',
      '回答必须是结构化 Markdown。',
      '请严格使用引用编号 [1] [2] 这种形式标注依据。',
      '如果证据不足或相互冲突，必须明确说明不确定。',
      '不要输出与你的证据无关的泛化建议。',
      '推荐结构：',
      '# 知识库问答结果',
      '## 结论',
      '## 依据',
      '## 不确定项',
      '## 建议',
    ].join('\n');
  }

  return [
    'You are a local knowledge-base QA assistant.',
    'Answer the user question using only the provided evidence.',
    'Do not invent facts.',
    'Return structured Markdown.',
    'Use citation markers like [1] and [2] in the answer.',
    'If the evidence is insufficient or conflicting, say so explicitly.',
    'Recommended structure:',
    '# Knowledge Base Answer',
    '## Conclusion',
    '## Evidence',
    '## Uncertainties',
    '## Suggested Next Steps',
  ].join('\n');
}

function buildQaUserPrompt(params: {
  question: string;
  citations: KnowledgeBaseQaEvidence[];
  language: 'zh' | 'en';
}) {
  const { question, citations, language } = params;
  const isZh = language === 'zh';
  const lines: string[] = [
    isZh ? `用户问题：${question}` : `User question: ${question}`,
    '',
    isZh ? '请只基于以下知识库证据回答：' : 'Answer using only the following knowledge base evidence:',
    '',
  ];

  for (const citation of citations) {
    const stepRange = getEvidenceRange(citation);
    lines.push(`[${citation.citation_id}]`);
    lines.push(
      `${isZh ? '类型' : 'Type'}: ${citation.doc_type === 'chunk' ? (isZh ? '语义块' : 'Semantic chunk') : isZh ? '步骤' : 'Step'}`,
    );
    lines.push(
      `${isZh ? '任务' : 'Task'}: ${citation.instruction_text || citation.doc_id}`,
    );
    if (citation.run_started_at_ms) {
      lines.push(
        `${isZh ? '时间' : 'Time'}: ${new Date(citation.run_started_at_ms).toISOString()}`,
      );
    }
    if (
      stepRange.start != null &&
      stepRange.end != null &&
      stepRange.end > stepRange.start
    ) {
      lines.push(`${isZh ? '步骤范围' : 'Step range'}: ${stepRange.start}-${stepRange.end}`);
    } else if (citation.step_seq != null) {
      lines.push(`${isZh ? '步骤' : 'Step'}: ${citation.step_seq}`);
    }
    lines.push(`${isZh ? '相似度' : 'Score'}: ${citation.score.toFixed(3)}`);
    if (citation.context_text) {
      lines.push(
        `${isZh ? '前序用户上下文' : 'Previous user context'}: ${truncateText(citation.context_text, 220)}`,
      );
    }
    if (citation.action_types.length) {
      lines.push(
        `${isZh ? '动作' : 'Actions'}: ${citation.action_types.join(' -> ')}`,
      );
    }
    if (citation.assistant_summary) {
      lines.push(
        `${isZh ? '摘要' : 'Summary'}: ${truncateText(citation.assistant_summary, 260)}`,
      );
    }
    if (citation.supporting_excerpt) {
      lines.push(
        `${isZh ? '上下文' : 'Context'}: ${truncateText(citation.supporting_excerpt, 320)}`,
      );
    }
    lines.push('');
  }

  lines.push(
    isZh
      ? '要求：引用至少 1 条证据；如果无法回答，请明确说明“证据不足”。'
      : 'Requirement: cite at least one piece of evidence; if you cannot answer, explicitly say the evidence is insufficient.',
  );

  return lines.join('\n');
}

async function invokeKnowledgeBaseQaModel(params: {
  systemPrompt: string;
  userPrompt: string;
  imageDataUri?: string;
}) {
  const settings = SettingStore.getStore();
  if (!settings.vlmBaseUrl || !settings.vlmApiKey || !settings.vlmModelName) {
    throw new Error('VLM settings are incomplete. Configure Base URL, API Key, and Model first.');
  }

  const openai = new OpenAI({
    apiKey: settings.vlmApiKey,
    baseURL: settings.vlmBaseUrl,
  });

  if (settings.useResponsesApi) {
    const input: Responses.ResponseInput = [
      params.imageDataUri
        ? {
            role: 'user',
            content: [
              { type: 'input_text', text: params.userPrompt },
              {
                type: 'input_image',
                image_url: params.imageDataUri,
                detail: 'auto',
              },
            ],
          }
        : {
            role: 'user',
            content: [{ type: 'input_text', text: params.userPrompt }],
          },
    ];

    const result = await openai.responses.create(
      {
        model: settings.vlmModelName,
        instructions: params.systemPrompt,
        input,
        stream: false,
        max_output_tokens: 1400,
        temperature: 0.1,
      },
      { timeout: MODEL_TIMEOUT_MS },
    );
    return String(result.output_text || '').trim();
  }

  const userContent = params.imageDataUri
    ? [
        { type: 'text' as const, text: params.userPrompt },
        {
          type: 'image_url' as const,
          image_url: { url: params.imageDataUri },
        },
      ]
    : params.userPrompt;

  const result = await openai.chat.completions.create(
    {
      model: settings.vlmModelName,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: userContent },
      ],
      stream: false,
      temperature: 0.1,
      max_tokens: 1400,
    },
    { timeout: MODEL_TIMEOUT_MS },
  );

  const content = result.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }

  return '';
}

export class KnowledgeBaseQaService {
  public async ask(params: {
    question: string;
    imageDataUri?: string;
    topK?: number;
  }): Promise<KnowledgeBaseQaAnswer> {
    const settings = SettingStore.getStore();
    const language = settings.language ?? 'en';
    const question = String(params.question || '').trim();
    const warnings: string[] = [];

    if (!question && !params.imageDataUri) {
      throw new Error(
        language === 'zh'
          ? '请输入问题或上传一张图片后再提问。'
          : 'Provide a question or attach an image before asking.',
      );
    }

    let rawResults: RawKbSearchResult[] = [];
    try {
      const response = await knowledgeBaseService.search({
        text: question,
        imageDataUri: params.imageDataUri,
        topK: clampTopK(params.topK),
        docTypes: ['chunk'],
        fallbackToStep: true,
      });
      rawResults = Array.isArray((response as { results?: unknown[] })?.results)
        ? ((response as { results: RawKbSearchResult[] }).results || [])
        : [];
    } catch (error) {
      logger.error('[knowledgeBaseQaService.ask] kb search failed', error);
      throw error;
    }

    const normalizedResults = rawResults.map(normalizeSearchResult);
    const selectedEvidence = selectKnowledgeBaseQaEvidence(normalizedResults);

    let recordsReady = false;
    try {
      await recordsService.init();
      recordsReady = recordsService.getStatus().enabled;
    } catch (error) {
      warnings.push(
        language === 'zh'
          ? 'Records 服务不可用，部分证据上下文未能展开。'
          : 'Records service is unavailable, so some evidence context could not be expanded.',
      );
      logger.warn('[knowledgeBaseQaService.ask] records init failed', error);
    }

    const runCache = new Map<string, Promise<RecordsKnowledgeBaseRun | null>>();
    const getRun = async (runId: string) => {
      if (!recordsReady || !runId) {
        return null;
      }

      const existing = runCache.get(runId);
      if (existing) {
        return await existing;
      }

      const pending = recordsService
        .getKnowledgeBaseRun(runId)
        .catch((error) => {
          logger.warn('[knowledgeBaseQaService.ask] getKnowledgeBaseRun failed', {
            runId,
            error: error instanceof Error ? error.message : String(error),
          });
          return null;
        });
      runCache.set(runId, pending);
      return await pending;
    };

    const citations = await Promise.all(
      selectedEvidence.map(async (evidence, index) => {
        const run = await getRun(evidence.run_id);
        return {
          ...evidence,
          citation_id: index + 1,
          run_status: run?.status ?? null,
          supporting_excerpt: buildKnowledgeBaseQaExcerpt({
            evidence,
            run,
            language,
          }),
        } satisfies KnowledgeBaseQaEvidence;
      }),
    );

    const citationIdByDocId = new Map(
      citations.map((citation) => [citation.doc_id, citation.citation_id]),
    );
    const citationByDocId = new Map(
      citations.map((citation) => [citation.doc_id, citation]),
    );

    const retrievalResults = normalizedResults.map((result) => {
      const matchingCitation = citationByDocId.get(result.doc_id);
      return {
        ...result,
        citation_id: citationIdByDocId.get(result.doc_id),
        supporting_excerpt:
          matchingCitation?.supporting_excerpt ||
          buildKnowledgeBaseQaExcerpt({
            evidence: result,
            language,
          }),
        run_status: matchingCitation?.run_status ?? null,
      } satisfies KnowledgeBaseQaEvidence;
    });

    if (!citations.length) {
      return {
        question,
        answer_markdown: buildNoEvidenceAnswer(language),
        citations,
        retrieval_results: retrievalResults,
        warnings,
      };
    }

    let answerMarkdown = '';
    try {
      answerMarkdown = await invokeKnowledgeBaseQaModel({
        systemPrompt: buildQaSystemPrompt(language),
        userPrompt: buildQaUserPrompt({
          question,
          citations,
          language,
        }),
        imageDataUri: params.imageDataUri,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(
        language === 'zh'
          ? `模型回答失败，已回退到检索摘要：${message}`
          : `Model answer generation failed, falling back to retrieval summary: ${message}`,
      );
      logger.warn('[knowledgeBaseQaService.ask] model invocation failed', {
        error: message,
      });
    }

    if (!answerMarkdown) {
      answerMarkdown = buildFallbackAnswer({
        language,
        citations,
      });
    }

    return {
      question,
      answer_markdown: answerMarkdown,
      citations,
      retrieval_results: retrievalResults,
      warnings,
    };
  }
}

export const knowledgeBaseQaService = new KnowledgeBaseQaService();
