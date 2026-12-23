import type { KeyAction, MacroPlayMode, MouseAction } from '@openkey/core';

/**
 * ROYUAN key slots: 128 slots × 4 bytes per layer (sharkfin docs/PROTOCOL.md "Keymap", "Slot values";
 * ROYUAN's web driver for the rest). Both command sets use the same values:
 *
 *   00 mm uu 00   key uu, with the modifier key mm (E0–E3) or 00
 *   00 mm nn uu   key uu with one or two modifier keys (`00 00 E3 2E` = Win + =)
 *   01 00 F0…F4   mouse buttons: left, right, middle, back, forward
 *   01 00 F5 xx   wheel: 01 up, FF down
 *   02 uu 00 00   system: 81 power, 82 sleep, 83 wake
 *   03 00 lo hi   HID consumer usage
 *   08 00 03 00   next profile, 08 00 04 nn profile nn
 *   09 tt nn 00   macro nn: tt 0 as often as the macro says, 1 on and off, 2 while held
 *   0A 01 xx 00   the Fn key
 *   00 00 00 00   base layer: key disabled; Fn layer: falls through to the base layer
 *
 * Everything else is kept as the exact four bytes, so a key read from the keyboard is never rewritten
 * by accident.
 */
export const SLOTS = 128;
export const SLOT_BYTES = 4;
/** Slots 126 and 127 are never written (not transmitted by the vendor's bulk upload). */
export const WRITABLE_SLOTS = 126;

type Bytes = Uint8Array | readonly number[];
export type SlotValue = [number, number, number, number];

const isModifier = (u: number) => u >= 0xe0 && u <= 0xe7;
const isLeftModifier = (u: number) => u >= 0xe0 && u <= 0xe3;

const MOUSE: readonly [MouseAction, number, number][] = [
  ['left', 0xf0, 0],
  ['right', 0xf1, 0],
  ['middle', 0xf2, 0],
  ['back', 0xf3, 0],
  ['forward', 0xf4, 0],
  ['wheel-up', 0xf5, 0x01],
  ['wheel-down', 0xf5, 0xff],
];

/**
 * Functions of the keyboard itself. ROYUAN's app names the profile and radio codes; the others are the
 * ones hundreds of factory Fn layers have on the keys their manuals print them for (Fn + arrows, Fn +
 * Win …). A keyboard is only offered those its own factory layers use.
 */
const FUNCTIONS: Record<number, string> = {
  0x0d020100: 'Brightness up',
  0x0d020200: 'Brightness down',
  0x0d030200: 'Lighting speed up',
  0x0d030100: 'Lighting speed down',
  0x0d010000: 'Next lighting effect',
  0x0a030000: 'Win key lock',
  0x0a0a0000: 'Swap WASD and arrow keys',
  0x0e000000: 'Bluetooth 1',
  0x0e000100: 'Bluetooth 2',
  0x0e000200: 'Bluetooth 3',
  0x0e000500: '2.4 GHz receiver',
  0x0e000600: 'USB cable',
  0x08000300: 'Next profile',
  0x08000400: 'Profile 1',
  0x08000401: 'Profile 2',
  0x08000402: 'Profile 3',
  0x08000403: 'Profile 4',
};

export const functionLabel = (code: number): string | undefined => FUNCTIONS[code];

export const codeOf = (b: Bytes): number =>
  (((b[0] ?? 0) << 24) | ((b[1] ?? 0) << 16) | ((b[2] ?? 0) << 8) | (b[3] ?? 0)) >>> 0;
export const bytesOf = (code: number): SlotValue => [
  code >>> 24,
  (code >>> 16) & 0xff,
  (code >>> 8) & 0xff,
  code & 0xff,
];

/** The Fn key: it opens the other layer, so it is never replaced. */
export const isFnCode = (code: number): boolean => code >>> 16 === 0x0a01;

/** Key types with a function of the keyboard that has no name here. */
const KEYBOARD_FUNCTION = [0x02, 0x08, 0x0a, 0x0b, 0x0d, 0x0e, 0x12, 0x13];

