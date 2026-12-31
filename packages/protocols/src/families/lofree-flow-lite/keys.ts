import { ProtocolError, modifierBitForUsage } from '@openkey/core';
import type { KeyAction, LayerId, MouseAction } from '@openkey/core';
import { MACRO_SLOTS, MAPS, checkByte, record } from './constants.js';
import { physical } from './models.js';

const media = new Set([
  0x6f, 0x70, 0xb5, 0xb6, 0xb7, 0xcd, 0xe2, 0xe9, 0xea, 0x183, 0x18a, 0x192, 0x194, 0x221, 0x223,
  0x224, 0x225, 0x226, 0x227, 0x22a,
]);
const ordinary = new Set([...physical.values()].filter((v) => v > 0 && v < 224));
const buttons: MouseAction[] = ['left', 'right', 'middle', 'back', 'forward'];
export const specials = [
  { code: 0x601, label: 'Fn' },
  { code: 0x602, label: 'Mac Fn' },
  { code: 0x505, label: 'Next effect' },
  { code: 0x506, label: 'Previous effect' },
  { code: 0x50c, label: 'Faster' },
  { code: 0x50d, label: 'Slower' },
  { code: 0x50f, label: 'Brighter' },
  { code: 0x510, label: 'Dimmer' },
  { code: 0x511, label: 'Check battery' },
  { code: 0x512, label: 'Toggle light' },
  { code: 0x513, label: 'Fn lock' },
];

export function mapStart(layer: LayerId): number {
  if (!Object.hasOwn(MAPS, layer)) throw new ProtocolError('Unknown Flow Lite layer.');
  return MAPS[layer as keyof typeof MAPS];
}

export function unpack(b: Uint8Array): KeyAction {
  const type = b[0];
  const value = b[1]! + 256 * b[2]!;
  if (b.length === 4 && !checkByte(b)) {
    if (!type && !value) return { kind: 'disabled' };
    if (type === 1 && Number.isInteger(Math.log2(value)) && value <= 128)
      return { kind: 'keyboard', usage: 224 + Math.log2(value), modifiers: 0 };
    if (type === 2 && ordinary.has(value)) return { kind: 'keyboard', usage: value, modifiers: 0 };
    // A shortcut holds its modifiers in the low byte, a macro its slot; it plays once.
    if (type === 7 && b[1] && ordinary.has(b[2]!))
      return { kind: 'keyboard', usage: b[2]!, modifiers: b[1] };
    if (type === 8 && b[1]! < MACRO_SLOTS && b[2] === 1)
      return { kind: 'macro', index: b[1]!, mode: 'once', repeat: 1 };
    if (type === 3 && media.has(value)) return { kind: 'consumer', usage: value };
    const action = buttons[Math.log2(value)];
    if (type === 10 && action) return { kind: 'mouse', action };
    const item = specials.find((s) => s.code === type! * 256 + value && value < 256);
    if (item) return { kind: 'special', ...item };
  }
  return { kind: 'raw', bytes: [...b] };
}

export function pack(a: KeyAction): Uint8Array {
  if (a.kind === 'disabled') return record(0, 0, 0);
  if (a.kind === 'keyboard' && a.modifiers === 0 && Number.isInteger(a.usage)) {
    const bit = modifierBitForUsage(a.usage);
    if (bit) return record(1, bit, 0);
    if (ordinary.has(a.usage)) return record(2, a.usage, 0);
  }
  if (
    a.kind === 'keyboard' &&
    ordinary.has(a.usage) &&
    Number.isInteger(a.modifiers) &&
    a.modifiers > 0 &&
    a.modifiers < 256
  )
    return record(7, a.modifiers, a.usage);
  if (
    a.kind === 'macro' &&
    a.mode === 'once' &&
    Number.isInteger(a.index) &&
    a.index >= 0 &&
    a.index < MACRO_SLOTS
  )
    return record(8, a.index, 1);
  if (a.kind === 'consumer' && media.has(a.usage)) return record(3, a.usage & 255, a.usage >> 8);
  if (a.kind === 'special' && specials.some((s) => s.code === a.code))
    return record(a.code >> 8, a.code & 255, 0);
  if (a.kind === 'mouse' && buttons.includes(a.action))
    return record(10, 1 << buttons.indexOf(a.action), 0);
  throw new ProtocolError('Unsupported Flow Lite assignment.');
}

export function baseKey(slot: number): Uint8Array {
  const usage = physical.get(slot);
  if (usage === undefined) throw new ProtocolError('No key here.');
  return usage ? pack({ kind: 'keyboard', usage, modifiers: 0 }) : record(6, 1, 0);
}
