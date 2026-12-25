import { ProtocolError, usageName } from '@openkey/core';
import type { KeyAction } from '@openkey/core';
import { DANGEROUS, UnencodableKeyError, decodeKeycode, encodeKeycode } from '../via/keycodes.js';

/**
 * A key is one 16-bit QMK key code, high byte first (NuPhy's web app). NuPhy added functions of its
 * own at 7Exx and entries that point at a record shared by the four layers of a mode:
 *
 *   7F 00–1F  key pair      records of 4 bytes: key, partner's record, priority
 *   7F 40–5F  tap or hold   records of 8 bytes: key on a tap, on two taps, while held, time in ms
 *   7F 80–9F  key that stays down until the next press; records of 2 bytes: the key
 *   77 00–1F  macro
 */
const QMK = 2;
const BELOW = 0x0001;
const MOMENTARY = 0x5220;
export const layerKey = (code: number): number | null =>
  // Some firmware counts the layers of Windows mode from 5.
  (code & 0xffe0) === MOMENTARY ? code & 3 : null;

/** The updater, the factory reset and a radio test: shown when a key has them, never written. */
const NEVER: Record<number, string> = {
  0x7e00: 'Firmware update mode',
  0x7e13: 'Reset the keyboard',
  0x7e22: 'Bluetooth test',
  0x7e23: 'Bluetooth test',
  0x7e24: 'Sleep test',
  0x7e25: 'Sleep test',
};
const FUNCTIONS: Record<number, string> = {
  [BELOW]: 'As on the layer below',
  0xdb: 'Scroll left',
  0xdc: 'Scroll right',
  0x7822: 'Next lighting effect',
  0x7821: 'Previous lighting effect',
  0x7e18: 'Lights on or off',
  0x7827: 'Brightness up',
  0x7828: 'Brightness down',
  0x7e1c: 'Brightness in turn',
  0x7829: 'Lighting speed up',
  0x782a: 'Lighting speed down',
  0x7e1d: 'Lighting speed in turn',
  0x7e21: 'Lighting direction',
  0x7824: 'Next lighting colour',
  0x7823: 'Previous lighting colour',
  0x7e1b: 'Lighting colour in turn',
  0x7e0d: 'Side light brighter',
  0x7e0e: 'Side light darker',
  0x7e0f: 'Next side light effect',
  0x7e10: 'Next side light colour',
  0x7e11: 'Side light faster',
  0x7e12: 'Side light slower',
  0x7e3c: 'Side light on or off',
  0x7e3b: 'Caps Lock light on or off',
  0x7e01: 'USB cable',
  0x7e02: '2.4 GHz receiver',
  0x7e03: 'Bluetooth 1',
  0x7e04: 'Bluetooth 2',
  0x7e05: 'Bluetooth 3',
  0x7e14: 'Sleep on or off',
  0x7e15: 'Show the battery',
  0x7c59: 'Keyboard lock',
  0x7e1e: 'Win key lock',
  0x7e3d: 'Swap F keys and media keys',
  0x7e47: 'Touch bar on or off',
  0x7e06: 'Mission Control (Mac)',
  0x7e09: 'Launchpad (Mac)',
  0x7e08: 'Siri (Mac)',
  0x7e07: 'Search (Mac)',
  0x7e16: 'Do not disturb (Mac)',
  0x7e0a: 'Screenshot',
  0x7e0b: 'Screenshot of an area',
  0x7e40: 'Lock the screen (Windows)',
  0x7e41: 'Lock the screen (Mac)',
  0x7e42: 'Search in Finder (Mac)',
  0x7e43: 'Force quit (Mac)',
  0x7e44: 'Emoji (Mac)',
  0x7e45: 'Show the desktop (Windows)',
  0x7e53: 'Show the desktop (Mac)',
  0x7e46: 'Task Manager (Windows)',
  0x7e48: 'Desktop to the left (Windows)',
  0x7e49: 'Desktop to the right (Windows)',
  0x7e4a: 'Desktop to the left (Mac)',
  0x7e4b: 'Desktop to the right (Mac)',
  0x7e50: 'Control centre (Windows)',
  0x7e51: 'Window to the left half',
  0x7e52: 'Window to the right half',
  0x7e54: 'Switch input language (Mac)',
  0x7e55: 'Dictation (Windows)',
  0x7e28: 'Photoshop: rulers',
  0x7e29: 'Photoshop: duplicate layer',
  0x7e2a: 'Photoshop: merge layers',
  0x7e2b: 'Photoshop: fill',
  0x7e2c: 'Photoshop: levels',
  0x7e2d: 'Photoshop: zoom in',
  0x7e2e: 'Photoshop: zoom out',
  0x7e2f: 'Illustrator: save for web',
  0x7e30: 'Illustrator: undo',
  0x7e31: 'Illustrator: guides',
  0x7e32: 'Illustrator: zoom in',
  0x7e33: 'Illustrator: zoom out',
  0x7e34: 'Figma: show or hide UI',
  0x7e35: 'Figma: pixel grid',
  0x7e36: 'Figma: align left',
  0x7e37: 'Figma: flatten',
  0x7e38: 'Figma: strikethrough',
  0x7e39: 'Figma: zoom in',
  0x7e3a: 'Figma: zoom out',
};
export const functionsOf = (base: boolean): { code: number; label: string }[] =>
  Object.entries(FUNCTIONS)
    .map(([code, label]) => ({ code: Number(code), label }))
    .filter(({ code }) => !base || code !== BELOW);
