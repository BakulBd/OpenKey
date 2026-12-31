import { MODIFIER_BITS, ProtocolError, deepEqual, usageName } from '@openkey/core';
import type { DynamicKey, DynamicStage, KeyAction, MouseAction } from '@openkey/core';
import { bytes16, u16 } from './session.js';

/** What a key does: a code of its own, or a record (its type and data) that stands before it. */
export type Entry = { code: number } | { bytes: number[] };
export const isRecord = (e: Entry): e is { bytes: number[] } => 'bytes' in e;

export const KeyCode = { NONE: 0, BELOW: 1, COMBINATION: 0x1000, MACRO: 0xf500 } as const;
const MACROS_MAX = 16;

export const RecordType = {
  NONE: 0,
  DYNAMIC: 1,
  DEPTHS: 2,
  TAP_HOLD: 3,
  TOGGLE: 4,
  PRESS_RELEASE: 5,
  PAIR: 6,
  DEEPER_WINS: 7,
} as const;
/** Bytes of a record with its type. A type that is not here is shown and never written. */
const RECORD_BYTES: Record<number, number> = { 1: 17, 2: 13, 3: 7, 4: 5, 5: 7, 6: 10, 7: 9 };
const RECORD_NAMES: Record<number, string> = {
  2: 'Several keys by depth',
  5: 'One key pressed, another released',
  6: 'Key pair',
  7: 'Key pair: the deeper key wins',
  8: 'Several key pairs',
  9: 'Turbo key',
  10: 'Pair of three keys',
  15: 'Pair of up to four keys',
};

export function parseRecord(b: ArrayLike<number>): { bytes: number[] } | null {
  const type = b[0]!;
  if (type === RecordType.NONE) return null;
  return { bytes: Array.from(b).slice(0, RECORD_BYTES[type] ?? b.length) };
}

/** Factory reset, calibration and forgetting the wireless pairing: shown, never written. */
const NEVER: Record<number, string> = {
  0xf200: 'Factory reset',
  0xf203: 'Calibration',
  0xf406: 'Forget the wireless pairing',
};
const FUNCTIONS: Record<number, string> = {
  [KeyCode.BELOW]: 'Same as the layer below',
  0xf100: 'Normal layer',
  0xf101: 'Fn 1',
  0xf102: 'Fn 2',
  0xf103: 'Fn 3',
  0xf201: 'Windows mode (hold)',
  0xf202: 'Mac mode (hold)',
  0xf205: 'Profile 1',
  0xf206: 'Profile 2',
  0xf207: 'Profile 3',
  0xf208: 'Profile 4',
  0xf209: 'Lock the Win key',
  0xf300: 'Next lighting effect',
  0xf301: 'Next lighting colour',
  0xf302: 'Brightness up',
  0xf303: 'Brightness down',
  0xf304: 'Lighting speed up',
  0xf305: 'Lighting speed down',
  0xf306: 'Previous lighting effect',
  0xf307: 'Lighting on or off',
  0xf308: 'Lighting direction',
  0xf401: 'Use the cable',
  0xf402: '2.4 GHz (hold to pair)',
  0xf403: 'Bluetooth 1 (hold to pair)',
  0xf404: 'Bluetooth 2 (hold to pair)',
  0xf405: 'Bluetooth 3 (hold to pair)',
  0xf407: 'Show the battery level',
};
/** Wireless functions are named when a key has them; a keyboard with a cable only cannot use them. */
export const SPECIAL_ACTIONS = Object.entries(FUNCTIONS)
  .map(([code, label]) => ({ code: Number(code), label }))
  .filter(({ code }) => code >> 8 !== 0xf4);

const MOUSE: readonly [MouseAction, number][] = [
  ['left', 0x4100],
  ['right', 0x4200],
  ['middle', 0x4300],
  ['forward', 0x4400],
  ['back', 0x4500],
  ['wheel-up', 0x4a01],
  ['wheel-down', 0x4b01],
];
export const mouseCode = (action: MouseAction): number | undefined =>
  MOUSE.find(([a]) => a === action)?.[1];
export const mouseOf = (code: number): MouseAction | undefined =>
  MOUSE.find(([, c]) => c === code)?.[0];
const MEDIA = [
  0x6f, 0x70, 0xb5, 0xb6, 0xb7, 0xcd, 0xe2, 0xe9, 0xea, 0x183, 0x18a, 0x192, 0x194, 0x223,
];

const no = (why: string): never => {
  throw new ProtocolError(why);
};
const isModifier = (usage: number): boolean => usage >= 0xe0 && usage <= 0xe7;
/** The keys the maker's app has a number for. */
export const isKey = (code: number): boolean =>
  (code >= 0x04 && code <= 0x73) || [0x87, 0x8a, 0x8b].includes(code) || isModifier(code);
