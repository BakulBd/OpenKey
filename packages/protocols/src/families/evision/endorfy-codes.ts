import { ProtocolError, modifierBitForUsage } from '@openkey/core';
import type {
  KeyAction,
  Macro,
  MacroEvent,
  MacroLimits,
  MacroPlayMode,
  MouseAction,
  PhysicalKey,
} from '@openkey/core';

/**
 * Key codes of ENDORFY keyboards, three bytes for every place in the key matrix (the maker's Windows
 * programs and web app):
 *
 *   20 mods usage   a key of the keyboard page, or a modifier alone as `20 mods 00`
 *   30 lo hi        a key of the consumer page
 *   10 buttons 00   mouse buttons; 12 00 01 / 12 00 FF scroll up / down
 *   70 macro mode   macro: 0 once, 2 until a key is pressed, 3 while held
 *   A0 function 00  a function of the keyboard; 01 is Fn itself
 */
export type Code = readonly [number, number, number];

const KEY = 0x20;
const CONSUMER = 0x30;
const MOUSE = 0x10;
const WHEEL = 0x12;
const MACRO = 0x70;
const FUNCTION = 0xa0;
export const FN: Code = [FUNCTION, 1, 0];

const BUTTONS: Partial<Record<MouseAction, number>> = {
  left: 1,
  right: 2,
  'left+right': 3,
  middle: 4,
  back: 8,
  forward: 0x10,
};
const PLAY: Partial<Record<MacroPlayMode, number>> = { once: 0, toggle: 2, 'while-held': 3 };
export const PLAY_MODES = Object.keys(PLAY) as MacroPlayMode[];
export const MACROS = 16;

const keyOf = <T extends string>(table: Partial<Record<T, number>>, value: number) =>
  (Object.keys(table) as T[]).find((k) => table[k] === value);

export const sameCode = (a: ArrayLike<number>, b: ArrayLike<number>): boolean =>
  a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export function encodeCode(a: KeyAction, wheel: boolean): Code {
  switch (a.kind) {
    case 'disabled':
      return [KEY, 0, 0];
    case 'keyboard': {
      const own = modifierBitForUsage(a.usage);
      return own === undefined
        ? [KEY, a.modifiers & 0xff, a.usage & 0xff]
        : [KEY, (a.modifiers | own) & 0xff, 0];
    }
    case 'consumer':
      return [CONSUMER, a.usage & 0xff, (a.usage >> 8) & 0xff];
    case 'mouse': {
      const buttons = BUTTONS[a.action];
      if (buttons) return [MOUSE, buttons, 0];
      if (!wheel) throw new ProtocolError('This keyboard has no key for the mouse wheel.');
      return [WHEEL, 0, a.action === 'wheel-up' ? 0x01 : 0xff];
    }
    case 'macro': {
      const mode = PLAY[a.mode];
      if (mode === undefined)
        throw new ProtocolError(
          'This keyboard plays a macro once, while the key is held, or until another key is pressed.',
        );
      if (a.index < 0 || a.index >= MACROS)
        throw new ProtocolError(`This keyboard holds ${MACROS} macros.`);
      return [MACRO, a.index, mode];
    }
    case 'raw':
      if (a.bytes.length === 3) return a.bytes as unknown as Code;
      break;
  }
  throw new ProtocolError(`This keyboard cannot store the action “${a.kind}”.`);
}

export function decodeCode(c: ArrayLike<number>): KeyAction {
  const [kind, a, b] = [c[0]!, c[1]!, c[2]!];
  if (kind === KEY) {
    if (!a && !b) return { kind: 'disabled' };
    // One modifier alone is that key; several stay a combination without a key.
    const alone = !b && [...Array(8).keys()].find((bit) => a === 1 << bit);
    return typeof alone === 'number'
      ? { kind: 'keyboard', usage: 0xe0 + alone, modifiers: 0 }
      : { kind: 'keyboard', usage: b, modifiers: a };
  }
  if (kind === CONSUMER) return { kind: 'consumer', usage: a | (b << 8) };
  if (kind === MOUSE && !b) {
    const action = keyOf(BUTTONS, a);
    if (action) return { kind: 'mouse', action };
  }
  if (kind === WHEEL && !a && (b === 0x01 || b === 0xff))
    return { kind: 'mouse', action: b === 0x01 ? 'wheel-up' : 'wheel-down' };
  if (kind === MACRO && a < MACROS) {
    const mode = keyOf(PLAY, b);
    if (mode) return { kind: 'macro', index: a, mode, repeat: 0 };
  }
  const label = sameCode(c, FN)
    ? 'Fn'
    : kind === FUNCTION
      ? `Keyboard function ${a.toString(16).toUpperCase().padStart(2, '0')}`
      : !kind && !a && !b
        ? 'Nothing'
        : undefined;
  return { kind: 'raw', bytes: [kind, a, b], ...(label ? { label } : {}) };
}