const isNever = (code: number) => code in NEVER || DANGEROUS[QMK].has(code);

/** Usage of a code that is one plain key. */
export const keyUsage = (code: number): number | null =>
  (code >= 4 && code <= 0xa4) || (code >= 0xe0 && code <= 0xe7) ? code : null;

export function decodePlain(code: number): KeyAction {
  const layer = layerKey(code);
  if (layer !== null)
    return layer ? { kind: 'layer', layer, mode: 'momentary' } : rawKey(code, 'Main layer');
  if (NEVER[code]) return rawKey(code, NEVER[code]);
  if (FUNCTIONS[code]) return { kind: 'special', code, label: FUNCTIONS[code] };
  const a = decodeKeycode(code, QMK);
  return a.kind === 'special' ? rawKey(code, a.label) : a;
}
const rawKey = (code: number, label?: string): KeyAction => ({
  kind: 'raw',
  bytes: [code >> 8, code & 0xff],
  ...(label ? { label } : {}),
});

export function encodePlain(a: KeyAction, macros: number, layers: number): number {
  const no = (why: string): never => {
    throw new UnencodableKeyError(why);
  };
  switch (a.kind) {
    case 'keyboard':
      return a.modifiers
        ? no(
            'A key of this keyboard cannot send a shortcut. Put the shortcut into a macro instead.',
          )
        : a.usage;
    case 'layer':
      return a.mode === 'momentary' && a.layer >= 1 && a.layer < layers
        ? MOMENTARY | a.layer
        : no(`A key of this keyboard opens layer 1 to ${layers - 1} while it is held.`);
    case 'macro':
      if (a.mode !== 'once') no('This keyboard plays a macro once per press.');
      if (a.index < 0 || a.index >= macros) no(`This keyboard holds ${macros} macros.`);
      return encodeKeycode(a, QMK);
    case 'special':
      return FUNCTIONS[a.code] ? a.code : no('This keyboard function is not known.');
    case 'raw': {
      const code = ((a.bytes[0] ?? 0) << 8) | (a.bytes[1] ?? 0);
      if (a.bytes.length !== 2 || recordOf(code))
        no(
          'This key points at a setting stored elsewhere in the keyboard, so it cannot be copied.',
        );
      return isNever(code) ? no('OpenKey never puts this function on a key.') : code;
    }
    default:
      return encodeKeycode(a, QMK);
  }
}

// ── Records ───────────────────────────────────────────────────────────────────────────────────────

export const RECORDS = 32;
export const RECORD_KINDS = {
  pair: { first: 0x00, size: 4, bytes: 128 },
  tapHold: { first: 0x40, size: 8, bytes: 256 },
  toggle: { first: 0x80, size: 2, bytes: 128 },
} as const;
export type RecordKind = keyof typeof RECORD_KINDS;
export const RECORD_NAMES = Object.keys(RECORD_KINDS) as RecordKind[];
export type RecordBytes = Record<RecordKind, Uint8Array>;
/** Times NuPhy's app accepts for tap or hold. */
export const HOLD_MS = { min: 10, max: 1000 } as const;

