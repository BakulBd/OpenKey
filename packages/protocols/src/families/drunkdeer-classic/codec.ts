import { ProtocolError } from '@openkey/core';
import type { EffectDescriptor, KeyAction, MouseAction, Rgb } from '@openkey/core';
import type { ClassicModel, Precision } from './boards.js';

/**
 * Packets of 63 bytes on report 4 (the maker's web app). The keyboard answers each one with a report
 * that starts with the same byte.
 *
 *   A0 02 00                 who are you: model bytes at 4–6, firmware at 7–8, switches at 15–32
 *   A0 02 04 part 0E layer   nine keys: number + five bytes each, A5 at byte 60
 *   AE 01 00 00 …            effect, speed, brightness, colour
 *   AE 01 t 00 13 06 b FF …  13 keys: 80 + number, red, green, blue; FF ends the list
 *   B5 …                     Turbo, Rapid Trigger and key-pair switches
 *   B6 01|04|05 00 part …    actuation, press and release distance in one byte for each of 59 keys
 *   FD 01|04|05 part …       the same in two bytes for each of 30 keys; FD 07 asks for them
 *   FC 0A|01|05              clear, set, ask for key pairs
 *   C2 20 …                  light strip of the X60
 *
 * AA (resets the keyboard), AB (deletes a profile) and A2 (changes how many there are) are never sent.
 */
export const REPORT_ID = 4;
export const REPORT_BYTES = 63;
export const KEYS = 126;
export const LAYERS = 3;
const KEYS_PER_PART = 9;
const PARTS = KEYS / KEYS_PER_PART;

export const Head = {
  REMAP: 0xa0,
  LIGHT: 0xae,
  SWITCHES: 0xb5,
  DISTANCE_BYTE: 0xb6,
  STRIP: 0xc2,
  PAIRS: 0xfc,
  DISTANCE_WORD: 0xfd,
} as const;
/** Everything OpenKey sends; the session refuses the rest. */
export const ALLOWED: ReadonlySet<number> = new Set(Object.values(Head));

export function packet(...bytes: number[]): Uint8Array {
  const p = new Uint8Array(REPORT_BYTES);
  p.set(bytes);
  return p;
}
export const IDENTIFY = packet(Head.REMAP, 2);

// ── Keys ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * A key as one number: a HID usage up to FF, or two bytes of another kind:
 *   90–96 00 media keys, B0–B8 00 mouse, FB nn lighting and locks, FD nn switch modes, FF/FE 00 Fn keys.
 */
const Kind = { USAGE: 0xfc, LIGHTS: 0xfb, MODES: 0xfd, FN: 0xff, FN2: 0xfe } as const;
/** The Win key has no modifier bit here: it goes out like a letter. */
const MODIFIER_BIT: Record<number, number> = {
  0xe0: 1,
  0xe1: 2,
  0xe2: 4,
  0xe4: 16,
  0xe5: 32,
  0xe6: 64,
};
const MEDIA: readonly [usage: number, code: number][] = [
  [0xe9, 0x9000],
  [0xea, 0x9100],
  [0xe2, 0x9200],
  [0xcd, 0x9300],
  [0xb7, 0x9400],
  [0xb6, 0x9500],
  [0xb5, 0x9600],
];
const MOUSE: readonly [MouseAction, number][] = [
  ['left', 0xb000],
  ['right', 0xb100],
  ['middle', 0xb200],
  ['wheel-up', 0xb500],
  ['wheel-down', 0xb600],
];
const FUNCTIONS: Record<number, string> = {
  0xfb0e: 'Lights on or off',
  0xfb01: 'Next lighting effect',
  0xfb02: 'Previous lighting effect',
  0xfb00: 'Lighting effects in turn',
  0xfb09: 'Next lighting colour',
  0xfb0d: 'Pause the lighting',
  0xfb04: 'Brightness up',
  0xfb05: 'Brightness down',
  0xfb07: 'Lighting speed up',
  0xfb08: 'Lighting speed down',
  0xfb10: 'Win key lock',
  0xb700: 'Scroll left',
  0xb800: 'Scroll right',
};
const FINE_FUNCTIONS: Record<number, string> = {
  0xfd07: 'Last key wins on or off',
  0xfd08: 'Turbo on or off',
  0xfd20: 'Rapid Trigger on or off',
  0xfd30: 'Rapid Trigger: hardcore',
  0xfd31: 'Rapid Trigger: competitive',
  0xfd32: 'Rapid Trigger: standard',
};
export const functionsOf = (precision: Precision): { code: number; label: string }[] =>
  Object.entries({ ...FUNCTIONS, ...(precision === 'fine' ? FINE_FUNCTIONS : {}) }).map(
    ([code, label]) => ({ code: Number(code), label }),
  );

