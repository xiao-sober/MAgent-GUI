import type { ChatMessage } from './data';
import { chatMessages } from './data';

type ChatPanelProps = {
  activeMessageId?: string;
  onSelectMessage?: (message: ChatMessage) => void;
};

export function ChatPanel({ activeMessageId, onSelectMessage }: ChatPanelProps) {
  return (
    <div className="chat-panel">
      <div className="chat-list">
        {chatMessages.map((message) => {
          const active = message.id === activeMessageId;
          return (
            <button
              key={message.id}
              className={`chat-item chat-${message.role}${active ? ' active' : ''}`}
              onClick={() => onSelectMessage?.(message)}
              type="button"
            >
              <div className="chat-meta">
                <span className="chat-role">{message.role}</span>
                <span className="chat-time">{message.time}</span>
              </div>
              <div className="chat-bubble">{message.content}</div>
            </button>
          );
        })}
      </div>
      <div className="chat-hint">点击消息可在屏幕区域定位操作点。</div>
    </div>
  );
}
