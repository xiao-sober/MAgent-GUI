/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { GUIAgentData, Message } from '@ui-tars/shared/types';

import { LocalStore, PresetSource } from './validate';
import { ConversationWithSoM } from '@main/shared/types';

export type NextAction =
  | { type: 'key'; text: string }
  | { type: 'type'; text: string }
  | { type: 'mouse_move'; x: number; y: number }
  | { type: 'left_click' }
  | { type: 'left_click_drag'; x: number; y: number }
  | { type: 'right_click' }
  | { type: 'middle_click' }
  | { type: 'double_click' }
  | { type: 'screenshot' }
  | { type: 'cursor_position' }
  | { type: 'finish' }
  | { type: 'error'; message: string };

export type AppState = {
  theme: 'dark' | 'light';
  ensurePermissions: { screenCapture?: boolean; accessibility?: boolean };
  instructions: string | null;
  restUserData: Omit<GUIAgentData, 'status' | 'conversations'> | null;
  status: GUIAgentData['status'];
  errorMsg: string | null;
  sessionHistoryMessages: Message[];
  messages: ConversationWithSoM[];
  abortController: AbortController | null;
  thinking: boolean;
  browserAvailable: boolean;
};

export enum VlmProvider {
  // Ollama = 'ollama',
  Huggingface = 'Hugging Face',
  vLLM = 'vLLM',
}

export enum VLMProviderV2 {
  ui_tars_1_0 = 'MAGENT UI-TARS 1.0 (Hugging Face)',
  ui_tars_1_5 = 'MAGENT UI-TARS 1.5 (Hugging Face)',
  doubao_1_5 = 'MAGENT Doubao 1.5 UI-TARS (VolcEngine Ark)',
  doubao_1_5_vl = 'MAGENT Doubao 1.5 Thinking-Vision-Pro (VolcEngine Ark)',
  qwen_vl = 'MAGENT Qwen-VL (OpenAI Compatible)',
}

export const VLMProviderV2LegacyValueList = [
  'Hugging Face for UI-TARS-1.0',
  'Hugging Face for UI-TARS-1.5',
  'VolcEngine Ark for Doubao-1.5-UI-TARS',
  'VolcEngine Ark for Doubao-1.5-thinking-vision-pro',
] as const;

export type VLMProviderV2Legacy =
  (typeof VLMProviderV2LegacyValueList)[number];

export const normalizeVLMProviderV2 = (
  provider?: string | null,
): VLMProviderV2 | undefined => {
  if (!provider) return undefined;

  if ((Object.values(VLMProviderV2) as string[]).includes(provider)) {
    return provider as VLMProviderV2;
  }

  const legacyMap: Record<VLMProviderV2Legacy, VLMProviderV2> = {
    'Hugging Face for UI-TARS-1.0': VLMProviderV2.ui_tars_1_0,
    'Hugging Face for UI-TARS-1.5': VLMProviderV2.ui_tars_1_5,
    'VolcEngine Ark for Doubao-1.5-UI-TARS': VLMProviderV2.doubao_1_5,
    'VolcEngine Ark for Doubao-1.5-thinking-vision-pro':
      VLMProviderV2.doubao_1_5_vl,
  };

  return legacyMap[provider as VLMProviderV2Legacy];
};

export enum SearchEngineForSettings {
  GOOGLE = 'google',
  BAIDU = 'baidu',
  BING = 'bing',
}

export enum Operator {
  LocalComputer = 'Local Computer Operator',
  LocalBrowser = 'Local Browser Operator',
}

export type { PresetSource, LocalStore };
