/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import crypto from 'node:crypto';

/**
 * Deterministic UUID (RFC 4122 variant, version 5-like) from an input string.
 *
 * This avoids adding extra deps while keeping idempotent IDs for migrations.
 */
export function deterministicUuid(input: string): string {
  const hash = crypto.createHash('sha1').update(input).digest();
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = hash[i] ?? 0;
  }

  // Set version to 5 (0101)
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  // Set variant to RFC 4122 (10xxxxxx)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

export function sha256(buffer: Buffer): Buffer {
  return crypto
    .createHash('sha256')
    .update(buffer as unknown as Uint8Array)
    .digest();
}
