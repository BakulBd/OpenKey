import { MODIFIER_BITS, ProtocolError, deepEqual, usageName } from '@openkey/core';
import type { DynamicKey, DynamicStage, KeyAction, MouseAction } from '@openkey/core';
import { bytes16, u16 } from './session.js';

/**
 * What a key does is a 16-bit number, or on the main layer a record with a type of its own:
 *
 *   10 uu   HID key uu                     21–25 00   mouse buttons, 2A 01 / 2B 01 wheel
 *   4u uu   HID consumer usage             F1 01      Fn
 *   10 00   nothing                        F3 nn      functions of the keyboard
 *   10 01   nothing on this layer          F8 nn      lighting keys
 *   F5 nn   macro nn (read as E9 nn too)
 */
export const KeyCode = { NONE: 0x1000, BELOW: 0x1001, FN: 0xf101, MACRO: 0xf500 } as const;
const MACRO_READ = 0xe900;

export const KeyType = {
  /** Back to the plain code the key had. */
  REMOVE: 0x00,
  PLAIN: 0x40,
  COMBINATION: 0xc0,
  DYNAMIC: 0xe3,
  TAP_HOLD: 0xe6,
  TOGGLE: 0xe7,
  SOCD: 0xea,
} as const;

/** Records: the name in the maker's app, the bytes after the type, and whether two keys share it. */
const RECORDS: Record<number, { name: string; size: (d: Uint8Array) => number; pair?: true }> = {
  [KeyType.COMBINATION]: { name: 'Combination key', size: (d) => 3 + 2 * d[0]! },
  0xe2: { name: 'RS key pair', size: () => 10, pair: true },
  [KeyType.DYNAMIC]: { name: 'Dynamic keystroke', size: () => 20 },
  0xe4: { name: 'MPT key', size: () => 12 },
  [KeyType.TAP_HOLD]: { name: 'Tap or hold', size: () => 6 },
  [KeyType.TOGGLE]: { name: 'On/off key', size: () => 4 },
  0xe8: { name: 'END key', size: () => 6 },
  [KeyType.SOCD]: { name: 'SOCD', size: () => 12, pair: true },
  0xeb: { name: 'Web page', size: (d) => 1 + Math.min(d[0]!, 50) },
  0xf0: { name: 'SnapFlex key', size: () => 6 },
  0xf1: { name: 'SnapTap', size: () => 12, pair: true },
  0xf2: { name: 'DKSH key', size: () => 20 },
  0xf3: { name: 'DKP key pair', size: () => 12, pair: true },
};

/** What one key holds: a plain code, or a record (`bytes` start with its type). */
export type Entry = { code: number } | { bytes: number[] };
export const isRecord = (e: Entry): e is { bytes: number[] } => 'bytes' in e;

/** The record in an answer that starts with its type; null for a plain key. */
export function parseRecord(b: Uint8Array): Entry | null {
  const known = RECORDS[b[0]!];
  const size = known?.size(b.subarray(1));
  return size && size < b.length ? { bytes: [...b.subarray(0, 1 + size)] } : null;
}

/** The two places a pair is made of: row and column of each. */
export function pairPlaces(e: Entry): [a: [number, number], b: [number, number]] | null {
  if (!isRecord(e) || !RECORDS[e.bytes[0]!]?.pair) return null;
  const [, ra, ca, rb, cb] = e.bytes as [number, number, number, number, number];
  return [
    [ra, ca],
    [rb, cb],
  ];
}

/** Restart, factory reset and calibration: shown when a key has them, never written. */
const NEVER: Record<number, string> = {
  0xf300: 'Factory reset',
  0xf301: 'Restart the keyboard',
  0xf305: 'Calibration',
};
const FUNCTIONS: Record<number, string> = {
  [KeyCode.FN]: 'Fn',
  0xf207: 'Show the battery level',
  0xf302: 'Switch Windows and Mac',
  0xf303: 'Mac mode',
  0xf304: 'Polling rate',
  0xf306: 'Next profile',
  0xf307: 'Profile 2',
  0xf308: 'Profile 3',
  0xf309: 'Profile 4',
  0xf30b: 'Open the web page',
  0xf30c: 'Swap WASD and arrow keys',
  0xf30e: 'Number row as F1–F12',
  0xf30f: 'Rapid Trigger on or off',
  0xf310: 'Fn lock',
  0xf311: 'Lock all keys',
  0xf805: 'Next lighting effect',
  0xf806: 'Next lighting colour',
  0xf807: 'Brightness up',
  0xf808: 'Brightness down',
  0xf809: 'Lighting speed up',
  0xf80a: 'Lighting speed down',
};
export const SPECIAL_ACTIONS = Object.entries(FUNCTIONS).map(([code, label]) => ({
  code: Number(code),
  label,
}));