export function decodeKey(code: number): KeyAction {
  if (code === 0) return { kind: 'disabled' };
  if (code <= 0xff) return { kind: 'keyboard', usage: code, modifiers: 0 };
  if (code === 0xff00 || code === 0xfe00)
    return { kind: 'layer', layer: code === 0xff00 ? 1 : 2, mode: 'momentary' };
  const media = MEDIA.find(([, c]) => c === code);
  if (media) return { kind: 'consumer', usage: media[0] };
  const mouse = MOUSE.find(([, c]) => c === code);
  if (mouse) return { kind: 'mouse', action: mouse[0] };
  const label = FUNCTIONS[code] ?? FINE_FUNCTIONS[code];
  return label
    ? { kind: 'special', code, label }
    : { kind: 'raw', bytes: [code >> 8, code & 0xff], label: 'Function of the maker’s app' };
}

export function encodeKey(a: KeyAction, precision: Precision): number {
  const no = (why: string): never => {
    throw new ProtocolError(why);
  };
  switch (a.kind) {
    case 'disabled':
      return 0;
    case 'keyboard':
      if (a.modifiers)
        no('This keyboard cannot store a key together with Ctrl, Shift, Alt or Win.');
      return a.usage & 0xff;
    case 'consumer':
      return MEDIA.find(([u]) => u === a.usage)?.[1] ?? no('This keyboard has no such media key.');
    case 'mouse':
      return (
        MOUSE.find(([m]) => m === a.action)?.[1] ??
        no(`This keyboard has no mouse action "${a.action}".`)
      );
    case 'layer':
      return a.mode === 'momentary' && (a.layer === 1 || a.layer === 2)
        ? a.layer === 1
          ? 0xff00
          : 0xfe00
        : no('A key of this keyboard opens Fn or Fn2 while it is held.');
    case 'special':
      return functionsOf(precision).some((f) => f.code === a.code)
        ? a.code
        : no('This keyboard function is not known.');
    default:
      return no(`This keyboard cannot store "${a.kind}" on a key.`);
  }
}

function keyBytes(code: number): number[] {
  const kind = code >> 8;
  if (kind) return [kind, code & 0xff, 0, 0, 0];
  const bit = MODIFIER_BIT[code];
  return bit ? [Kind.USAGE, bit, 0, 0, 0] : [Kind.USAGE, 0, code, 0, 0];
}

/** The whole layer in 14 packets; keys that are not in the table stay as they are. */
export function keyPackets(layer: number, table: ReadonlyMap<number, number>): Uint8Array[] {
  return Array.from({ length: PARTS }, (_, part) => {
    const p = packet(Head.REMAP, 2, 4, part + 1, PARTS, layer + 1);
    for (let i = 0; i < KEYS_PER_PART; i++) {
      const slot = part * KEYS_PER_PART + i;
      const code = table.get(slot);
      if (code !== undefined) p.set([slot, ...keyBytes(code)], 6 + i * 6);
    }
    p[60] = 0xa5;
    return p;
  });
}

// ── Lighting ──────────────────────────────────────────────────────────────────────────────────────