/** `macroRuns` is how often a macro plays: the macro itself says so, not the key. */
export function decodeSlot(
  b: Bytes,
  fnLayer: boolean,
  macroRuns: (index: number) => number = () => 1,
): KeyAction {
  const [t, b1, b2, b3] = [b[0] ?? 0, b[1] ?? 0, b[2] ?? 0, b[3] ?? 0];
  const code = codeOf(b);
  if (code === 0) return fnLayer ? { kind: 'default' } : { kind: 'disabled' };
  if (t === 0x00) {
    const held = [b1, b2, b3].filter(isModifier);
    const keys = [b1, b2, b3].filter((u) => u && !isModifier(u));
    if (!keys.length && held.length === 1 && b2)
      return { kind: 'keyboard', usage: b2, modifiers: 0 };
    if (keys.length === 1 && keys[0] !== b1)
      return {
        kind: 'keyboard',
        usage: keys[0]!,
        modifiers: held.reduce((bits, u) => bits | (1 << (u - 0xe0)), 0),
      };
  }
  if (t === 0x01 && b1 === 0) {
    const hit = MOUSE.find(([, button, wheel]) => button === b2 && wheel === b3);
    if (hit) return { kind: 'mouse', action: hit[0] };
  }
  if (t === 0x02 && b1 >= 0x81 && b1 <= 0x83 && b2 === 0 && b3 === 0)
    return { kind: 'system', usage: b1 };
  if (t === 0x03 && b1 === 0) return { kind: 'consumer', usage: b2 | (b3 << 8) };
  if (t === 0x09 && b1 <= 2 && b3 === 0) {
    const runs = b1 === 0 ? macroRuns(b2) : 1;
    const mode: MacroPlayMode =
      b1 === 1 ? 'toggle' : b1 === 2 ? 'while-held' : runs > 1 ? 'repeat' : 'once';
    return { kind: 'macro', index: b2, mode, repeat: runs };
  }
  const label = functionLabel(code);
  if (label) return { kind: 'special', code, label };
  return {
    kind: 'raw',
    bytes: [t, b1, b2, b3],
    ...(isFnCode(code)
      ? { label: 'Fn' }
      : KEYBOARD_FUNCTION.includes(t)
        ? { label: 'Keyboard function' }
        : {}),
  };
}

export class UnencodableSlotError extends Error {}

export function encodeSlot(a: KeyAction, fnLayer: boolean): SlotValue {
  switch (a.kind) {
    case 'keyboard': {
      const held = [0, 1, 2, 3, 4, 5, 6, 7]
        .filter((bit) => a.modifiers & (1 << bit))
        .map((bit) => 0xe0 + bit);
      if (!held.length) return [0x00, 0x00, a.usage & 0xff, 0x00];
      if (!a.usage || isModifier(a.usage) || held.length > 2)
        throw new UnencodableSlotError(
          'A key of this keyboard holds one or two modifiers with one other key.',
        );
      if (held.length === 1) return [0x00, 0x00, held[0]!, a.usage & 0xff];
      // The first of two has to be a left one; the numbers rise, so it is if any is.
      if (!isLeftModifier(held[0]!))
        throw new UnencodableSlotError(
          'Of two modifiers, this keyboard needs one from the left side.',
        );
      return [0x00, held[0]!, held[1]!, a.usage & 0xff];
    }
    case 'consumer':
      return [0x03, 0x00, a.usage & 0xff, (a.usage >> 8) & 0xff];
    case 'system':
      if (a.usage < 0x81 || a.usage > 0x83)
        throw new UnencodableSlotError('This system key is not known on ROYUAN keyboards.');
      return [0x02, a.usage, 0, 0];
    case 'mouse': {
      const hit = MOUSE.find(([action]) => action === a.action);
      if (!hit) throw new UnencodableSlotError(`Mouse ${a.action} is not known on this keyboard.`);
      return [0x01, 0x00, hit[1], hit[2]];
    }
    case 'macro':
      return [0x09, a.mode === 'toggle' ? 1 : a.mode === 'while-held' ? 2 : 0, a.index & 0xff, 0];
    case 'special':
      if (!functionLabel(a.code))
        throw new UnencodableSlotError('This keyboard function is not known.');
      return bytesOf(a.code);
    case 'disabled':
      if (fnLayer)
        throw new UnencodableSlotError(
          'On the Fn layer an empty slot falls through; it cannot disable a key.',
        );
      return [0, 0, 0, 0];
    case 'default':
      if (!fnLayer)
        throw new UnencodableSlotError('The base layer has no default other than its own value.');
      return [0, 0, 0, 0];
    case 'raw':
      return [a.bytes[0] ?? 0, a.bytes[1] ?? 0, a.bytes[2] ?? 0, a.bytes[3] ?? 0];
    default:
      throw new UnencodableSlotError(`${a.kind} is not written on ROYUAN boards yet.`);
  }
}
