import fs from 'node:fs/promises';
import path from 'node:path';

import * as env from '@main/env';

export type KBDirs = {
  rootDir: string;
  metaDir: string;
  rawDir: string;
  indexDir: string;
  cacheDir: string;
  tmpDir: string;
  exportsDir: string;
};

export function resolveKBDirs(): KBDirs {
  const rootDir = path.resolve(env.kbRoot);
  return {
    rootDir,
    metaDir: path.join(rootDir, 'kb.meta'),
    rawDir: path.join(rootDir, 'raw'),
    indexDir: path.join(rootDir, 'index'),
    cacheDir: path.join(rootDir, 'cache'),
    tmpDir: path.join(rootDir, 'tmp'),
    exportsDir: path.join(rootDir, 'exports'),
  };
}

export async function ensureKBDirsExist(dirs: KBDirs) {
  await fs.mkdir(dirs.rootDir, { recursive: true });
  await Promise.all(
    [
      dirs.metaDir,
      dirs.rawDir,
      dirs.indexDir,
      dirs.cacheDir,
      dirs.tmpDir,
      dirs.exportsDir,
      path.join(dirs.rawDir, 'sessions'),
    ].map((d) => fs.mkdir(d, { recursive: true })),
  );
}

export function safePathPart(input: string): string {
  return input.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 128);
}

export function extFromMime(mime: string | null | undefined): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  return 'bin';
}

export function isPathInsideRoot(rootDir: string, candidatePath: string) {
  const root = path.resolve(rootDir);
  const resolved = path.resolve(candidatePath);
  const rel = path.relative(root, resolved);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}
