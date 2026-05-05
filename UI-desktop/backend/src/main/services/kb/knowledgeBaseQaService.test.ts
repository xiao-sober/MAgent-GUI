import { beforeEach, describe, expect, it, vi } from 'vitest';

const searchMock = vi.fn();
const getKnowledgeBaseRunMock = vi.fn();
const getStatusMock = vi.fn(() => ({ enabled: true }));
const initRecordsMock = vi.fn();

vi.mock('@main/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('./knowledgeBaseService', () => ({
  knowledgeBaseService: {
    search: searchMock,
  },
}));

vi.mock('@main/services/records/recordsService', () => ({
  recordsService: {
    init: initRecordsMock,
    getStatus: getStatusMock,
    getKnowledgeBaseRun: getKnowledgeBaseRunMock,
  },
}));

vi.mock('@main/store/setting', () => ({
  SettingStore: {
    getStore: () => ({
      language: 'zh',
      vlmBaseUrl: 'https://example.com/v1',
      vlmApiKey: 'test-key',
      vlmModelName: 'test-model',
      useResponsesApi: false,
    }),
  },
}));

describe('knowledgeBaseQaService', () => {
  beforeEach(() => {
    searchMock.mockReset();
    getKnowledgeBaseRunMock.mockReset();
    getStatusMock.mockClear();
    initRecordsMock.mockReset();
    initRecordsMock.mockResolvedValue(undefined);
  });

  it('limits selected evidence per run while keeping the best scores first', async () => {
    const { selectKnowledgeBaseQaEvidence } = await import(
      './knowledgeBaseQaService'
    );

    const selected = selectKnowledgeBaseQaEvidence([
      {
        doc_id: 'doc-1',
        doc_type: 'chunk',
        session_id: 'session-1',
        run_id: 'run-1',
        step_seq: 1,
        step_seq_start: 1,
        step_seq_end: 2,
        run_started_at_ms: 1,
        instruction_text: 'task-1',
        assistant_summary: 'summary-1',
        context_text: 'context-1',
        before_image_rel_path: null,
        before_image_mime: null,
        som_rel_path: null,
        action_types: ['click'],
        score: 0.95,
        supporting_excerpt: '',
        run_status: null,
      },
      {
        doc_id: 'doc-2',
        doc_type: 'chunk',
        session_id: 'session-1',
        run_id: 'run-1',
        step_seq: 2,
        step_seq_start: 2,
        step_seq_end: 4,
        run_started_at_ms: 2,
        instruction_text: 'task-2',
        assistant_summary: 'summary-2',
        context_text: 'context-2',
        before_image_rel_path: null,
        before_image_mime: null,
        som_rel_path: null,
        action_types: ['type'],
        score: 0.91,
        supporting_excerpt: '',
        run_status: null,
      },
      {
        doc_id: 'doc-3',
        doc_type: 'step',
        session_id: 'session-1',
        run_id: 'run-1',
        step_seq: 3,
        step_seq_start: 3,
        step_seq_end: 3,
        run_started_at_ms: 3,
        instruction_text: 'task-3',
        assistant_summary: 'summary-3',
        context_text: 'context-3',
        before_image_rel_path: null,
        before_image_mime: null,
        som_rel_path: null,
        action_types: ['scroll'],
        score: 0.89,
        supporting_excerpt: '',
        run_status: null,
      },
      {
        doc_id: 'doc-4',
        doc_type: 'chunk',
        session_id: 'session-2',
        run_id: 'run-2',
        step_seq: 1,
        step_seq_start: 1,
        step_seq_end: 3,
        run_started_at_ms: 4,
        instruction_text: 'task-4',
        assistant_summary: 'summary-4',
        context_text: 'context-4',
        before_image_rel_path: null,
        before_image_mime: null,
        som_rel_path: null,
        action_types: ['click'],
        score: 0.88,
        supporting_excerpt: '',
        run_status: null,
      },
    ]);

    expect(selected.map((item) => item.doc_id)).toEqual([
      'doc-1',
      'doc-3',
      'doc-4',
    ]);
  });

  it('builds excerpts from the matched run context', async () => {
    const { buildKnowledgeBaseQaExcerpt } = await import(
      './knowledgeBaseQaService'
    );

    const excerpt = buildKnowledgeBaseQaExcerpt({
      language: 'zh',
      evidence: {
        doc_id: 'doc-1',
        doc_type: 'chunk',
        session_id: 'session-1',
        run_id: 'run-1',
        step_seq: 1,
        step_seq_start: 1,
        step_seq_end: 2,
        run_started_at_ms: 1,
        instruction_text: '打开控制台并检查报错',
        assistant_summary: '在控制台看到 403 错误',
        context_text: '用户希望定位 403 的具体来源',
        before_image_rel_path: null,
        before_image_mime: null,
        som_rel_path: null,
        action_types: ['click', 'type'],
        score: 0.93,
        supporting_excerpt: '',
        run_status: null,
      },
      run: {
        sessionId: 'session-1',
        runId: 'run-1',
        runSeq: 1,
        source: 'live',
        sourceKey: 'run-1',
        instructionText: '打开控制台并检查报错',
        operator: 'Local Browser Operator',
        status: 'end',
        startedAtMs: 1,
        endedAtMs: 2,
        conversations: [
          {
            seqInRun: 1,
            role: 'human',
            valueText: '打开控制台并检查报错',
            valueIsImage: false,
            timing: null,
            screenshotContext: null,
            screenshotMime: null,
            screenshotRelPath: null,
            somRelPath: null,
            predictionParsed: null,
            createdAtMs: 1,
          },
          {
            seqInRun: 2,
            role: 'gpt',
            valueText: '在控制台看到 403 错误',
            valueIsImage: false,
            timing: null,
            screenshotContext: null,
            screenshotMime: null,
            screenshotRelPath: null,
            somRelPath: null,
            predictionParsed: [
              {
                action_type: 'click',
                thought: '',
                reflection: null,
                action_inputs: {},
              },
            ],
            createdAtMs: 2,
          },
        ],
        steps: [
          {
            docId: 'doc-1',
            sessionId: 'session-1',
            runId: 'run-1',
            stepSeq: 1,
            runStartedAtMs: 1,
            operator: 'Local Browser Operator',
            instructionText: '打开控制台并检查报错',
            assistantSummary: '在控制台看到 403 错误',
            actions: [
              {
                action_type: 'click',
                thought: '',
                reflection: null,
                action_inputs: {},
              },
            ],
            beforeImageRelPath: null,
            beforeImageMime: null,
            somRelPath: null,
            screenshotContext: null,
            timing: null,
            createdAtMs: 2,
          },
        ],
      },
    });

    expect(excerpt).toContain('任务');
    expect(excerpt).toContain('前序用户上下文');
    expect(excerpt).toContain('步骤范围');
    expect(excerpt).toContain('命中片段');
    expect(excerpt).toContain('动作链');
  });

  it('returns a deterministic no-evidence answer when search finds nothing', async () => {
    searchMock.mockResolvedValue({ results: [] });

    const { knowledgeBaseQaService } = await import('./knowledgeBaseQaService');
    const response = await knowledgeBaseQaService.ask({
      question: '这个流程里最可能的失败原因是什么？',
    });

    expect(response.citations).toEqual([]);
    expect(response.retrieval_results).toEqual([]);
    expect(response.answer_markdown).toContain('知识库问答结果');
    expect(response.answer_markdown).toContain('没有检索到足够相关的证据');
  });
});
