export type TaskStep = {
  id: string;
  title: string;
  status: 'done' | 'active' | 'pending';
  detail: string;
};

export const taskSteps: TaskStep[] = [
  {
    id: 's1',
    title: '扫描当前窗口结构',
    status: 'done',
    detail: '识别浏览器标签与文档区块',
  },
  {
    id: 's2',
    title: '提取关键词并生成摘要',
    status: 'active',
    detail: '聚焦关键词：多模态、GUI、Agent',
  },
  {
    id: 's3',
    title: '整理输出并写入清单',
    status: 'pending',
    detail: '形成可执行清单与参考链接',
  },
];
