import { modifierBitForUsage, ProtocolError } from '@openkey/core';
import type { KeyAction, KeyboardLayout, KeymapState, LayerId } from '@openkey/core';
import type { ArbiterModel } from './models.js';

// Only codes identified in the factory tables are assignable.
const keyboard = new Map<number, number>([
  [40, 13],
  [41, 27],
  [42, 8],
  [43, 9],
  [44, 32],
  [45, 189],
  [46, 187],
  [47, 219],
  [48, 221],
  [49, 220],
  [51, 186],
  [52, 222],
  [53, 192],
  [54, 188],
  [55, 190],
  [56, 191],
  [57, 20],
  [70, 42],
  [73, 45],
  [74, 36],
  [75, 33],
  [76, 46],
  [77, 35],
  [78, 34],
  [79, 39],
  [80, 37],
  [81, 40],
  [82, 38],
  [100, 226],
  [224, 162],
  [225, 160],
  [226, 164],
  [227, 91],
  [228, 163],
  [229, 161],
  [230, 165],
]);
for (let i = 0; i < 26; i++) keyboard.set(4 + i, 65 + i);
for (let i = 0; i < 10; i++) keyboard.set(30 + i, 48 + ((i + 1) % 10));
for (let i = 0; i < 12; i++) keyboard.set(58 + i, 112 + i);
const media = new Map([
  [0xb6, 177],
  [0xb5, 176],
  [0xcd, 179],
  [0xea, 174],
  [0xe9, 175],
  [0xe2, 173],
]);
const byCode = new Map(Array.from(keyboard, ([usage, code]) => [code, usage] as const));

const smallFn = new Map([
  [53, 45],
  [12, 177],
  [18, 176],
  [19, 179],
  [47, 174],
  [48, 175],
  [49, 173],
  [76, 42],
  [75, 36],
  [78, 35],
  [225, 249],
  [226, 242],
  [230, 242],
  [227, 243],
  [40, 148],
  [229, 202],
  [82, 204],
  [81, 205],
  [80, 206],
  [79, 207],
]);
for (let i = 0; i < 10; i++) smallFn.set(30 + i, 112 + i);
smallFn.set(45, 122);
smallFn.set(46, 123);
const largeFn = new Map([
  [66, 177],
  [67, 179],
  [68, 176],
  [69, 42],
  [53, 45],
  [225, 249],
  [230, 242],
  [74, 35],
]);

export function defaults(m: ArbiterModel, layout: KeyboardLayout, layer: LayerId) {
  if (layer !== 'base' && !(layer === 'fn' && m.layers === 2))
    throw new ProtocolError('No such layer.');
  const overrides = m.productId === 0xa001 ? largeFn : smallFn;
  return layout.keys.map(({ usage, fnLocked }) => {
    if (layer === 'fn' && fnLocked) return undefined;
    const base = usage === 0 ? 245 : keyboard.get(usage);
    return layer === 'fn' ? (overrides.get(usage) ?? base) : base;
  });
}

function decode(code: number, param: number): KeyAction {
  if (!param) {
    const usage = byCode.get(code);
    if (usage !== undefined) return { kind: 'keyboard', usage, modifiers: 0 };
    for (const [u, value] of media) if (value === code) return { kind: 'consumer', usage: u };
    if (code === 245 || code === 242) return { kind: 'special', code, label: 'Fn' };
  }
  return { kind: 'raw', bytes: [code, param] };
}

export function encode(action: KeyAction): number {
  if (action.kind === 'consumer' && media.has(action.usage)) return media.get(action.usage)!;
  if (action.kind === 'keyboard') {
    const { usage, modifiers } = action;
    if (modifiers === 0 && keyboard.has(usage)) return keyboard.get(usage)!;
    if (usage === 0)
      for (let u = 224; u <= 230; u++)
        if (modifierBitForUsage(u) === modifiers) return keyboard.get(u)!;
  }
  throw new ProtocolError('This binding cannot be assigned.');
}

export function readLayer(data: Uint8Array, layer: LayerId, factory: (number | undefined)[]) {
  const slots: KeymapState['slots'] = {};
  const labels: KeymapState['slots'] = {};
  factory.forEach((own, slot) => {
    const i = 2 * (slot + (layer === 'fn' ? factory.length : 0));
    if (own !== undefined) labels[slot] = decode(own, 0);
    slots[slot] =
      own === data[i] && !data[i + 1] ? { kind: 'default' } : decode(data[i]!, data[i + 1]!);
  });
  return { slots, factory: labels, layer, provenance: 'device' as const };
}

export function editLayer(data: Uint8Array, state: KeymapState, factory: (number | undefined)[]) {
  for (const [key, action] of Object.entries(state.slots)) {
    const slot = Number(key);
    if (!Number.isInteger(slot) || String(slot) !== key || slot < 0 || slot >= factory.length)
      throw new ProtocolError('Invalid key.');
    const i = 2 * (slot + (state.layer === 'fn' ? factory.length : 0));
    if (
      action.kind === 'raw' &&
      action.bytes.length === 2 &&
      action.bytes[0] === data[i] &&
      action.bytes[1] === data[i + 1]
    )
      continue;
    const own = factory[slot];
    if (own === undefined) throw new ProtocolError('Reserved key.');
    if (
      action.kind === 'special' &&
      [242, 245].includes(action.code) &&
      action.code === data[i] &&
      !data[i + 1]
    )
      continue;
    const code = action.kind === 'default' ? own : encode(action);
    data.set([code, 0], i);
  }
}
