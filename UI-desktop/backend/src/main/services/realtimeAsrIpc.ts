/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ipcMain } from 'electron';

import { logger } from '@main/logger';

import { realtimeAsrBridge } from './realtimeAsrBridge';

export const registerRealtimeAsrIpcHandlers = () => {
  ipcMain.on('asr:start', (_event, config?: Record<string, unknown>) => {
    try {
      realtimeAsrBridge.startSession(config);
    } catch (error) {
      logger.error('[ASR] start failed', error);
    }
  });

  ipcMain.on('asr:stop', () => {
    try {
      realtimeAsrBridge.stopSession();
    } catch (error) {
      logger.error('[ASR] stop failed', error);
    }
  });

  ipcMain.on('asr:audio', (_event, audioBase64: string) => {
    realtimeAsrBridge.appendAudio(audioBase64);
  });
};