export const usageCode = (usage: number): number =>
  isKey(usage) ? usage : no(`This keyboard has no ${usageName(0x07, usage)} key.`);

export const macroOf = (code: number): number | null =>
  code >= KeyCode.MACRO && code < KeyCode.MACRO + MACROS_MAX ? code - KeyCode.MACRO : null;

/** Left Ctrl, Shift, Alt and Win in bits 8 to 11 and a key in the low byte. */
function combinationOf(code: number): { usage: number; modifiers: number } | null {
  const [modifiers, usage] = [(code >> 8) & 0x0f, code & 0xff];
  if (code >> 12 !== 1 || !modifiers || !isKey(usage)) return null;
  return isModifier(usage)
    ? { usage: 0, modifiers: modifiers | (1 << (usage - 0xe0)) }
    : { usage, modifiers };
}

/** Codes may be written if OpenKey can say what they do. */
export const mayWriteCode = (code: number): boolean =>
  code === KeyCode.NONE ||
  isKey(code) ||
  combinationOf(code) !== null ||
  MEDIA.includes(code - 0x2000) ||
  mouseOf(code) !== undefined ||
  FUNCTIONS[code] !== undefined ||
  macroOf(code) !== null;

// ── Dynamic keystroke ───────────────────────────────────────────────────────────────────────────

/** The bits of a tap at each of the four points, and of being down from one point to the next. */
const TAP = [0x01, 0x04, 0x20, 0x80] as const;
const HOLD = [0x02, 0x18, 0x40] as const;

/** A key held over more than one stretch also carries the taps of those points. */
export function stageBits(stages: DynamicKey['stages']): number {
  if (stages[3] === 'hold') no('Dynamic keystroke: no key can stay down after the last depth.');
  return stages.reduce((bits, s, i) => {
    if (s === 'none') return bits;
    if (s === 'tap') return bits | TAP[i]!;
    const long = stages[i - 1] === 'hold' || stages[i + 1] === 'hold';
    return bits | HOLD[i as 0 | 1 | 2] | (long ? TAP[i]! : 0);
  }, 0);
}
export function bitStages(bits: number): DynamicKey['stages'] | null {
  const stages = TAP.map((tap, i): DynamicStage => {
    const hold = i < 3 ? HOLD[i as 0 | 1 | 2] : 0;
    return hold && (bits & hold) === hold ? 'hold' : bits & tap ? 'tap' : 'none';
  }) as DynamicKey['stages'];
  return stageBits(stages) === bits ? stages : null;
}

type Dynamic = Extract<KeyAction, { kind: 'dynamic' }>;

function dynamicBytes(a: Dynamic, maxMm: number): number[] {
  const refuse = (why: string) => no(`Dynamic keystroke: ${why}`);
  if (!a.keys.length || a.keys.length > 4) refuse('it needs one to four keys.');
  const [first, second, up2, up1] = a.depths.map((mm) =>
    Math.round(mm * 1000),
  ) as Dynamic['depths'];
  if (up2 !== second || up1 !== first)
    refuse('this keyboard uses the same two depths on the way down and up.');
  if (!(first > 0 && first < second)) refuse('the second depth must be below the first.');
  if (second > Math.round(maxMm * 1000)) refuse(`the deepest point is ${maxMm} mm.`);
  const four = [0, 1, 2, 3].map((i) => a.keys[i]);
  return [
    RecordType.DYNAMIC,
    ...four.flatMap((k) => bytes16(k ? usageCode(k.usage) : 0)),
    ...four.map((k) => (k ? stageBits(k.stages) : 0)),
    ...bytes16(first),
    ...bytes16(second),
  ];
}

function dynamicOf(b: number[]): Dynamic | null {
  const [first, second] = [u16(b, 13) / 1000, u16(b, 15) / 1000];
  const keys: DynamicKey[] = [];
  for (let i = 0; i < 4; i++) {
    const [usage, bits] = [u16(b, 1 + i * 2), b[9 + i]!];
    if (!bits && !usage) continue;
    const stages = bitStages(bits);
    if (!isKey(usage) || !stages) return null;
    keys.push({ usage, stages });
  }
  return keys.length ? { kind: 'dynamic', depths: [first, second, second, first], keys } : null;
}

// ── Key pairs ───────────────────────────────────────────────────────────────────────────────────

/** By the number in the first key's record; the second key's record says the same from its side. */
const PAIR_MODES = ['last-input', 'key-a', 'key-b', 'neutral'] as const;
export type PairMode = (typeof PAIR_MODES)[number];
const MIRROR = [0, 2, 1, 3] as const;
const PAIR_TEXT = ['last key wins', 'first key wins', 'second key wins', 'neither counts'];
type Place = readonly [row: number, col: number];

