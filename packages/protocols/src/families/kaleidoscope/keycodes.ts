import { ProtocolError } from '@openkey/core';
import type { KeyAction } from '@openkey/core';

export const transparent = { code: 0xffff, label: 'Transparent' } as const;

// HID masks in order of the five Kaleidoscope modifier bits.
const modifiers = [1, 4, 64, 2, 8];

function validLayer(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n < 42 && n !== 33 && n !== 34;
}

function consumer(code: number): boolean {
  return (code & 0xc800) === 0x4800;
}

export function decodeKey(code: number, offset = 0): KeyAction {
  if (code === 0xffff) return { kind: 'special', ...transparent };
  if (!code) return { kind: 'disabled' };
  const flags = code >> 8;
  const key = code & 255;
  if (flags < 32) {
    const mask = modifiers.reduce((m, bit, i) => (flags & (1 << i) ? m | bit : m), 0);
    return { kind: 'keyboard', usage: key, modifiers: mask };
  }
  if (consumer(code)) return { kind: 'consumer', usage: code & 0x3ff };
  if (flags === 0x44 && key < 84) {
    const n = key % 42;
    if (validLayer(n) && n >= offset)
      return { kind: 'layer', layer: n - offset, mode: key < 42 ? 'toggle' : 'momentary' };
  }
  return { kind: 'raw', bytes: [flags, key] };
}

function check(value: number, max: number): number {
  if (!Number.isInteger(value) || value < 0 || value > max)
    throw new ProtocolError('Key value outside the Focus encoding range.');
  return value;
}

/** `before` is the code now on the key: its HID type bits are kept when the usage is unchanged. */
export function encodeKey(a: KeyAction, offset = 0, before?: number): number {
  switch (a.kind) {
    case 'disabled':
      return 0;
    case 'special':
      if (a.code === transparent.code) return a.code;
      break;
    case 'keyboard': {
      if (check(a.modifiers, 255) & 0xb0)
        throw new ProtocolError('Focus cannot hold RCtrl, RShift or RGui as modifiers.');
      const flags = modifiers.reduce((f, bit, i) => (a.modifiers & bit ? f | (1 << i) : f), 0);
      return (flags << 8) | check(a.usage, 255);
    }
    case 'consumer':
      if (before !== undefined && consumer(before) && (before & 1023) === a.usage)
        return check(before, 65535);
      return 0x4800 | check(a.usage, 1023);
    case 'layer': {
      const n = a.layer + offset;
      if (a.layer < 0 || !validLayer(n)) throw new ProtocolError('Invalid Focus layer.');
      return 0x4400 + n + (a.mode === 'momentary' ? 42 : 0);
    }
    case 'raw':
      if (a.bytes.length === 2) return (check(a.bytes[0]!, 255) << 8) | check(a.bytes[1]!, 255);
  }
  throw new ProtocolError('Unsupported Focus key action.');
}
