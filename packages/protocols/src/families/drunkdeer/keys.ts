import type { KeyAction, MouseAction } from '@openkey/core';

/**
 * One key-table entry: three bytes, the same on DrunkDeer's and NuPhy's keyboards (both makers' own
 * web apps):
 *
 *   10 mm uu   modifier bits mm with key uu        20 bb 00   mouse button bits
 *   21 00 01   wheel up, 21 00 FF wheel down       30 lo hi   HID consumer usage
 *   40 nn 00   1 power, 2 sleep, 4 wake up         70 mm nn   macro mm, nn times
 *   90 rr 00   dynamic keystroke, record rr        91 rr 00   key that stays down until the next press
 *   92 rr tt   tap or hold, hold after tt × 10 ms  93–95 rr pp  key pair with key number pp
 *   F0 FF nn   layer nn while held                 F0 cc 00   other functions of the keyboard
 *   00 00 00   nothing                             FF 00 00   as on the layer below
 */
export type Triple = [type: number, a: number, b: number];

export const KeyType = {
  NONE: 0x00,
  KEYBOARD: 0x10,
  MOUSE: 0x20,
  WHEEL: 0x21,
  CONSUMER: 0x30,
  SYSTEM: 0x40,
  MACRO: 0x70,
  DYNAMIC: 0x90,
  TOGGLE: 0x91,
  TAP_HOLD: 0x92,
  PAIR_DEEPER: 0x93,
  PAIR_SOCD: 0x94,
  PAIR_HOLD: 0x95,
  FUNCTION: 0xf0,
  BELOW: 0xff,
} as const;

/** Entries that point at a record shared by all layers of a profile. */
export const isPair = (type: number): boolean =>
  type >= KeyType.PAIR_DEEPER && type <= KeyType.PAIR_HOLD;
export const hasRecord = (type: number): boolean =>
  type >= KeyType.DYNAMIC && type <= KeyType.PAIR_HOLD;

/** Matrix keys come first; the G keys of NuPhy boards start at byte 464 of a layer. */
const MATRIX_KEYS = 128;
const G_KEYS_AT = 464;
export const LAYER_BYTES = 512;
export const LAYERS = 4;
export const slotAt = (slot: number, layer = 0): number =>
  layer * LAYER_BYTES + (slot < MATRIX_KEYS ? slot * 3 : G_KEYS_AT + (slot - MATRIX_KEYS) * 3);
export function tripleOf(table: Uint8Array, slot: number, layer = 0): Triple {
  const at = slotAt(slot, layer);
  return [table[at] ?? 0, table[at + 1] ?? 0, table[at + 2] ?? 0];
}
export const codeOf = ([t, a, b]: Triple): number => (t << 16) | (a << 8) | b;
export const sameTriple = (x: Triple, y: Triple): boolean => codeOf(x) === codeOf(y);

export type KeyBrand = 'DrunkDeer' | 'NuPhy';

