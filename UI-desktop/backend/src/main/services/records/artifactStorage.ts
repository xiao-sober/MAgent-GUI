/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';

import * as env from '@main/env';
import { logger } from '@main/logger';

export type ArtifactKind = 'screenshot' | 'som';

export type ArtifactRootInfo = {
  rootDir: string;
  isCustom: boolean;
};

export function resolveArtifactRoot(): ArtifactRootInfo {
  const rootDir =
    env.artifactRoot && env.artifactRoot.trim()
      ? env.artifactRoot.trim()
      : path.join(app.getPath('userData'), 'magent_artifacts');

  return {
    rootDir: path.resolve(rootDir),
    isCustom: !!(env.artifactRoot && env.artifactRoot.trim()),
  };
}

export async function ensureArtifactRootExists(rootDir: string) {
  await fs.mkdir(rootDir, { recursive: true });
  logger.info('[records][artifact] root:', rootDir);
}

export function getExtByMime(mime: string): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  return 'bin';
}

function safePathPart(input: string): string {
  return input.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 128);
}

export function buildArtifactRelPath(params: {
  sessionId: string;
  runSeq: number;
  runId: string;
  kind: ArtifactKind;
  seqInRun: number;
  artifactId: string;
  ext: string;
}) {
  const sessionPart = safePathPart(params.sessionId);
  const runPart = `${String(params.runSeq).padStart(6, '0')}-${params.runId}`;
  const fileName = `${String(params.seqInRun).padStart(6, '0')}-${params.artifactId}.${params.ext}`;

  return path
    .join('sessions', sessionPart, 'runs', runPart, params.kind, fileName)
    .replace(/\\/g, '/');
}

export function toAbsoluteArtifactPath(rootDir: string, relPath: string) {
  return path.resolve(rootDir, relPath);
}