/** Picture numbers of the media keys, which have no usage on the keyboard page. */
const MEDIA: Record<string, number> = { k14: 0xe9, k15: 0xea, k16: 0xe2 };

/** The code a key has from the factory; it says where in the matrix the key is. */
export function factoryCode({ id, usage }: Pick<PhysicalKey, 'id' | 'usage'>): Code {
  if (id in MEDIA) return [CONSUMER, MEDIA[id]!, 0];
  if (usage === 0xaf) return FN;
  const bit = modifierBitForUsage(usage);
  return bit === undefined ? [KEY, 0, usage] : [KEY, bit, 0];
}

// ── Macros ────────────────────────────────────────────────────────────────────────────────────────

const EVENTS = 40;
const HEAD = 16;
/** Kinds of a recorded event. */
const Type = { MOUSE: 1, MODIFIER: 9, KEY: 10 } as const;
const DOWN = 0x80;
/** Wait after an event the macro gives none for: some programs miss keys sent faster. */
const DEFAULT_DELAY_MS = 10;
const word = (v: number) => [v & 0xff, v >> 8];

export const macroLimits = (storageBytes: number): MacroLimits => ({
  slots: MACROS,
  storageBytes,
  minDelayMs: 0,
  maxDelayMs: 0xffff,
});

function encodeEvents(events: readonly MacroEvent[]): number[] {
  const out: number[] = [];
  events.forEach((e, i) => {
    if (e.type === 'delay') return;
    let wait: number | undefined;
    for (let n = i + 1; events[n]?.type === 'delay'; n++)
      wait = (wait ?? 0) + (events[n] as { ms: number }).ms;
    const ms = Math.min(0xffff, Math.round(wait ?? DEFAULT_DELAY_MS));
    const bit = e.type === 'key' ? modifierBitForUsage(e.usage) : undefined;
    const [type, code] =
      e.type === 'mouse'
        ? [Type.MOUSE, BUTTONS[e.button]!]
        : bit === undefined
          ? [Type.KEY, e.usage & 0xff]
          : [Type.MODIFIER, bit];
    out.push(...word(ms), (e.down ? DOWN : 0) | type, code);
  });
  return out;
}

/**
 * All macros as the keyboard stores them:
 *   AA 55, bytes in all, number of macros, ten zeros; the place of each macro;
 *   for each macro its number of events, two zeros, and four bytes per event:
 *   wait in ms (little endian), kind with 80 for down, code.
 */
export function encodeMacros(macros: readonly Macro[], storageBytes: number): Uint8Array {
  const used = macros.filter((m) => m.events.some((e) => e.type !== 'delay'));
  const count = Math.max(0, ...used.map((m) => m.index + 1));
  if (count > MACROS) throw new ProtocolError(`This keyboard holds ${MACROS} macros.`);
  const table: number[] = [];
  const body: number[] = [];
  for (let i = 0; i < count; i++) {
    const events = encodeEvents(used.find((m) => m.index === i)?.events ?? []);
    if (events.length > EVENTS * 4)
      throw new ProtocolError(
        `Macro ${i + 1} has ${events.length / 4} key presses and releases; this keyboard takes ${EVENTS}.`,
      );
    table.push(...word(HEAD + count * 2 + body.length));
    body.push(...word(events.length / 4), 0, 0, ...events);
  }
  const total = HEAD + table.length + body.length;
  if (total > storageBytes)
    throw new ProtocolError(
      `The macros need ${total} bytes; this keyboard has room for ${storageBytes}. Remove some keys.`,
    );
  const head = [0xaa, 0x55, ...word(total), ...word(count), ...new Array<number>(10).fill(0)];
  return Uint8Array.from([...head, ...table, ...body]);
}
