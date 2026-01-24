import { taskSteps } from './data';

export function TaskPanel() {
  return (
    <div className="task-panel">
      <div className="task-list">
        {taskSteps.map((step, index) => (
          <div key={step.id} className={`task-step task-${step.status}`}>
            <div className="task-index">Step {index + 1}</div>
            <div className="task-content">
              <div className="task-title">{step.title}</div>
              <div className="task-detail">{step.detail}</div>
            </div>
            <div className="task-status">{step.status}</div>
          </div>
        ))}
      </div>
      <div className="task-hint">任务计划仅为占位，用于展示拆解逻辑。</div>
    </div>
  );
}
