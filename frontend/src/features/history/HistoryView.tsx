import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/layout';

type HistoryMessage = {
  role: 'user' | 'agent' | 'system';
  text: string;
};

type HistorySession = {
  id: string;
  date: string;
  title: string;
  summary: string;
  messages: HistoryMessage[];
  steps: string[];
  logs: string[];
};

const sessions: HistorySession[] = [
  {
    id: 'h1',
    date: '2026-01-23',
    title: '论文资料整理',
    summary: '对桌面研究资料进行归类与摘要。',
    messages: [
      { role: 'user', text: '帮我整理当前研究资料。' },
      { role: 'agent', text: '识别到 5 个文档窗口，开始生成摘要。' },
      { role: 'system', text: '权限提示：屏幕读取已开启。' },
    ],
    steps: ['识别窗口', '提取关键词', '生成摘要'],
    logs: ['完成窗口标注', '建立任务计划', '等待确认'],
  },
  {
    id: 'h2',
    date: '2026-01-22',
    title: '会议纪要生成',
    summary: '模拟语音输入并输出会议纪要。',
    messages: [
      { role: 'user', text: '汇总会议重点。' },
      { role: 'agent', text: '识别到 3 个关键议题。' },
    ],
    steps: ['语音识别占位', '提取要点', '输出纪要'],
    logs: ['语音状态：待机', '计划拆解完成'],
  },
  {
    id: 'h3',
    date: '2026-01-20',
    title: '界面演示流程',
    summary: '切换模态并展示交互光环。',
    messages: [
      { role: 'user', text: '进入演示模式。' },
      { role: 'agent', text: '切换为视频交互，开启屏幕光环。' },
    ],
    steps: ['切换模态', '开启光环', '提示状态'],
    logs: ['演示模式启动', 'HUD 强度 70%'],
  },
];

export function HistoryView() {
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState(sessions[0]?.id);

  const filtered = useMemo(() => {
    const keyword = query.trim();
    if (!keyword) return sessions;
    return sessions.filter((session) =>
      [session.title, session.summary, session.date].some((field) => field.includes(keyword)),
    );
  }, [query]);

  const grouped = useMemo(() => {
    return filtered.reduce<Record<string, HistorySession[]>>((acc, session) => {
      acc[session.date] ??= [];
      acc[session.date].push(session);
      return acc;
    }, {});
  }, [filtered]);

  const activeSession =
    filtered.find((session) => session.id === activeId) ?? filtered[0] ?? null;

  return (
    <div className="page">
      <PageHeader
        title="历史记录"
        subtitle="会话与任务记录用于演示可追踪性。"
        actions={
          <input
            className="search"
            placeholder="搜索关键词"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
      />

      <div className="history-shell">
        <aside className="history-list">
          {Object.entries(grouped).map(([date, items]) => (
            <div key={date} className="history-group">
              <div className="history-date">{date}</div>
              {items.map((session) => (
                <button
                  key={session.id}
                  className={`history-item${session.id === activeSession?.id ? ' active' : ''}`}
                  onClick={() => setActiveId(session.id)}
                  type="button"
                >
                  <div className="history-title">{session.title}</div>
                  <div className="history-summary">{session.summary}</div>
                </button>
              ))}
            </div>
          ))}
          {filtered.length === 0 ? (
            <div className="empty-state">未找到相关记录。</div>
          ) : null}
        </aside>

        <section className="history-detail">
          {activeSession ? (
            <>
              <div className="detail-header">
                <div>
                  <div className="detail-title">{activeSession.title}</div>
                  <div className="detail-subtitle">{activeSession.summary}</div>
                </div>
                <span className="detail-date">{activeSession.date}</span>
              </div>
              <div className="detail-grid">
                <div className="detail-card">
                  <h4>对话记录</h4>
                  <div className="detail-list">
                    {activeSession.messages.map((message, index) => (
                      <div key={`${message.role}-${index}`} className={`detail-row ${message.role}`}>
                        <span className="detail-role">{message.role}</span>
                        <span>{message.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="detail-card">
                  <h4>任务步骤</h4>
                  <ol>
                    {activeSession.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
                <div className="detail-card">
                  <h4>操作日志（占位）</h4>
                  <div className="detail-list">
                    {activeSession.logs.map((log) => (
                      <div key={log} className="detail-row log">
                        {log}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">请选择一条记录查看详情。</div>
          )}

          <div className="detail-card skeleton-card">
            <h4>加载态示例</h4>
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row short" />
          </div>
        </section>
      </div>
    </div>
  );
}
