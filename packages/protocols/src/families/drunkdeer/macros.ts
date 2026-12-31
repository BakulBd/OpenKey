import { ProtocolError } from '@openkey/core';
import type { Macro, MacroEvent, MacroLimits } from '@openkey/core';

/**
 * Macro memory of one profile, 2048 bytes (DrunkDeer's and NuPhy's web apps): a table of 32 addresses,
 * little endian and counted from the start of the memory, then four bytes for each event:
 *
 *   u16   wait before the next event in ms
 *   u8    1 modifier, 2 key, 3 mouse button | 40 pressed | 80 last event
 *   u8    modifier bit, HID usage or mouse button bit
 *
 * NuPhy's app lets unused macros point at an empty last event behind the others; DrunkDeer's lets
 * them point at the first macro.
 */
export const MACRO_BYTES = 2048;
const TABLE_BYTES = 64;
const EVENT = 4;
const DOWN = 0x40;
const LAST = 0x80;
const Kind = { MODIFIER: 1, KEY: 2, MOUSE: 3 } as const;
const BUTTONS = ['left', 'right', 'middle'] as const;
/** Wait after an event the macro gives none for: some programs miss keys sent faster. */
const DEFAULT_DELAY_MS = 10;
/** Room for events of all macros together; the empty one takes a place too. */
const MAX_EVENTS = (MACRO_BYTES - TABLE_BYTES) / EVENT - 1;

export const macroLimits = (slots: number): MacroLimits => ({
  slots,
  storageBytes: MACRO_BYTES,
  minDelayMs: 0,
  maxDelayMs: 0xffff,
  gapMs: DEFAULT_DELAY_MS,
  keysOnly: true,
});

function encodeEvents(m: Macro): number[] {
  const out: number[] = [];
  for (let i = 0; i < m.events.length; i++) {
    const e = m.events[i]!;
    if (e.type === 'delay') continue;
    if (e.type === 'mouse')
      throw new ProtocolError(`Macro ${m.index + 1}: this keyboard only plays keys in a macro.`);
    let wait = 0;
    let given = false;
    for (let next = m.events[i + 1]; next?.type === 'delay'; next = m.events[i + 1]) {
      wait += next.ms;
      given = true;
      i++;
    }
    const ms = Math.min(0xffff, Math.round(given ? wait : DEFAULT_DELAY_MS));
    const modifier = e.usage >= 0xe0 && e.usage <= 0xe7;
    out.push(
      ms & 0xff,
      ms >> 8,
      (modifier ? Kind.MODIFIER : Kind.KEY) | (e.down ? DOWN : 0),
      modifier ? 1 << (e.usage - 0xe0) : e.usage & 0xff,
    );
  }
  if (out.length) out[out.length - 2]! |= LAST;
  return out;
}

export function encodeMacros(macros: readonly Macro[], slots: number): Uint8Array {
  const out = new Uint8Array(MACRO_BYTES);
  const table = new Map<number, number>();
  let at = TABLE_BYTES;
  for (const m of macros) {
    const bytes = encodeEvents(m);
    if (!bytes.length) continue;
    if (m.index >= slots) throw new ProtocolError(`This keyboard holds ${slots} macros.`);
    if (at + bytes.length + EVENT > MACRO_BYTES)
      throw new ProtocolError(
        `The macros do not fit: all of them together can have ${MAX_EVENTS} key presses and releases.`,
      );
    table.set(m.index, at);
    out.set(bytes, at);
    at += bytes.length;
  }
  out[at + 2] = LAST;
  for (let i = 0; i < TABLE_BYTES / 2; i++) {
    const address = table.get(i) ?? at;
    out[i * 2] = address & 0xff;
    out[i * 2 + 1] = address >> 8;
  }
  return out;
}

/** `complete` is false where the memory holds something OpenKey's macros cannot say. */
export function decodeMacros(b: Uint8Array, slots: number): { macros: Macro[]; complete: boolean } {
  const macros: Macro[] = [];
  const seen = new Set<number>();
  let complete = true;
  for (let index = 0; index < slots; index++) {
    let at = b[index * 2]! | (b[index * 2 + 1]! << 8);
    if (at < TABLE_BYTES || at % EVENT || seen.has(at)) continue;
    seen.add(at);
    const events: MacroEvent[] = [];
    for (; at + EVENT <= b.length; at += EVENT) {
      const [flags, code] = [b[at + 2]!, b[at + 3]!];
      const kind = flags & 0x3f;
      const down = (flags & DOWN) !== 0;
      if (code === 0 || flags === 0xff) break;
      const bit = Math.log2(code);
      if (kind === Kind.KEY) events.push({ type: 'key', usage: code, down });
      else if (kind === Kind.MODIFIER && Number.isInteger(bit))
        events.push({ type: 'key', usage: 0xe0 + bit, down });
      else if (kind === Kind.MOUSE && BUTTONS[bit])
        events.push({ type: 'mouse', button: BUTTONS[bit], down });
      else complete = false;
      const ms = b[at]! | (b[at + 1]! << 8);
      if (ms) events.push({ type: 'delay', ms });
      if (flags & LAST) break;
    }
    if (events.some((e) => e.type !== 'delay')) macros.push({ index, events });
  }
  return { macros, complete };
}