const MOUSE: readonly [MouseAction, number][] = [
  ['left', 0x2100],
  ['right', 0x2200],
  ['middle', 0x2300],
  ['forward', 0x2400],
  ['back', 0x2500],
  ['wheel-up', 0x2a01],
  ['wheel-down', 0x2b01],
];
export const mouseCode = (action: MouseAction): number | undefined =>
  MOUSE.find(([a]) => a === action)?.[1];
export const mouseOf = (code: number): MouseAction | undefined =>
  MOUSE.find(([, c]) => c === code)?.[0];

const isModifier = (usage: number): boolean => usage >= 0xe0 && usage <= 0xe7;
/** The keys the maker's app has a number for. */
const isKey = (usage: number): boolean =>
  (usage >= 0x04 && usage <= 0x73) || [0x87, 0x8a, 0x8b].includes(usage) || isModifier(usage);

const no = (why: string): never => {
  throw new ProtocolError(why);
};

export const usageCode = (usage: number): number =>
  isKey(usage) ? 0x1000 | usage : no(`This keyboard has no ${usageName(0x07, usage)} key.`);
export function codeUsage(code: number): number | null {
  const usage = code & 0xff;
  return code >> 8 === 0x10 && isKey(usage) ? usage : null;
}

const HOLD_MS_MAX = 1000;
/** How long a key may be down to count as a tap that switches an on/off key. */
const TOGGLE_MS = 200;

// ── Dynamic keystroke: the bits of one key ──────────────────────────────────────────────────────

/** A tap at each of the four points, and down from one point to the next. */
const TAP = [8, 4, 2, 1] as const;
const HOLD = [128, 64, 32] as const;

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
  const stages = TAP.map((tap, i): DynamicStage =>
    i < 3 && bits & HOLD[i as 0 | 1 | 2] ? 'hold' : bits & tap ? 'tap' : 'none',
  ) as DynamicKey['stages'];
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
  const out = [KeyType.DYNAMIC, ...bytes16(first), ...bytes16(second)];
  for (let i = 0; i < 4; i++) {
    const k = a.keys[i];
    out.push(...(k ? [...bytes16(usageCode(k.usage)), 0, stageBits(k.stages)] : [0, 0, 0, 0]));
  }
  return out;
}

function dynamicOf(b: number[]): Dynamic | null {
  const [first, second] = [u16(b, 1) / 1000, u16(b, 3) / 1000];
  const keys: DynamicKey[] = [];
  for (let at = 5; at < 21; at += 4) {
    const [code, bits] = [u16(b, at), b[at + 3]!];
    if (!bits && (code === 0 || code === KeyCode.NONE)) continue;
    const usage = codeUsage(code);
    const stages = bitStages(bits);
    if (usage === null || !stages || b[at + 2]) return null;
    keys.push({ usage, stages });
  }
  return keys.length ? { kind: 'dynamic', depths: [first, second, second, first], keys } : null;
}

// ── Records ─────────────────────────────────────────────────────────────────────────────────────

const PAIR_MODES = ['last-input', 'key-a', 'key-b', 'neutral'] as const;
export type PairMode = (typeof PAIR_MODES)[number];
const PAIR_TEXT = ['last key wins', 'first key wins', 'second key wins', 'neither counts'];
export const PAIR_DELAY_AT = 11;

export const pairBytes = (
  a: readonly [row: number, col: number],
  b: readonly [row: number, col: number],
  codes: readonly [a: number, b: number],
  mode: PairMode,
  delay: number,
): number[] => [
  KeyType.SOCD,
  ...a,
  ...b,
  ...bytes16(codes[0]),
  ...bytes16(codes[1]),
  ...bytes16(PAIR_MODES.indexOf(mode)),
  ...bytes16(delay),
];
export const pairMode = (bytes: number[]): PairMode | undefined => PAIR_MODES[u16(bytes, 9)];

