import { ProtocolError } from '@openkey/core';
import type { Macro, MacroEvent, MacroLimits } from '@openkey/core';
import { MACROS, MACRO_BYTES } from './constants.js';
import { keyUsage } from './keys.js';

/**
 * Macro memory of one mode, 2048 bytes (NuPhy's web app): a table of 32 addresses, little endian and
 * counted from the start of the memory, then four bytes for each event:
 *
 *   u16   wait before the next event in ms, little endian
 *   u8    40 pressed | 80 last event
 *   u8    QMK key code: a key, or D1–D5 for a mouse button
 *
 * An unused macro has an address inside the table or points at an empty last event.
 */
const TABLE_BYTES = MACROS * 2;
const EVENT = 4;
const DOWN = 0x40;
const LAST = 0x80;
const BUTTONS = { left: 0xd1, right: 0xd2, middle: 0xd3 } as const;
/** Wait after an event the macro gives none for: some programs miss keys sent faster. */
const DEFAULT_DELAY_MS = 10;
/** Room for events of all macros together; the empty one takes a place too. */
const MAX_EVENTS = (MACRO_BYTES - TABLE_BYTES) / EVENT - 1;

export const MACRO_LIMITS: MacroLimits = {
  slots: MACROS,
  storageBytes: MACRO_BYTES,
  minDelayMs: 0,
  maxDelayMs: 0xffff,
  gapMs: DEFAULT_DELAY_MS,
};

function encodeEvents(m: Macro): number[] {
  const out: number[] = [];
  m.events.forEach((e, i) => {
    if (e.type === 'delay') return;
    const waits: number[] = [];
    for (let n = i + 1; m.events[n]?.type === 'delay'; n++)
      waits.push((m.events[n] as { ms: number }).ms);
    const wait = waits.length ? waits.reduce((a, b) => a + b, 0) : DEFAULT_DELAY_MS;
    const ms = Math.min(0xffff, Math.round(wait));
    out.push(ms & 0xff, ms >> 8, e.down ? DOWN : 0, e.type === 'key' ? e.usage : BUTTONS[e.button]);
  });
  if (out.length) out[out.length - 2]! |= LAST;
  return out;
}

export function encodeMacros(macros: readonly Macro[]): Uint8Array {
  const out = new Uint8Array(MACRO_BYTES);
  const table = new Map<number, number>();
  let at = TABLE_BYTES;
  for (const m of macros) {
    const bytes = encodeEvents(m);
    if (!bytes.length) continue;
    if (m.index >= MACROS) throw new ProtocolError(`This keyboard holds ${MACROS} macros.`);
    if (at + bytes.length + EVENT > MACRO_BYTES)
      throw new ProtocolError(
        `The macros do not fit: all of them together can have ${MAX_EVENTS} key presses and releases.`,
      );
    table.set(m.index, at);
    out.set(bytes, at);
    at += bytes.length;
  }
  out[at + 2] = LAST;
  for (let i = 0; i < MACROS; i++) {
    const address = table.get(i) ?? at;
    out.set([address & 0xff, address >> 8], i * 2);
  }
  return out;
}

/** `complete` is false where the memory holds something OpenKey's macros cannot say. */
export function decodeMacros(b: Uint8Array): { macros: Macro[]; complete: boolean } {
  const macros: Macro[] = [];
  let complete = true;
  for (let index = 0; index < MACROS; index++) {
    let at = b[index * 2]! | (b[index * 2 + 1]! << 8);
    if (at < TABLE_BYTES || at % EVENT) continue;
    const events: MacroEvent[] = [];
    for (; at + EVENT <= b.length; at += EVENT) {
      const [lo, hi, flags, code] = b.subarray(at, at + EVENT) as unknown as [
        number,
        number,
        number,
        number,
      ];
      if (code === 0 || code === 0xff) break;
      const down = (flags & DOWN) !== 0;
      const button = (Object.keys(BUTTONS) as (keyof typeof BUTTONS)[]).find(
        (k) => BUTTONS[k] === code,
      );
      if (button) events.push({ type: 'mouse', button, down });
      else if (keyUsage(code) !== null) events.push({ type: 'key', usage: code, down });
      else complete = false;
      if (lo | hi) events.push({ type: 'delay', ms: lo | (hi << 8) });
      if (flags & LAST) break;
    }
    if (events.some((e) => e.type !== 'delay')) macros.push({ index, events });
  }
  return { macros, complete };
}