/** The other key of a pair, from the record of one of them. */
export const partnerOf = (e: Entry): Place | null =>
  isRecord(e) && (e.bytes[0] === RecordType.PAIR || e.bytes[0] === RecordType.DEEPER_WINS)
    ? [e.bytes[1]!, e.bytes[2]!]
    : null;
export const pairMode = (bytes: number[]): PairMode | undefined =>
  bytes[0] === RecordType.PAIR ? PAIR_MODES[bytes[9]!] : undefined;
export const pairDelay = (bytes: number[]): number => u16(bytes, 7);

/** The records of both keys. */
export function pairRecords(
  a: Place,
  b: Place,
  codes: readonly [a: number, b: number],
  mode: PairMode,
  delay: number,
): [a: Entry, b: Entry] {
  const n = PAIR_MODES.indexOf(mode) as 0 | 1 | 2 | 3;
  const side = (other: Place, own: number, their: number, value: number): Entry => ({
    bytes: [RecordType.PAIR, ...other, ...[own, their, delay].flatMap(bytes16), value],
  });
  return [side(b, codes[0], codes[1], n), side(a, codes[1], codes[0], MIRROR[n])];
}

// ── Macros ──────────────────────────────────────────────────────────────────────────────────────

/** How often a macro plays. It belongs to the macro, so all its keys share it. */
export interface MacroPlay {
  mode: number;
  runs: number;
}
const RUNS_FOREVER = 0xffff;
const RUNS_MAX = 9999;
const Play = { TIMES: 0, UNTIL_PRESSED: 2, WHILE_HELD: 4 } as const;
const PLAY_TEXT: Record<number, string> = {
  1: 'starts over when pressed again',
  2: 'until pressed again',
  3: 'until pressed again, then to its end',
  5: 'while held, then to its end',
};

export function playOf(a: Extract<KeyAction, { kind: 'macro' }>): MacroPlay {
  if (a.mode === 'toggle') return { mode: Play.UNTIL_PRESSED, runs: RUNS_FOREVER };
  if (a.mode === 'while-held') return { mode: Play.WHILE_HELD, runs: RUNS_FOREVER };
  const runs = a.mode === 'once' ? 1 : a.repeat;
  if (!(Number.isInteger(runs) && runs >= 1 && runs <= RUNS_MAX))
    no(`A macro plays 1 to ${RUNS_MAX} times.`);
  return { mode: Play.TIMES, runs };
}

function macroAction(code: number, index: number, play: MacroPlay | undefined): KeyAction {
  const as = (mode: 'once' | 'repeat' | 'toggle' | 'while-held', repeat = 1): KeyAction => ({
    kind: 'macro',
    index,
    mode,
    repeat,
  });
  if (!play || (play.mode === Play.TIMES && play.runs <= 1)) return as('once');
  if (play.mode === Play.TIMES && play.runs <= RUNS_MAX) return as('repeat', play.runs);
  if (play.mode === Play.UNTIL_PRESSED && play.runs === RUNS_FOREVER) return as('toggle');
  if (play.mode === Play.WHILE_HELD) return as('while-held');
  const how = PLAY_TEXT[play.mode] ?? `mode ${play.mode}`;
  return {
    kind: 'raw',
    bytes: bytes16(code),
    label: `Macro ${index + 1} (${how}, ×${play.runs})`,
  };
}

// ── One key ─────────────────────────────────────────────────────────────────────────────────────

const HOLD_MS_MAX = 1000;
/** How long a key may be down to count as a tap that switches an on/off key, as in the app. */
const TOGGLE_MS = 200;

const nameOf = (code: number): string =>
  isKey(code) ? usageName(0x07, code) : (FUNCTIONS[code] ?? code.toString(16).padStart(4, '0'));

function recordAction(b: number[]): KeyAction | null {
  if (b[0] === RecordType.DYNAMIC) return dynamicOf(b);
  if (b[0] === RecordType.TAP_HOLD) {
    const [tap, hold, ms] = [u16(b, 1), u16(b, 3), u16(b, 5)];
    return isKey(tap) && isKey(hold) ? { kind: 'tap-hold', tap, hold, ms } : null;
  }
  if (b[0] === RecordType.TOGGLE && isKey(u16(b, 1)) && u16(b, 3) === TOGGLE_MS)
    return { kind: 'key-toggle', usage: u16(b, 1) };
  return null;
}