export const LEVEL_MAX = 9;
export const CUSTOM_EFFECT = 1000;
/** Mode number of the packets with a colour for each key. */
const CUSTOM_MODE = 19;
const NAMES: Record<number, string> = {
  1: 'Off',
  2: 'Rotating marquee',
  3: 'Spectrum wave',
  4: 'Surf to the right',
  5: 'Breathing',
  6: 'Surf to the middle',
  7: 'Spectrum',
  8: 'Ripple',
  9: 'Static',
  10: 'Light on key press',
  11: 'Snake to the middle',
  12: 'Fountain',
  13: 'Key laser',
  14: 'Glowing fish',
  15: 'Crossing surf',
  16: 'Heart',
  17: 'Traffic',
  18: 'Snake game',
  19: 'Raindrops',
  22: 'Stars',
  23: 'Surf down',
  24: 'Surf back and forth',
  25: 'Random fountain',
  26: 'Dance',
};
/** Effects that take a colour; all of them but Static also offer changing colours. */
const COLORED = new Set([3, 5, 8, 9, 10, 13, 19]);
/** Name numbers in the order of the keyboards' effect numbers, or `[name, effect number]`. */
const EFFECTS: Record<ClassicModel['effects'], readonly (number | [name: number, id: number])[]> = {
  G: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
  A75: [1, 2, 9, 7, 5, 10, 22, 3, 6, 23, 8, 14, 12, 17, 18, 24, 15, 13, 25],
  'G65 Lite': [1, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 16],
  Ultra: [
    [1, 240],
    [7, 0],
    [9, 1],
    [4, 2],
    [5, 3],
    [11, 4],
    [10, 5],
    [2, 6],
    [6, 7],
    [12, 8],
    [13, 9],
    [15, 10],
    [17, 11],
    [14, 12],
    [8, 13],
    [26, 14],
    [18, 15],
    [25, 16],
    [16, 17],
  ],
  X60: [
    [1, 240],
    [2, 0],
    [4, 2],
    [5, 3],
    [6, 4],
    [7, 5],
    [8, 6],
    [9, 7],
    [10, 8],
    [11, 9],
    [12, 10],
    [13, 11],
    [14, 12],
    [15, 13],
    [16, 14],
    [17, 15],
    [18, 16],
    [19, 17],
  ],
};

export function effectsOf(list: ClassicModel['effects'], perKey: boolean): EffectDescriptor[] {
  const effects = EFFECTS[list].map((e, i): EffectDescriptor => {
    const [name, id] = typeof e === 'number' ? [e, i] : e;
    const on = name !== 1;
    return {
      id,
      name: NAMES[name]!,
      controls: {
        color: COLORED.has(name),
        colorful: COLORED.has(name) && name !== 9,
        brightness: on,
        speed: on && name !== 9,
        direction: [],
      },
    };
  });
  if (perKey)
    effects.push({
      id: CUSTOM_EFFECT,
      name: 'Per-key',
      controls: { color: false, colorful: false, brightness: true, speed: false, direction: [] },
    });
  return effects;
}
export const offEffect = (list: ClassicModel['effects']): number =>
  list === 'Ultra' || list === 'X60' ? 240 : 0;

/** The seven colours of the keyboard's own effects, in its order (its number is one higher). */
export const PALETTE: readonly Rgb[] = [
  { r: 255, g: 0, b: 0 },
  { r: 0, g: 255, b: 0 },
  { r: 0, g: 0, b: 255 },
  { r: 255, g: 255, b: 0 },
  { r: 255, g: 0, b: 255 },
  { r: 0, g: 255, b: 255 },
  { r: 255, g: 255, b: 255 },
];
export function nearest(c: Rgb): number {
  const far = (p: Rgb) => (p.r - c.r) ** 2 + (p.g - c.g) ** 2 + (p.b - c.b) ** 2;
  return PALETTE.reduce((best, p, i) => (far(p) < far(PALETTE[best]!) ? i : best), 0);
}

/** `color`: 0 = changing colours, else a place in the palette + 1. */
export const effectPacket = (effect: number, speed: number, brightness: number, color: number) =>
  packet(Head.LIGHT, 1, 0, 0, effect, speed, brightness, color);

const COLORS_PER_PACKET = 13;
export function colorPackets(colors: readonly [slot: number, Rgb][], brightness: number) {
  const out: Uint8Array[] = [];
  for (let i = 0; i < colors.length; i += COLORS_PER_PACKET) {
    const part = colors.slice(i, i + COLORS_PER_PACKET);
    const p = packet(Head.LIGHT, 1, 0, 0, CUSTOM_MODE, 6, brightness, 0xff);
    p.set(
      part.flatMap(([slot, c]) => [0x80 | slot, c.r, c.g, c.b]),
      8,
    );
    if (8 + part.length * 4 < REPORT_BYTES) p[8 + part.length * 4] = 0xff;
    out.push(p);
  }
  return out;
}

