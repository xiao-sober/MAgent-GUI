type AgentPanelProps = {
  provider: string;
  model: string;
  permissions: { screen: boolean; microphone: boolean; camera: boolean };
  safetyConfirm: boolean;
};

const logs = [
  '解析屏幕结构完成',
  '生成任务步骤草案',
  '等待用户确认执行',
];

export function AgentPanel({ provider, model, permissions, safetyConfirm }: AgentPanelProps) {
  return (
    <div className="agent-panel">
      <div className="agent-status">
        <div className="status-card">
          <div className="status-label">当前状态</div>
          <div className="status-value">思考中</div>
          <div className="status-sub">预计延迟 120ms · 低负载</div>
        </div>
        <div className="status-card">
          <div className="status-label">模型配置</div>
          <div className="status-value">
            {provider} · {model}
          </div>
          <div className="status-sub">安全模式：{safetyConfirm ? '开启' : '关闭'}</div>
        </div>
      </div>
      <div className="agent-badges">
        <span className={`badge ${permissions.screen ? 'on' : 'off'}`}>屏幕</span>
        <span className={`badge ${permissions.microphone ? 'on' : 'off'}`}>麦克风</span>
        <span className={`badge ${permissions.camera ? 'on' : 'off'}`}>摄像头</span>
      </div>
      <div className="agent-logs">
        {logs.map((log) => (
          <div key={log} className="agent-log">
            {log}
          </div>
        ))}
      </div>
    </div>
  );
}