function recordLabel(e: { bytes: number[] }): string {
  const { bytes } = e;
  const name = RECORD_NAMES[bytes[0]!] ?? 'Setting of the maker’s app';
  if (!partnerOf(e)) return name;
  const how = bytes[0] === RecordType.PAIR && PAIR_TEXT[bytes[9]!];
  return `${name} ${nameOf(u16(bytes, 3))} + ${nameOf(u16(bytes, 5))}${how ? ` (${how})` : ''}`;
}

/** `macros` says how each macro plays; without it a macro key reads as playing once. */
export function decodeEntry(e: Entry, macros: readonly MacroPlay[] = []): KeyAction {
  if (isRecord(e))
    return recordAction(e.bytes) ?? { kind: 'raw', bytes: e.bytes, label: recordLabel(e) };
  const { code } = e;
  if (code === KeyCode.NONE) return { kind: 'disabled' };
  if (isKey(code)) return { kind: 'keyboard', usage: code, modifiers: 0 };
  const combination = combinationOf(code);
  if (combination) return { kind: 'keyboard', ...combination };
  if (MEDIA.includes(code - 0x2000)) return { kind: 'consumer', usage: code - 0x2000 };
  const mouse = mouseOf(code);
  if (mouse) return { kind: 'mouse', action: mouse };
  const macro = macroOf(code);
  if (macro !== null) return macroAction(code, macro, macros[macro]);
  const label = FUNCTIONS[code];
  if (label) return { kind: 'special', code, label };
  const never = NEVER[code];
  return { kind: 'raw', bytes: bytes16(code), ...(never ? { label: never } : {}) };
}

export const sameEntry = (a: Entry, b: Entry): boolean => deepEqual(a, b);

function keyboardCode({ usage, modifiers }: { usage: number; modifiers: number }): number {
  const held = Object.values(MODIFIER_BITS).flatMap((bit, i) =>
    modifiers & bit ? [0xe0 + i] : [],
  );
  const last = usage || held.pop();
  if (!last) return KeyCode.NONE;
  if (!held.length) return usageCode(last);
  if (held.some((u) => u > 0xe3))
    no('Key combinations of this keyboard use the left Ctrl, Shift, Alt and Win keys.');
  return (
    KeyCode.COMBINATION |
    (held.reduce((bits, u) => bits | (1 << (u - 0xe0)), 0) << 8) |
    usageCode(last)
  );
}

/** Everything but `default`, which needs the factory function of the key. */
export function encodeAction(
  a: KeyAction,
  layer: number,
  limits: { macros: number; dynamicMm: number },
): Entry {
  const onMain = (what: string) => {
    if (layer) no(`This keyboard keeps ${what} on the normal layer only.`);
  };
  switch (a.kind) {
    case 'disabled':
      return { code: KeyCode.NONE };
    case 'keyboard':
      return { code: keyboardCode(a) };
    case 'consumer':
      return MEDIA.includes(a.usage)
        ? { code: 0x2000 + a.usage }
        : no('This keyboard does not have that media key.');
    case 'mouse':
      return {
        code: mouseCode(a.action) ?? no(`This keyboard has no mouse action "${a.action}".`),
      };
    case 'macro':
      return a.index >= 0 && a.index < limits.macros
        ? { code: KeyCode.MACRO + a.index }
        : no(`This keyboard holds ${limits.macros} macros.`);
    case 'special':
      return FUNCTIONS[a.code] ? { code: a.code } : no('This keyboard function is not known.');
    case 'tap-hold':
      onMain('tap or hold keys');
      if (!(a.ms >= 0 && a.ms <= HOLD_MS_MAX)) no(`The hold time is 0 to ${HOLD_MS_MAX} ms.`);
      return {
        bytes: [
          RecordType.TAP_HOLD,
          ...[usageCode(a.tap), usageCode(a.hold), Math.round(a.ms)].flatMap(bytes16),
        ],
      };
    case 'key-toggle':
      onMain('on/off keys');
      return { bytes: [RecordType.TOGGLE, ...[usageCode(a.usage), TOGGLE_MS].flatMap(bytes16)] };
    case 'dynamic':
      onMain('dynamic keystrokes');
      return { bytes: dynamicBytes(a, limits.dynamicMm) };
    case 'raw': {
      if (a.bytes.length === 2) {
        const code = u16(a.bytes, 0);
        return mayWriteCode(code)
          ? { code }
          : no('OpenKey does not put this function on a key, because it does not know it well.');
      }
      onMain('this key setting');
      if (!a.bytes.length || RECORD_BYTES[a.bytes[0]!] !== a.bytes.length)
        return no('This key setting is not one OpenKey can write.');
      return { bytes: [...a.bytes] };
    }
    default:
      return no(`${a.kind} cannot be stored in a key of this keyboard.`);
  }
}