const SHARED_FUNCTIONS: Record<number, string> = {
  0xff0000: 'As on the layer below',
  0xf0fe00: 'Next layer',
  0xf00100: 'Keyboard lock',
  0xf00200: 'Win key lock',
  0xf00400: 'Windows mode',
  0xf00500: 'Mac mode',
  0xf00600: 'Switch Windows and Mac',
  0xf02e00: 'Next lighting effect',
  0xf02f00: 'Previous lighting effect',
  0xf03000: 'Lights on or off',
  0xf03200: 'Brightness up',
  0xf03300: 'Brightness down',
  0xf03400: 'Brightness in turn',
  0xf03600: 'Lighting speed up',
  0xf03700: 'Lighting speed down',
  0xf03b00: 'Lighting direction',
  0xf03e00: 'Next lighting colour',
  0xf01000: 'Side light brighter',
  0xf01100: 'Side light darker',
  0xf01200: 'Side light slower',
  0xf01300: 'Side light faster',
  0xf01500: 'Next side light colour',
};
/** Functions both apps name, but with other codes. */
const OWN_FUNCTIONS: Record<KeyBrand, Record<number, string>> = {
  DrunkDeer: {
    0xf00300: 'Swap WASD and arrow keys',
    0xf01f00: '2.4 GHz receiver',
    0xf01f01: 'Bluetooth 1',
    0xf01f02: 'Bluetooth 2',
    0xf01f03: 'Bluetooth 3',
    0xf01f04: 'USB cable',
    0xf05500: 'Rapid Trigger on or off',
    0xf0fd00: 'Profile 1',
    0xf0fc00: 'Profile 2',
    0xf0fb00: 'Profile 3',
    0xf0fa00: 'Profile 4',
  },
  NuPhy: {
    0xf01600: 'Next side light effect',
    0xf04000: '2.4 GHz receiver',
    0xf04001: 'Bluetooth 1',
    0xf04002: 'Bluetooth 2',
    0xf04003: 'Bluetooth 3',
    0xf0400f: 'USB cable',
    0xf05200: 'Sleep on or off',
    0xf05300: 'Screenshot of an area (Windows)',
    0xf05400: 'Screenshot (Windows)',
    0xf05500: 'Screenshot of an area (Mac)',
    0xf05600: 'Screenshot (Mac)',
  },
};
/** Start the firmware updater and clear the keyboard: shown when a key has them, never written. */
const NEVER = new Map([
  [0xf007, 'Firmware update mode'],
  [0xf008, 'Reset the keyboard'],
]);

export function functionLabel(code: number, brand: KeyBrand): string | undefined {
  const never = NEVER.get(code >>> 8);
  if (never) return never;
  const own = OWN_FUNCTIONS[brand][code] ?? SHARED_FUNCTIONS[code];
  // Factory tables also hold most of these with a 1 at the end.
  return own ?? ((code & 0xff) === 1 ? functionLabel(code - 1, brand) : undefined);
}
export const functionsOf = (
  brand: KeyBrand,
  codes: (code: number) => boolean = () => true,
): { code: number; label: string }[] =>
  Object.entries({ ...SHARED_FUNCTIONS, ...OWN_FUNCTIONS[brand] })
    .map(([code, label]) => ({ code: Number(code), label }))
    .filter(({ code }) => codes(code));

const MOUSE: readonly [MouseAction, Triple][] = [
  ['left', [KeyType.MOUSE, 1, 0]],
  ['right', [KeyType.MOUSE, 2, 0]],
  ['middle', [KeyType.MOUSE, 4, 0]],
  ['back', [KeyType.MOUSE, 8, 0]],
  ['forward', [KeyType.MOUSE, 16, 0]],
  ['wheel-up', [KeyType.WHEEL, 0, 1]],
  ['wheel-down', [KeyType.WHEEL, 0, 0xff]],
];
const SYSTEM: readonly [usage: number, code: number][] = [
  [0x81, 1],
  [0x82, 2],
  [0x83, 4],
];

/** A single key as records hold it: a modifier goes into the first byte, any other into the second. */
export const keyTriple = (usage: number): Triple =>
  usage >= 0xe0 && usage <= 0xe7
    ? [KeyType.KEYBOARD, 1 << (usage - 0xe0), 0]
    : [KeyType.KEYBOARD, 0, usage & 0xff];
/** The usage of an entry that is one plain key, or null. */
export function keyUsage([type, a, b]: Triple): number | null {
  if (type !== KeyType.KEYBOARD) return null;
  if (a === 0) return b || null;
  const bit = Math.log2(a);
  return b === 0 && Number.isInteger(bit) ? 0xe0 + bit : null;
}

