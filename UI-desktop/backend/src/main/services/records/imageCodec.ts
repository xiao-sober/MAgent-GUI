/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */

export function stripDataUrlPrefix(base64OrDataUrl: string): string {
  return base64OrDataUrl.replace(/^data:image\/\w+;base64,/, '');
}

export function base64ToBuffer(base64OrDataUrl: string): Buffer {
  const base64 = stripDataUrlPrefix(base64OrDataUrl);
  return Buffer.from(base64, 'base64');
}

