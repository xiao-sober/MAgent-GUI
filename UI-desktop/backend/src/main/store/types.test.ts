/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, it, expect } from 'vitest';
import { VLMProviderV2 } from './types';

describe('VLMProviderV2', () => {
  it('should have correct values for each provider', () => {
    const cases = [
      [VLMProviderV2.ui_tars_1_0, 'MAGENT UI-TARS 1.0 (Hugging Face)'],
      [VLMProviderV2.ui_tars_1_5, 'MAGENT UI-TARS 1.5 (Hugging Face)'],
      [VLMProviderV2.doubao_1_5, 'MAGENT Doubao 1.5 UI-TARS (VolcEngine Ark)'],
      [
        VLMProviderV2.doubao_1_5_vl,
        'MAGENT Doubao 1.5 Thinking-Vision-Pro (VolcEngine Ark)',
      ],
      [VLMProviderV2.qwen_vl, 'MAGENT Qwen-VL (OpenAI Compatible)'],
    ];

    cases.forEach(([provider, expected]) => {
      expect(provider).toBe(expected);
    });
  });
  it('should have correct value for Doubao provider', () => {
    expect(VLMProviderV2.doubao_1_5).toBe(
      'MAGENT Doubao 1.5 UI-TARS (VolcEngine Ark)',
    );
  });

  it('should contain exactly five providers', () => {
    const providerCount = Object.keys(VLMProviderV2).length;
    expect(providerCount).toBe(5);
  });
});
