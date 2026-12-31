import { ProtocolError, modifierBitForUsage, validateMacro } from '@openkey/core';
import type { KeyAction, KeyboardLayout, KeymapState, Macro, PerKeyRgb } from '@openkey/core';
import { LIGHTS } from './models.js';
import type { Gk6xBoard } from './models.js';
import { crc, LIGHT_BYTES, MACRO_BYTES, MACROS, view } from './session.js';

function check(ok: unknown): asserts ok {
  if (!ok) throw new ProtocolError('This keyboard cannot store this key, colour or macro.');
}

const byte = (v: number) => Number.isInteger(v) && v >= 0 && v <= 255;

function key(usage: number, mods = 0): number {
  const bit = modifierBitForUsage(usage);
  check(byte(usage) && byte(mods) && (bit || (usage >= 4 && usage <= 101) || (!usage && mods)));
  return bit ? mods | bit : (usage << 8) | mods;
}

/** Media, browser and program keys that the tool lists. */
const CONSUMER = [
  0xb5, 0xb6, 0xb7, 0xcd, 0xe2, 0xe9, 0xea, 0x183, 0x18a, 0x192, 0x221, 0x223, 0x224, 0x225, 0x226,
  0x227, 0x22a,
];
const MOUSE = { left: 1, right: 2, middle: 4, back: 8, forward: 16 } as const;

/** The program sends this for every unchanged key: the firmware then uses what it has for it. */
const UNCHANGED = 0xffffffff;

export function encodeAction(action: KeyAction): number {
  switch (action.kind) {
    case 'default':
      return UNCHANGED;
    case 'keyboard':
      return 0x02000000 | key(action.usage, action.modifiers);
    case 'disabled':
      return 0x02000000;
    case 'consumer':
      check(CONSUMER.includes(action.usage));
      return 0x03000000 | action.usage;
    case 'mouse':
      check(Object.hasOwn(MOUSE, action.action));
      return 0x01010000 | MOUSE[action.action as keyof typeof MOUSE];
    case 'macro':
      check(action.mode === 'once' && Number.isInteger(action.index));
      check(action.index >= 0 && action.index < MACROS);
      return 0x0a010000 | action.index;
    default:
      throw new ProtocolError('A key of this keyboard cannot do this.');
  }
}

export function keyBytes(
  { layout, count }: { layout: KeyboardLayout; count: number },
  slots: KeymapState['slots'],
): Uint8Array {
  const data = new Uint8Array(count * 4).fill(255);
  for (const [id, action] of Object.entries(slots)) {
    const slot = Number(id);
    check(slot >= 0 && layout.keys.some((k) => k.slot === slot));
    view(data).setUint32(slot * 4, encodeAction(action), true);
  }
  return data;
}

// The keyboard does not say how much room its macros have, so the size stays 0: unknown.
export const limits = { slots: MACROS, storageBytes: 0, minDelayMs: 0, maxDelayMs: 65535 };

/** Keys and buttons that fit into one macro. */
const STEPS = 63;

/**
 * One record for each macro: a header with a checksum, then eight bytes for each key: what it is and
 * whether it goes down, then the wait after it. All macros of the keyboard are stored at once.
 */
export function macroBytes(macros: Macro[]): Uint8Array {
  check(new Set(macros.map((m) => m.index)).size === macros.length);
  const data = new Uint8Array(macros.length * MACRO_BYTES);
  macros.forEach((m, i) => {
    const name = `Macro ${m.index + 1}`;
    const problems = validateMacro(m, limits);
    if (problems.length) throw new ProtocolError(`${name}: ${problems.join('; ')}`);
    const record = data.subarray(i * MACRO_BYTES, (i + 1) * MACRO_BYTES);
    let steps = 0;
    let wait = 0;
    for (const event of m.events) {
      if (event.type === 'delay') {
        if (!steps) throw new ProtocolError(`${name} has to start with a key, not with a wait.`);
        wait += event.ms;
        if (wait > limits.maxDelayMs)
          throw new ProtocolError(`${name} has a wait that is too long.`);
        view(record).setUint16(4 + steps * 8, wait, true);
        continue;
      }
      if (steps === STEPS)
        throw new ProtocolError(`${name} is too long: ${STEPS} presses and releases fit.`);
      wait = 0;
      const [value, modifiers] =
        event.type === 'mouse'
          ? [MOUSE[event.button], 0]
          : [key(event.usage) >> 8, key(event.usage) & 255];
      const type = event.type === 'mouse' ? 2 : 1;
      record.set([value, modifiers, event.down ? 1 : 2, type, 0, 0, 0, 3], 8 + steps++ * 8);
    }
    // Without a wait at the end, the last key has no second half.
    if (!wait) record[7 + steps * 8] = 0;
    const words = steps * 2 - (wait ? 0 : 1);
    record.set([0xaa, 0x55, 0, 0, words, m.index, 1, 1]);
    view(record).setUint16(2, crc(record.subarray(8, 8 + words * 4)), true);
  });
  return data;
}

/** One still picture for the whole keyboard. A light without a colour goes dark. */
export function colorBytes(
  { layout, twins }: Pick<Gk6xBoard, 'layout' | 'twins'>,
  colors: PerKeyRgb,
): Uint8Array {
  const data = new Uint8Array(LIGHT_BYTES);
  data.fill(255, 16, 512);
  view(data).setUint32(0, 512, true);
  view(data).setUint32(4, 1, true);
  view(data).setUint16(514, LIGHTS * 4, true);
  for (const [id, { r, g, b }] of Object.entries(colors)) {
    const light = Number(id);
    check(layout.keys.some((k) => k.light === light));
    check(byte(r) && byte(g) && byte(b));
    for (const at of [light, ...(twins.get(light) ?? [])])
      data.set([r, g, b, r || g || b ? 255 : 0], 516 + 4 * at);
  }
  return data;
}