const codeName = (code: number): string => {
  const usage = codeUsage(code);
  return usage === null
    ? (FUNCTIONS[code] ?? code.toString(16).padStart(4, '0'))
    : usageName(0x07, usage);
};

function recordAction(bytes: number[]): KeyAction | null {
  switch (bytes[0]) {
    case KeyType.DYNAMIC:
      return dynamicOf(bytes);
    case KeyType.TAP_HOLD: {
      const [hold, tap, ms] = [codeUsage(u16(bytes, 1)), codeUsage(u16(bytes, 3)), u16(bytes, 5)];
      return hold && tap ? { kind: 'tap-hold', tap, hold, ms } : null;
    }
    case KeyType.TOGGLE: {
      const usage = codeUsage(u16(bytes, 1));
      return usage && u16(bytes, 3) === TOGGLE_MS ? { kind: 'key-toggle', usage } : null;
    }
    case KeyType.COMBINATION: {
      const usages = Array.from({ length: bytes[1]! + 1 }, (_, i) =>
        codeUsage(u16(bytes, 2 + i * 2)),
      );
      const usage = usages.pop()!;
      if (!usage || !usages.length || !usages.every((u) => u && isModifier(u))) return null;
      const modifiers = (usages as number[]).reduce((bits, u) => bits | (1 << (u - 0xe0)), 0);
      return isModifier(usage)
        ? { kind: 'keyboard', usage: 0, modifiers: modifiers | (1 << (usage - 0xe0)) }
        : { kind: 'keyboard', usage, modifiers };
    }
    default:
      return null;
  }
}

function recordLabel(bytes: number[]): string {
  const { name = 'Setting of the maker’s app', pair } = RECORDS[bytes[0]!] ?? {};
  if (!pair) return name;
  const keys = `${name} ${codeName(u16(bytes, 5))} + ${codeName(u16(bytes, 7))}`;
  const how = bytes[0] === KeyType.SOCD && PAIR_TEXT[u16(bytes, 9)];
  return how ? `${keys} (${how})` : keys;
}

// ── One key ─────────────────────────────────────────────────────────────────────────────────────

/** What a macro does while its key is used. It belongs to the macro, so all its keys share it. */
export interface MacroPlay {
  mode: number;
  loops: number;
}
/** The maker's app writes this where a macro runs for as long as the key is down. */
const LOOPS_HELD = 0xffff;
const LOOPS_MAX = 65000;
const Play = { TIMES: 0, UNTIL_PRESSED: 2, WHILE_HELD: 4 } as const;
const PLAY_TEXT: Record<number, string> = {
  1: 'starts over when pressed again',
  2: 'until pressed again',
  3: 'until pressed again, then to its end',
  5: 'while held, then to its end',
};

export function playOf(a: Extract<KeyAction, { kind: 'macro' }>): MacroPlay {
  if (a.mode === 'toggle') return { mode: Play.UNTIL_PRESSED, loops: LOOPS_MAX };
  if (a.mode === 'while-held') return { mode: Play.WHILE_HELD, loops: LOOPS_HELD };
  const loops = a.mode === 'once' ? 1 : a.repeat;
  if (!(loops >= 1 && loops <= LOOPS_MAX)) no(`A macro plays 1 to ${LOOPS_MAX} times.`);
  return { mode: Play.TIMES, loops };
}

export const macroOf = (code: number): number | null =>
  [KeyCode.MACRO, MACRO_READ].includes(code & 0xff00) ? code & 0xff : null;

function macroAction(code: number, index: number, play: MacroPlay | undefined): KeyAction {
  const as = (mode: 'once' | 'repeat' | 'toggle' | 'while-held', repeat = 1): KeyAction => ({
    kind: 'macro',
    index,
    mode,
    repeat,
  });
  if (!play) return as('once');
  if (play.mode === Play.TIMES && play.loops <= LOOPS_MAX)
    return play.loops > 1 ? as('repeat', play.loops) : as('once');
  if (play.mode === Play.UNTIL_PRESSED && play.loops === LOOPS_MAX) return as('toggle');
  if (play.mode === Play.WHILE_HELD) return as('while-held');
  const how = PLAY_TEXT[play.mode] ?? `mode ${play.mode}`;
  return {
    kind: 'raw',
    bytes: bytes16(code),
    label: `Macro ${index + 1} (${how}, ×${play.loops})`,
  };
}

