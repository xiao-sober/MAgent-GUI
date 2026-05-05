/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import * as env from './env';

let configuredPath: string | null = null;

export function configureUserDataPath() {
  if (configuredPath) {
    return configuredPath;
  }

  const configured = env.userDataDir?.trim();
  if (!configured) {
    configuredPath = app.getPath('userData');
    return configuredPath;
  }

  const userDataPath = path.resolve(configured);
  fs.mkdirSync(userDataPath, { recursive: true });
  app.setPath('userData', userDataPath);
  configuredPath = userDataPath;
  return configuredPath;
}