/** Light strip of the X60: static light in one of the palette's colours. */
export const stripPacket = (color: number) => packet(Head.STRIP, 32, 3, LEVEL_MAX, 5, color);

// ── Switches ──────────────────────────────────────────────────────────────────────────────────────

export interface Distances {
  point: number[];
  press: number[];
  release: number[];
}
export type DistanceKind = keyof Distances;
const WRITE: Record<DistanceKind, number> = { point: 1, press: 4, release: 5 };
/** What to ask for, and how the answers start. */
export const READ: Record<DistanceKind, [ask: number, answer: number]> = {
  point: [1, 8],
  press: [3, 10],
  release: [4, 11],
};
export const POINT_MIN = 0.2;
export const POINT_MAX: Record<Precision, number> = { tenths: 3.3, hundredths: 2, fine: 3.3 };
export const RAPID_MAX: Record<Precision, number> = { tenths: 3.1, hundredths: 2, fine: 2 };
const FINE_UNITS = 200;
const WORDS = 30;
const BYTES = 59;

export function distancePackets(
  kind: DistanceKind,
  mm: readonly number[],
  precision: Precision,
): Uint8Array[] {
  const fine = precision === 'fine';
  const each = fine ? WORDS : BYTES;
  const units = fine ? FINE_UNITS : precision === 'hundredths' ? 100 : 10;
  const out: Uint8Array[] = [];
  for (let part = 0; part * each < KEYS; part++) {
    const values = mm.slice(part * each, (part + 1) * each).map((v) => Math.round(v * units));
    out.push(
      fine
        ? packet(
            Head.DISTANCE_WORD,
            WRITE[kind],
            part,
            ...values.flatMap((v) => [v & 0xff, v >> 8]),
          )
        : packet(Head.DISTANCE_BYTE, WRITE[kind], 0, part, ...values),
    );
  }
  return out;
}

export function decodeDistances(answers: readonly Uint8Array[]): number[] {
  const out: number[] = [];
  for (const a of answers)
    for (let i = 3; i + 1 < REPORT_BYTES && out.length < KEYS; i += 2)
      out.push(((a[i] ?? 0) | ((a[i + 1] ?? 0) << 8)) / FINE_UNITS);
  return out;
}
export const ANSWERS = Math.ceil(KEYS / WORDS);

export const MAX_PAIRS = 5;
export const pairsPacket = (pairs: readonly (readonly [number, number])[]) =>
  packet(Head.PAIRS, 1, 0, pairs.length, ...pairs.flatMap(([a, b]) => [a, b, 0, 0]));
export function decodePairs(answer: Uint8Array): [number, number][] {
  return Array.from({ length: Math.min(answer[2]!, MAX_PAIRS) }, (_, i) => [
    answer[5 + i * 4]!,
    answer[6 + i * 4]!,
  ]);
}

/** What the keyboard says about itself. */
export interface Identity {
  /** `11.4.1`: the model. */
  model: string;
  firmware: number;
  /** Steps of 0.01 mm in the maker's app instead of 0.1 mm. */
  smallSteps: boolean;
  turbo: boolean;
  rapid: boolean;
  /** Release of one key presses another; only kept as it is. */
  dual: boolean;
  lastWins: boolean;
  autoRapid: boolean;
}
export function decodeIdentity(r: Uint8Array): Identity {
  return {
    model: `${r[4]}.${r[5]}.${r[6]}`,
    // The app joins the two numbers as text.
    firmware: Number(`${r[8]}${r[7]}`),
    smallSteps: !!r[25],
    turbo: r[15] === 1,
    rapid: r[16] === 1,
    dual: r[18] === 1,
    lastWins: r[19] === 1,
    autoRapid: r[30] === 1,
  };
}
export const switchesPacket = (
  s: Pick<Identity, 'turbo' | 'rapid' | 'dual' | 'lastWins' | 'autoRapid'>,
) =>
  packet(
    Head.SWITCHES,
    0,
    30,
    1,
    0,
    0,
    1,
    +s.turbo,
    +s.rapid,
    0,
    (s.lastWins ? 1 : 0) | (s.dual ? 2 : 0),
    +s.autoRapid,
  );
