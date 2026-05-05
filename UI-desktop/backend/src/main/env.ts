/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import dotenv from 'dotenv';

// Load env from CWD first (works well for packaged apps where user puts `.env` next to the executable).
dotenv.config();

// Also load env from the monorepo root in dev (e.g. `UI-desktop/.env`), since the main process CWD
// is often `UI-desktop/backend` when launched via Turbo/electron-vite.
const findWorkspaceRoot = (startDir: string) => {
  let dir = startDir;
  for (let i = 0; i < 10; i += 1) {
    const hasPnpmWorkspace = fs.existsSync(
      path.join(dir, 'pnpm-workspace.yaml'),
    );
    const hasPackageJson = fs.existsSync(path.join(dir, 'package.json'));
    if (hasPnpmWorkspace && hasPackageJson) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return startDir;
};

dotenv.config({ path: path.join(findWorkspaceRoot(__dirname), '.env') });

export const mode = process.env.NODE_ENV;
export const isProd = mode === 'production';
export const isDev = mode === 'development';
export const forceDownload = !!process.env.UPGRADE_EXTENSIONS;
export const port = process.env.PORT || 1212;
export const startMinimized = process.env.START_MINIMIZED;
export const rendererUrl = process.env.ELECTRON_RENDERER_URL;
export const isE2eTest = process.env.CI === 'e2e';

// Electron user data: browser storage, IndexedDB, logs, ElectronStore files.
export const userDataDir =
  process.env.MAGENT_USER_DATA_DIR ||
  (process.platform === 'win32'
    ? 'E:\\MAgentData\\magent-desktop'
    : undefined);

export const vlmProvider = process.env.VLM_PROVIDER;
export const vlmBaseUrl = process.env.VLM_BASE_URL;
export const vlmApiKey = process.env.VLM_API_KEY;
export const vlmModelName = process.env.VLM_MODEL_NAME;

// Records storage (MySQL + artifacts on disk)
export const mysqlHost = process.env.MAGENT_MYSQL_HOST;
export const mysqlPort = Number(process.env.MAGENT_MYSQL_PORT || 3306);
export const mysqlUser = process.env.MAGENT_MYSQL_USER;
export const mysqlPassword = process.env.MAGENT_MYSQL_PASSWORD;
export const mysqlDatabase = process.env.MAGENT_MYSQL_DATABASE;
export const mysqlConnectionLimit = Number(
  process.env.MAGENT_MYSQL_CONNECTION_LIMIT || 10,
);
export const artifactRoot = process.env.MAGENT_ARTIFACT_ROOT;

// Knowledge Base (local-first multimodal KB + vector index on disk)
export const kbRoot =
  process.env.KB_ROOT ||
  (process.platform === 'win32'
    ? 'E:\\KnowledgeBase'
    : path.join(os.homedir(), 'KnowledgeBase'));
export const kbAutoLearn =
  process.env.KB_AUTO_LEARN == null
    ? true
    : ['1', 'true', 'yes', 'on'].includes(
        String(process.env.KB_AUTO_LEARN).trim().toLowerCase(),
      );
export const kbEmbedModel = process.env.KB_EMBED_MODEL || 'qwen3-vl-embedding';
export const kbEmbedDim = process.env.KB_EMBED_DIM
  ? Number(process.env.KB_EMBED_DIM)
  : undefined;

const { platform } = process;
export const isMacOS = platform === 'darwin';

export const isWindows = platform === 'win32';

export const isLinux = platform === 'linux';

/**
 * @see https://learn.microsoft.com/en-us/windows/release-health/windows11-release-information
 * Windows 11 buildNumber starts from 22000.
 */
const detectingWindows11 = () => {
  if (!isWindows) return false;

  const release = os.release();
  const majorVersion = Number.parseInt(release.split('.')[0]);
  const buildNumber = Number.parseInt(release.split('.')[2]);

  return majorVersion === 10 && buildNumber >= 22000;
};

export const isWindows11 = detectingWindows11();
