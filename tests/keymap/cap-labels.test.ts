import { describe, expect, it } from 'vitest';
import { capAction, capUsageName, keyboardUsages, nameKeys } from '@openkey/core';
import type { KeyAction, KeyboardLayout } from '@openkey/core';

const cap = (a: KeyAction) => capAction(a, capUsageName);

describe('key cap labels', () => {
  it('shortens every key name to what a 1u cap can show', () => {
    const long = keyboardUsages()
      .map((u) => capUsageName(0x07, u.usage))
      .filter((n) => n.length > 7);
    expect(long).toEqual([]);
    expect(capUsageName(0x07, 0xe0)).toBe('Ctrl');
    expect(capUsageName(0x07, 0x64)).toBe('\\');
    expect(capUsageName(0x07, 0x59)).toBe('1');
  });

  it('shows modifiers, layers, macros and mouse buttons compactly', () => {
    expect(cap({ kind: 'keyboard', usage: 0x06, modifiers: 0x01 })).toBe('Ctrl+C');
    expect(cap({ kind: 'keyboard', usage: 0x29, modifiers: 0x30 })).toBe('C+S+Esc');
    expect(cap({ kind: 'keyboard', usage: 0, modifiers: 0x02 })).toBe('Shift');
    expect(cap({ kind: 'layer', layer: 2, mode: 'momentary' })).toBe('MO(2)');
    expect(cap({ kind: 'layer', layer: 1, mode: 'toggle' })).toBe('TG(1)');
    expect(cap({ kind: 'macro', index: 0, mode: 'once', repeat: 1 })).toBe('M1');
    expect(cap({ kind: 'mouse', action: 'left' })).toBe('Click');
    expect(cap({ kind: 'consumer', usage: 0xe9 })).toBe('Vol +');
  });

  it('leaves the text to the full description when there is nothing shorter', () => {
    expect(cap({ kind: 'default' })).toBeUndefined();
    expect(cap({ kind: 'raw', bytes: [1, 2] })).toBeUndefined();
    expect(cap({ kind: 'special', code: 7 })).toBeUndefined();
  });
});

describe('names for keys without printed legends', () => {
  const key = (slot: number, label = '') => ({
    ...{ id: `k${slot}`, label, slot, light: null, usage: 0 },
    ...{ x: slot, y: 0, w: 1, h: 1 },
  });
  const board = (keys: KeyboardLayout['keys']): KeyboardLayout => ({
    ...{ id: 'b', name: 'b', width: keys.length, height: 1, keys, extras: [], source: 'test' },
  });
  const keyboard = (usage: number, modifiers = 0): KeyAction => ({
    ...{ kind: 'keyboard', usage, modifiers },
  });
  const slots = { 0: keyboard(0x1a), 1: keyboard(0, 0x20), 2: keyboard(0x06, 1) };
  const keymap = { layer: 'base', slots, provenance: 'device' } as const;

  it('uses the first layer for the name and for the key the tester listens to', () => {
    const named = nameKeys(board([key(0), key(1), key(2), key(3)]), keymap).keys;
    expect(named.map((k) => k.label)).toEqual(['W', 'RShift', 'Ctrl+C', '']);
    // A shortcut is several keys, so the tester has no single usage to wait for.
    expect(named.map((k) => k.usage)).toEqual([0x1a, 0xe5, 0, 0]);
  });

  it('leaves a board with printed legends alone', () => {
    const printed = board([key(0, 'Q'), key(1, 'W'), key(2)]);
    expect(nameKeys(printed, keymap)).toBe(printed);
  });

  it('names the keys of a board on which only the knob has a name', () => {
    const knob = board([key(0), key(1), key(2), key(3, '↻')]);
    expect(nameKeys(knob, keymap).keys.map((k) => k.label)).toEqual(['W', 'RShift', 'Ctrl+C', '↻']);
  });
});
