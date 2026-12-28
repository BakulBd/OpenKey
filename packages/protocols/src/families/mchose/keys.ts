import { modifierBitForUsage } from '@openkey/core';
import type { DynamicKey, KeyAction, MacroPlayMode, MouseAction } from '@openkey/core';
import { check, integer } from './constants.js';
import { equal } from './session.js';

const buttons: MouseAction[] = ['left', 'right', 'middle', 'back', 'forward'];
const play = new Map<number, MacroPlayMode>([
  [0, 'while-held'],
  [1, 'once'],
  [255, 'toggle'],
]);
/** Built-in functions (type F0) by their first byte: shown on the key caps, kept as they are. */
const shortcuts: Record<number, string> = {
  2: 'Win lock',
  4: 'Windows',
  5: 'Mac',
  8: 'Reset',
  21: 'Bar +',
  22: 'Bar −',
  26: 'Bar colour',
  28: 'Bar off',
  46: 'Effect −',
  47: 'Effect +',
  48: 'Light mode',
  50: 'Light +',
  51: 'Light −',
  53: 'Light on/off',
  54: 'Speed +',
  55: 'Speed −',
  60: 'Colour −',
  61: 'Colour +',
  62: 'Colour',
  73: 'Charge',
  160: 'Bar effect',
  250: 'Profile +',
};
export const record = (b: Uint8Array, i: number, size = 3) => b.subarray(i * size, (i + 1) * size);

export function plain(b: Uint8Array): KeyAction {
  const t = b[0]!,
    a = b[1]!,
    c = b[2]!;
  if (t === 16) {
    if (!a && !c) return { kind: 'disabled' };
    if (!c && Number.isInteger(Math.log2(a)))
      return { kind: 'keyboard', usage: 224 + Math.log2(a), modifiers: 0 };
    return { kind: 'keyboard', usage: c, modifiers: a };
  }
  if (t === 48) return { kind: 'consumer', usage: a + 256 * c };
  if (t === 32 && !c && buttons[Math.log2(a)])
    return { kind: 'mouse', action: buttons[Math.log2(a)]! };
  if (t === 33 && !a && (c === 1 || c === 255))
    return { kind: 'mouse', action: c === 1 ? 'wheel-up' : 'wheel-down' };
  if (t === 64 && !c && [1, 2, 4].includes(a)) return { kind: 'system', usage: 129 + Math.log2(a) };
  if (t === 112 && a < 16 && play.has(c))
    return { kind: 'macro', index: a, mode: play.get(c)!, repeat: 1 };
  const label =
    t === 240 ? (a === 255 && c < 16 ? (c > 1 ? 'Fn ' + c : 'Fn') : shortcuts[a]) : undefined;
  return { kind: 'raw', bytes: [...b], ...(label ? { label } : {}) };
}

export function encode(k: KeyAction): number[] {
  switch (k.kind) {
    case 'keyboard': {
      const usage = integer(k.usage);
      const modifiers = integer(k.modifiers);
      check(usage || modifiers, 'Empty keyboard action.');
      const bit = modifierBitForUsage(usage);
      return bit ? [16, modifiers | bit, 0] : [16, modifiers, usage];
    }
    case 'disabled':
      return [16, 0, 0];
    case 'consumer':
      return [48, integer(k.usage, 65535) & 255, k.usage >> 8];
    case 'system':
      return [64, 1 << (integer(k.usage, 131, 129) - 129), 0];
    case 'macro': {
      const mode = [...play].find(([, m]) => m === k.mode);
      check(mode);
      return [112, integer(k.index, 15), mode[0]];
    }
    case 'mouse':
      if (k.action === 'wheel-up' || k.action === 'wheel-down')
        return [33, 0, k.action === 'wheel-up' ? 1 : 255];
      return [32, 1 << integer(buttons.indexOf(k.action), 4), 0];
    default:
      throw new RangeError('Unsupported key action.');
  }
}

export function key(u: number) {
  const mod = modifierBitForUsage(integer(u, 255, 1));
  return [16, mod ?? 0, mod ? 0 : u];
}

function single(b: Uint8Array) {
  check(b[0] === 16);
  if (!b[1]) return integer(b[2]!, 255, 1);
  check(!b[2]);
  return 224 + integer(Math.log2(b[1]!), 7);
}

export const sizes = { dynamic: 24, toggle: 3, hold: 6 };
export type Table = keyof typeof sizes;
export function table(t: number): Table | undefined {
  if (t === 144) return 'dynamic';
  if (t === 145) return 'toggle';
  if (t >= 146 && t <= 149) return 'hold';
}

function mask(stages: DynamicKey['stages']) {
  check(stages.length === 4 && stages[3] !== 'hold');
  let bits = 0;
  for (let i = 0; i < 4; i++) {
    const stage = stages[i];
    if (stage === 'tap') bits |= 1 << (3 * i);
    else if (stage === 'hold') {
      check(stages[i + 1] !== 'tap');
      bits |= 3 << (3 * i);
      if (stages[i + 1] === 'hold') bits |= 7 << (3 * i);
    } else check(stage === 'none');
  }
  return bits;
}

export function advanced(k: KeyAction) {
  if (k.kind === 'tap-hold')
    return { type: 146, value: [...key(k.tap), ...key(k.hold)], time: integer(k.ms / 10, 255, 1) };
  if (k.kind === 'key-toggle') return { type: 145, value: key(k.usage), time: 0 };
  check(k.kind === 'dynamic' && k.keys.length > 0 && k.keys.length <= 4 && k.depths.length === 4);
  const value = k.depths.map((d) => integer(d * 10, 40, 1));
  for (const row of k.keys) {
    const bits = mask(row.stages);
    value.push(...key(row.usage), bits & 255, bits >> 8);
  }
  while (value.length < 24) value.push(0);
  return { type: 144, value, time: 0 };
}

export function decode(b: Uint8Array, tables: Partial<Record<Table, Uint8Array>>): KeyAction {
  const name = table(b[0]!);
  const bank = name && tables[name];
  if (!bank || !name || b[0]! > 146 || b[1]! >= 32) return plain(b);
  const data = record(bank, b[1]!, sizes[name]);
  try {
    if (name === 'hold')
      return {
        kind: 'tap-hold',
        tap: single(data),
        hold: single(data.subarray(3)),
        ms: b[2]! * 10,
      };
    if (name === 'toggle') return { kind: 'key-toggle', usage: single(data) };
    const keys: DynamicKey[] = [];
    for (let p = 4; p < 24; p += 5) {
      if (!data[p]) continue;
      const bits = data[p + 3]! + 256 * data[p + 4]!;
      const stages = [0, 3, 6, 9].map((i) =>
        (bits >> i) & 2 ? 'hold' : (bits >> i) & 1 ? 'tap' : 'none',
      );
      keys.push({ usage: single(data.subarray(p)), stages: stages as DynamicKey['stages'] });
    }
    const depths = [data[0]! / 10, data[1]! / 10, data[2]! / 10, data[3]! / 10] as const;
    const action: KeyAction = { kind: 'dynamic', depths: [...depths], keys };
    check(equal(data, Uint8Array.from(advanced(action).value)));
    return action;
  } catch {
    return plain(b);
  }
}