/** Actions that need nothing but the entry itself. The rest stay byte for byte. */
export function decodePlain(t: Triple, brand: KeyBrand): KeyAction {
  const [type, a, b] = t;
  const code = codeOf(t);
  if (code === 0) return { kind: 'disabled' };
  const usage = keyUsage(t);
  if (usage !== null) return { kind: 'keyboard', usage, modifiers: 0 };
  if (type === KeyType.KEYBOARD) return { kind: 'keyboard', usage: b, modifiers: a };
  const mouse = MOUSE.find(([, m]) => sameTriple(m, t));
  if (mouse) return { kind: 'mouse', action: mouse[0] };
  if (type === KeyType.CONSUMER) return { kind: 'consumer', usage: a | (b << 8) };
  const system = type === KeyType.SYSTEM && b === 0 && SYSTEM.find(([, n]) => n === a);
  if (system) return { kind: 'system', usage: system[0] };
  if (type === KeyType.MACRO)
    return { kind: 'macro', index: a, mode: b > 1 ? 'repeat' : 'once', repeat: Math.max(1, b) };
  if (type === KeyType.FUNCTION && a === 0xff && b >= 1 && b < LAYERS)
    return { kind: 'layer', layer: b, mode: 'momentary' };
  const label = functionLabel(code, brand);
  if (label && !NEVER.has(code >>> 8)) return { kind: 'special', code, label };
  return { kind: 'raw', bytes: [...t], ...(label ? { label } : {}) };
}

export class UnencodableKeyError extends Error {}

export function encodePlain(a: KeyAction, brand: KeyBrand, macros: number): Triple {
  const no = (why: string): never => {
    throw new UnencodableKeyError(why);
  };
  switch (a.kind) {
    case 'disabled':
      return [0, 0, 0];
    case 'keyboard':
      return a.modifiers
        ? a.usage >= 0xe0
          ? [KeyType.KEYBOARD, a.modifiers | (1 << (a.usage - 0xe0)), 0]
          : [KeyType.KEYBOARD, a.modifiers & 0xff, a.usage & 0xff]
        : keyTriple(a.usage);
    case 'consumer':
      return [KeyType.CONSUMER, a.usage & 0xff, (a.usage >> 8) & 0xff];
    case 'system': {
      const hit = SYSTEM.find(([usage]) => usage === a.usage);
      return hit ? [KeyType.SYSTEM, hit[1], 0] : no('This keyboard does not have that system key.');
    }
    case 'mouse':
      return (
        MOUSE.find(([action]) => action === a.action)?.[1] ??
        no(`This keyboard has no mouse action "${a.action}".`)
      );
    case 'macro': {
      if (a.mode === 'toggle' || a.mode === 'while-held')
        no(
          'This keyboard plays a macro a set number of times; it cannot run until a key is let go.',
        );
      if (a.index < 0 || a.index >= macros) no(`This keyboard holds ${macros} macros.`);
      const runs = a.mode === 'once' ? 1 : a.repeat;
      if (!(runs >= 1 && runs <= 255)) no('A macro plays 1 to 255 times.');
      return [KeyType.MACRO, a.index, runs];
    }
    case 'layer':
      if (a.mode !== 'momentary' || a.layer < 1 || a.layer >= LAYERS)
        no('A key of this keyboard opens layer 1, 2 or 3 while it is held.');
      return [KeyType.FUNCTION, 0xff, a.layer];
    case 'special':
      if (NEVER.has(a.code >>> 8) || !functionLabel(a.code, brand))
        no('This keyboard function is not known.');
      return [a.code >>> 16, (a.code >> 8) & 0xff, a.code & 0xff];
    case 'raw': {
      const [type = 0, x = 0, y = 0] = a.bytes;
      if (a.bytes.length !== 3 || hasRecord(type))
        no(
          'This key points at a setting stored elsewhere in the keyboard, so it cannot be copied.',
        );
      if (NEVER.has((type << 8) | x)) no('OpenKey never puts this function on a key.');
      return [type, x, y];
    }
    default:
      return no(`${a.kind} cannot be stored in one key of this keyboard.`);
  }
}
