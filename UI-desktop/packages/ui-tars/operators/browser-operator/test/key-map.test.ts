/*
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';

import { KEY_MAPPINGS, resolveKeyInputs } from '../src/key-map';

describe('resolveKeyInputs', () => {
  it('supports pagedown aliases', () => {
    expect(resolveKeyInputs('pagedown')).toEqual(['PageDown']);
    expect(resolveKeyInputs('page down')).toEqual(['PageDown']);
    expect(resolveKeyInputs('pgdn')).toEqual(['PageDown']);
  });

  it('supports pageup aliases', () => {
    expect(resolveKeyInputs('pageup')).toEqual(['PageUp']);
    expect(resolveKeyInputs('page up')).toEqual(['PageUp']);
    expect(resolveKeyInputs('pgup')).toEqual(['PageUp']);
  });

  it('parses mixed separators for hotkeys', () => {
    expect(resolveKeyInputs('ctrl+page down')).toEqual([
      KEY_MAPPINGS.ctrl,
      'PageDown',
    ]);
    expect(resolveKeyInputs('ctrl shift end')).toEqual([
      KEY_MAPPINGS.ctrl,
      KEY_MAPPINGS.shift,
      'End',
    ]);
  });

  it('supports space aliases', () => {
    expect(resolveKeyInputs('space')).toEqual([' ']);
    expect(resolveKeyInputs('space bar')).toEqual([' ']);
  });

  it('throws for unsupported keys', () => {
    expect(() => resolveKeyInputs('not-a-key')).toThrow(
      'Unsupported key: not-a-key',
    );
  });
});