/** `macros` says how each macro plays; without it a macro key reads as playing once. */
export function decodeEntry(e: Entry, layer: number, macros: readonly MacroPlay[]): KeyAction {
  if (isRecord(e))
    return recordAction(e.bytes) ?? { kind: 'raw', bytes: e.bytes, label: recordLabel(e.bytes) };
  const { code } = e;
  if (code === 0 || code === KeyCode.NONE || code === KeyCode.BELOW)
    return { kind: layer ? 'default' : 'disabled' };
  const usage = codeUsage(code);
  if (usage !== null) return { kind: 'keyboard', usage, modifiers: 0 };
  if (code >> 12 === 4) return { kind: 'consumer', usage: code & 0xfff };
  const mouse = mouseOf(code);
  if (mouse) return { kind: 'mouse', action: mouse };
  const macro = macroOf(code);
  if (macro !== null) return macroAction(code, macro, macros[macro]);
  const label = FUNCTIONS[code];
  if (label) return { kind: 'special', code, label };
  const never = NEVER[code];
  return { kind: 'raw', bytes: bytes16(code), ...(never ? { label: never } : {}) };
}

/** The same key to its user: there are several codes for nothing, and modifiers come in any order. */
export const sameKey = (a: Entry, b: Entry, layer: number): boolean =>
  deepEqual(decodeEntry(a, layer, []), decodeEntry(b, layer, []));

/** Everything but `default`, which needs the factory function of the key. */
export function encodeAction(
  a: KeyAction,
  layer: number,
  limits: { macros: number; dynamicMm: number },
): Entry {
  const onMain = (what: string) => {
    if (layer) no(`This keyboard keeps ${what} on the main layer only.`);
  };
  switch (a.kind) {
    case 'disabled':
      return { code: layer ? KeyCode.BELOW : KeyCode.NONE };
    case 'keyboard': {
      const held = Object.values(MODIFIER_BITS).flatMap((bit, i) =>
        a.modifiers & bit ? [0xe0 + i] : [],
      );
      const usage = a.usage || held.pop();
      if (!usage) return { code: layer ? KeyCode.BELOW : KeyCode.NONE };
      if (!held.length) return { code: usageCode(usage) };
      onMain('key combinations');
      const codes = [...held, usage].flatMap((u) => bytes16(usageCode(u)));
      return { bytes: [KeyType.COMBINATION, held.length, ...codes] };
    }
    case 'consumer':
      return a.usage > 0 && a.usage <= 0xfff
        ? { code: 0x4000 | a.usage }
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
    case 'tap-hold': {
      onMain('tap or hold keys');
      if (!(a.ms >= 0 && a.ms <= HOLD_MS_MAX)) no(`The hold time is 0 to ${HOLD_MS_MAX} ms.`);
      const codes = [usageCode(a.hold), usageCode(a.tap), Math.round(a.ms)];
      return { bytes: [KeyType.TAP_HOLD, ...codes.flatMap(bytes16)] };
    }
    case 'key-toggle':
      onMain('on/off keys');
      return {
        bytes: [KeyType.TOGGLE, ...bytes16(usageCode(a.usage)), ...bytes16(TOGGLE_MS)],
      };
    case 'dynamic':
      onMain('dynamic keystrokes');
      return { bytes: dynamicBytes(a, limits.dynamicMm) };
    case 'raw': {
      if (a.bytes.length === 2) {
        const code = u16(a.bytes, 0);
        if (NEVER[code]) no('OpenKey never puts this function on a key.');
        const macro = macroOf(code);
        return { code: macro === null ? code : KeyCode.MACRO + macro };
      }
      const e = parseRecord(Uint8Array.from([...a.bytes, 0]));
      if (!e || !isRecord(e) || e.bytes.length !== a.bytes.length)
        return no('This key setting is not one of this keyboard.');
      onMain('this key setting');
      return e;
    }
    default:
      return no(`${a.kind} cannot be stored in a key of this keyboard.`);
  }
}
