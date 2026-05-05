/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { initIpc } from '@ui-tars/electron-ipc/main';

import { knowledgeBaseService } from '@main/services/kb/knowledgeBaseService';
import { knowledgeBaseBridge } from '@main/services/kb/knowledgeBaseBridge';
import { knowledgeBaseQaService } from '@main/services/kb/knowledgeBaseQaService';

const t = initIpc.create();

export const kbRoute = t.router({
  kbGetStatus: t.procedure.input<void>().handle(async () => {
    await knowledgeBaseService.init();

    let pyStatus: unknown = null;
    try {
      pyStatus = await knowledgeBaseBridge.getStatus();
    } catch {
      pyStatus = null;
    }

    return {
      kb: knowledgeBaseService.getStatus(),
      python: pyStatus,
    };
  }),

  kbRevealRoot: t.procedure.input<void>().handle(async () => {
    return await knowledgeBaseService.revealRoot();
  }),

  kbReadArtifactBase64: t.procedure
    .input<{ relPath: string }>()
    .handle(async ({ input }) => {
      return await knowledgeBaseService.readArtifactAsBase64({
        relPath: input.relPath,
      });
    }),

  kbSearch: t.procedure
    .input<{
      text: string;
      imageBase64?: string;
      imageMime?: string;
      topK?: number;
      docTypes?: Array<'chunk' | 'step'>;
      fallbackToStep?: boolean;
    }>()
    .handle(async ({ input }) => {
      const imageBase64 = input.imageBase64?.trim();
      const imageMime = input.imageMime?.trim() || 'image/jpeg';
      const imageDataUri = imageBase64
        ? imageBase64.startsWith('data:')
          ? imageBase64
          : `data:${imageMime};base64,${imageBase64}`
        : undefined;

      return await knowledgeBaseService.search({
        text: input.text,
        imageDataUri,
        topK: input.topK,
        docTypes: input.docTypes,
        fallbackToStep: input.fallbackToStep,
      });
    }),

  kbAsk: t.procedure
    .input<{
      question: string;
      imageBase64?: string;
      imageMime?: string;
      topK?: number;
    }>()
    .handle(async ({ input }) => {
      const imageBase64 = input.imageBase64?.trim();
      const imageMime = input.imageMime?.trim() || 'image/jpeg';
      const imageDataUri = imageBase64
        ? imageBase64.startsWith('data:')
          ? imageBase64
          : `data:${imageMime};base64,${imageBase64}`
        : undefined;

      return await knowledgeBaseQaService.ask({
        question: input.question,
        imageDataUri,
        topK: input.topK,
      });
    }),

  kbRebuildIndex: t.procedure.input<void>().handle(async () => {
    return await knowledgeBaseService.rebuildIndex();
  }),
});