export function recordOf(code: number): { kind: RecordKind; id: number } | null {
  if (code >> 8 !== 0x7f) return null;
  const kind = RECORD_NAMES.find((k) => (code & 0xc0) === RECORD_KINDS[k].first);
  const id = code & 0x3f;
  return kind && id < RECORDS ? { kind, id } : null;
}
export const recordBytes = (all: RecordBytes, kind: RecordKind, id: number): Uint8Array =>
  all[kind].subarray(id * RECORD_KINDS[kind].size, (id + 1) * RECORD_KINDS[kind].size);
export const word = (b: Uint8Array, at: number): number => (b[at]! << 8) | b[at + 1]!;
const bytesOf = (code: number): [number, number] => [code >> 8, code & 0xff];

export type RecordAction = Extract<KeyAction, { kind: 'tap-hold' | 'key-toggle' }>;
export const isRecordAction = (a: KeyAction): a is RecordAction =>
  a.kind === 'tap-hold' || a.kind === 'key-toggle';

export function decodeKey(code: number, all: RecordBytes): KeyAction {
  const at = recordOf(code);
  if (!at) return decodePlain(code);
  const r = recordBytes(all, at.kind, at.id);
  const name = (c: number) => (keyUsage(c) === null ? '…' : usageName(0x07, c));
  if (at.kind === 'toggle') {
    const usage = keyUsage(word(r, 0));
    return usage === null ? rawKey(code, 'On/off key') : { kind: 'key-toggle', usage };
  }
  if (at.kind === 'pair') {
    const partner = recordBytes(all, 'pair', r[2]! % RECORDS);
    return rawKey(code, `Key pair ${name(word(r, 0))} + ${name(word(partner, 0))}`);
  }
  const [tap, twice, hold, ms] = [0, 2, 4, 6].map((i) => word(r, i)) as [
    number,
    number,
    number,
    number,
  ];
  if (keyUsage(tap) !== null && keyUsage(hold) !== null && (twice === tap || twice === 0))
    return { kind: 'tap-hold', tap, hold, ms };
  return rawKey(code, `Tap ${name(tap)}, twice ${name(twice)}, hold ${name(hold)}`);
}

/** Gives out records nobody uses. A record is only filled before a key points at it. */
export class RecordStore {
  readonly next: RecordBytes;
  private readonly users = new Map<string, number>();

  constructor(before: RecordBytes, codes: readonly number[]) {
    this.next = {
      pair: before.pair.slice(),
      tapHold: before.tapHold.slice(),
      toggle: before.toggle.slice(),
    };
    for (const code of codes) this.count(code, 1);
  }
  private count(code: number, by: number): void {
    const r = recordOf(code);
    if (r) this.users.set(r.kind + r.id, (this.users.get(r.kind + r.id) ?? 0) + by);
  }
  /** The key with this code no longer uses its record. */
  release(code: number): void {
    this.count(code, -1);
  }
  /** Takes a free record and returns the key code that points at it. */
  take(kind: RecordKind): { id: number; code: number } {
    const id = Array.from({ length: RECORDS }, (_, i) => i).find((i) => !this.users.get(kind + i));
    if (id === undefined)
      throw new ProtocolError(
        `All ${RECORDS} ${{ pair: 'places for key pairs', tapHold: 'tap-and-hold keys', toggle: 'on/off keys' }[kind]} of this keyboard are in use.`,
      );
    const code = 0x7f00 | RECORD_KINDS[kind].first | id;
    this.count(code, 1);
    return { id, code };
  }
  fill(kind: RecordKind, id: number, bytes: readonly number[]): void {
    recordBytes(this.next, kind, id).set(bytes);
  }
  encode(a: RecordAction): number {
    if (a.kind === 'key-toggle') {
      const { id, code } = this.take('toggle');
      this.fill('toggle', id, bytesOf(a.usage));
      return code;
    }
    const ms = Math.round(a.ms);
    if (ms < HOLD_MS.min || ms > HOLD_MS.max)
      throw new ProtocolError(`The hold time is ${HOLD_MS.min} to ${HOLD_MS.max} ms.`);
    const { id, code } = this.take('tapHold');
    // Two quick taps give the same key again.
    this.fill('tapHold', id, [a.tap, a.tap, a.hold, ms].flatMap(bytesOf));
    return code;
  }
  /** Two records that name each other. */
  pair(a: number, b: number, [first, second]: readonly [number, number]): [number, number] {
    const [x, y] = [this.take('pair'), this.take('pair')];
    this.fill('pair', x.id, [...bytesOf(a), y.id, first]);
    this.fill('pair', y.id, [...bytesOf(b), x.id, second]);
    return [x.code, y.code];
  }
}
