/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Operator } from '@main/store/types';

const ACTION_HINT_REGEX =
  /(\b(go to|open|click|type|search|scroll|press|navigate|download|upload|install|close|switch|refresh)\b|打开|进入|访问|前往|跳转|搜索|查找|点击|双击|右键|输入|键入|粘贴|复制|删除|关闭|退出|保存|下载|上传|安装|运行|启动|切换|滚动|拖拽|拖动|截图|发送|提交|登录|登陆|刷新|选择|勾选|取消|新建|创建)/i;

const URL_LIKE_REGEX = /(https?:\/\/|www\.)/i;

const normalizeForShortMatch = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\s….,!?！？。，“”"':：;；（）()【】[\]{}<>`~·、\\/]/g, '')
    .replace(/[呀啊啦哦呢嘛吧哟呦]*$/i, '');

const GREETING_SET = new Set([
  'hi',
  'hello',
  'hey',
  'yo',
  '你好',
  '您好',
  '哈喽',
  '嗨',
  '在吗',
  '在么',
  '早上好',
  '上午好',
  '中午好',
  '下午好',
  '晚上好',
  '晚安',
  '拜拜',
  '再见',
  '谢谢',
  '感谢',
]);

const EN_GREETING_PREFIX = /^(hi|hello|hey|yo)\b/i;
const CN_GREETING_PREFIX =
  /^(你好|您好|哈喽|嗨|在吗|在么|早上好|上午好|中午好|下午好|晚上好|晚安|拜拜|再见|谢谢|感谢)/;

const HELP_TRIGGERS = [
  'help',
  '帮助',
  '怎么用',
  '如何使用',
  '使用方法',
  '指令',
  '命令',
  '功能',
  '你是谁',
  '你叫什么',
  '你能做什么',
  '你可以做什么',
  '可以做什么',
  '能做什么',
];

export const shouldUseGuidedFallback = (input: string) => {
  const trimmed = input.trim();
  if (!trimmed) return false;

  if (URL_LIKE_REGEX.test(trimmed) || ACTION_HINT_REGEX.test(trimmed)) {
    return false;
  }

  const normalized = normalizeForShortMatch(trimmed);
  const isGreeting =
    GREETING_SET.has(normalized) ||
    (trimmed.length <= 20 &&
      (EN_GREETING_PREFIX.test(trimmed) || CN_GREETING_PREFIX.test(trimmed)));

  const lower = trimmed.toLowerCase();
  const isHelp = HELP_TRIGGERS.some((t) => lower.includes(t));

  return isGreeting || isHelp;
};

export const buildGuidedFallbackReply = (operator: Operator) => {
  if (operator === Operator.LocalBrowser) {
    return [
      '你好！这里是「浏览器操控」模式，我会根据你的指令去操作网页/浏览器。',
      '',
      '你可以这样说：',
      '- 打开某个网站并登录，然后进入「…」页面',
      '- 在网站里搜索“关键词”，把前 5 条结果整理成列表',
      '- 填写表单/下载文件/复制页面内容',
      '',
      '建议格式：目标 + 网站 + 关键内容 + 约束。',
      '例如：在百度搜索“UI-TARS”，打开前 3 条结果并总结要点。',
    ].join('\n');
  }

  return [
    '你好！这里是「电脑操控」模式，我可以帮你操作本地应用和文件。',
    '',
    '你可以这样说：',
    '- 打开某个应用（微信/浏览器/文件夹…）并完成某个操作',
    '- 在文件夹里查找/移动/重命名文件',
    '- 复制粘贴内容、截图、填写表单',
    '',
    '建议格式：目标 + 应用/文件 + 关键内容 + 约束。',
    '例如：打开“下载”文件夹，把最近 7 天的 PDF 移到“归档”并按日期重命名。',
  ].join('\n');
};
