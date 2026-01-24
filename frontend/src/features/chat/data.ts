export type ChatRole = 'user' | 'agent' | 'system';

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  time: string;
  focusPoint?: { x: number; y: number; label: string };
};

export const chatMessages: ChatMessage[] = [
  {
    id: 'm1',
    role: 'user',
    content: '整理当前桌面上的研究资料，并生成三步计划。',
    time: '09:12',
    focusPoint: { x: 42, y: 38, label: '文献区' },
  },
  {
    id: 'm2',
    role: 'agent',
    content: '已识别窗口结构，准备创建“检索 → 摘要 → 汇总”任务流。',
    time: '09:13',
    focusPoint: { x: 58, y: 45, label: '任务节点' },
  },
  {
    id: 'm3',
    role: 'system',
    content: '权限提示：屏幕读取已开启，麦克风关闭。',
    time: '09:13',
    focusPoint: { x: 71, y: 28, label: '权限提示' },
  },
  {
    id: 'm4',
    role: 'agent',
    content: '下一步：高亮浏览器标签并提取关键词。',
    time: '09:14',
    focusPoint: { x: 33, y: 62, label: '高亮区域' },
  },
];
