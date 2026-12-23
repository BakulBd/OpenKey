import { ProtocolError } from '@openkey/core';
import type { Macro, MacroLimits } from '@openkey/core';

/**
 * Macro store of the AULA and AJAZZ boards (command 0x05, read back with 0x85). Layout from the
 * vendor's Windows driver, tested over the cable on an AULA F75 by others:
 *
 *   one entry per macro   offset u16, size u16 (little endian, counted from the start of the store)
 *   one record per macro  name length in bytes, name in UTF-16LE (up to 30 characters), events
 *   one event             up << 7 | type << 4 | delay bits 19–16, delay 15–8, delay 7–0, code
 *
 * Type 0 is a key, 1 a modifier key, 2 a mouse button. The delay is the wait after the event. Only the
 * used part of the store is sent. The firmware puts its own `5A A5` on bytes 126 and 127, as at the
 * end of the settings page, so no record may lie across them.
 */
export const MacroCmd = { GET: 0x85, SET: 0x05 } as const;

export const MACRO_LIMITS: MacroLimits = {
  slots: 16,
  storageBytes: 4096,
  minDelayMs: 0,
  maxDelayMs: 0xfffff,
};
const NAME_CHARS = 30;
const RESERVED = { from: 126, to: 128 } as const;
/** Wait after an event the macro gives no delay for: some programs miss keys sent faster. */
const DEFAULT_DELAY_MS = 10;

const EVENT = { UP: 0x80, MODIFIER: 0x10, MOUSE: 0x20 } as const;
const MOUSE_BUTTON = { left: 1, right: 2, middle: 4 } as const;

function record(m: Macro): number[] {
  const name = (m.name ?? '').slice(0, NAME_CHARS);
  const out = [name.length * 2];
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    out.push(c & 0xff, c >> 8);
  }
  for (let i = 0; i < m.events.length; i++) {
    const e = m.events[i]!;
    if (e.type === 'delay') continue;
    let delay = 0;
    let given = false;
    for (let next = m.events[i + 1]; next?.type === 'delay'; next = m.events[i + 1]) {
      delay += next.ms;
      given = true;
      i++;
    }
    const ms = Math.min(MACRO_LIMITS.maxDelayMs, Math.round(given ? delay : DEFAULT_DELAY_MS));
    let head = e.down ? 0 : EVENT.UP;
    let code: number;
    if (e.type === 'key') {
      if (e.usage >= 0xe0 && e.usage <= 0xe7) head |= EVENT.MODIFIER;
      code = e.usage;
    } else {
      head |= EVENT.MOUSE;
      code = MOUSE_BUTTON[e.button];
    }
    out.push(head | (ms >> 16), (ms >> 8) & 0xff, ms & 0xff, code & 0xff);
  }
  return out;
}

/** The used part of the store for these macros; numbers without a macro get an empty record. */
export function encodeMacros(macros: readonly Macro[]): Uint8Array {
  const count = Math.max(0, ...macros.map((m) => m.index + 1));
  if (!count) return new Uint8Array(0);
  const table: number[] = [];
  const body: number[] = [];
  const start = count * 4;
  for (let i = 0; i < count; i++) {
    const rec = record(macros.find((m) => m.index === i) ?? { index: i, events: [] });
    const at = start + body.length;
    if (at < RESERVED.to && at + rec.length > RESERVED.from)
      while (start + body.length < RESERVED.to) body.push(0);
    const offset = start + body.length;
    table.push(offset & 0xff, offset >> 8, rec.length & 0xff, rec.length >> 8);
    body.push(...rec);
  }
  const out = Uint8Array.from([...table, ...body]);
  if (out.length > MACRO_LIMITS.storageBytes)
    throw new ProtocolError(
      `These macros need ${out.length} bytes; the keyboard has room for ${MACRO_LIMITS.storageBytes}.`,
    );
  return out;
}

/** Offsets where the store read back differs from what was sent (the firmware's own bytes aside). */
export function macroStoreDiff(sent: Uint8Array, back: Uint8Array): number[] {
  const out: number[] = [];
  sent.forEach((v, i) => {
    if (i >= RESERVED.from && i < RESERVED.to) return;
    if (back[i] !== v) out.push(i);
  });
  return out;
}
