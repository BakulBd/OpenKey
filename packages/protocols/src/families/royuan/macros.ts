import { ProtocolError } from '@openkey/core';
import type { Macro, MacroEvent, MacroLimits } from '@openkey/core';

/**
 * One macro of a ROYUAN keyboard, 256 bytes (ROYUAN's web driver, `setMacro` / `buffToMacroEvents`):
 *
 *   u16   how often it plays (little endian)
 *   event code, then 80 for down | the wait after it in ms (1–127); a wait of 0 there means that the
 *         wait follows as u16. Codes are HID usages, F0–F2 are the mouse buttons.
 *
 * Four zero bytes end it. The keyboard has room for 50 macros.
 */
export const MACRO_BYTES = 256;
/** The app calls a macro full at this length. */
const MACRO_FULL = 248;
const END = 4;

/** Wait after an event the macro gives none for: some programs miss keys sent faster. */
const DEFAULT_DELAY_MS = 10;

export const MACRO_LIMITS: MacroLimits = {
  slots: 50,
  storageBytes: 50 * MACRO_BYTES,
  minDelayMs: 0,
  maxDelayMs: 0xffff,
  gapMs: DEFAULT_DELAY_MS,
};
const DOWN = 0x80;
const MOVE = 0xf9;
const BUTTONS = ['left', 'right', 'middle'] as const;

/** The used bytes of a macro, with the zeros that end it. */
export function encodeMacro(m: Macro, runs = 1): Uint8Array {
  const out = [runs & 0xff, runs >> 8];
  for (let i = 0; i < m.events.length; i++) {
    const e = m.events[i]!;
    if (e.type === 'delay') continue;
    let wait = 0;
    let given = false;
    for (let next = m.events[i + 1]; next?.type === 'delay'; next = m.events[i + 1]) {
      wait += next.ms;
      given = true;
      i++;
    }
    const ms = Math.min(MACRO_LIMITS.maxDelayMs, Math.round(given ? wait : DEFAULT_DELAY_MS));
    out.push(e.type === 'key' ? e.usage & 0xff : 0xf0 + BUTTONS.indexOf(e.button));
    if (ms > 0 && ms < 0x80) out.push((e.down ? DOWN : 0) | ms);
    else out.push(e.down ? DOWN : 0, ms & 0xff, ms >> 8);
  }
  if (out.length > MACRO_FULL)
    throw new ProtocolError(
      `Macro ${m.index + 1} needs ${out.length} bytes; the keyboard has room for ${MACRO_FULL}. Remove some keys.`,
    );
  return Uint8Array.from([...out, ...new Array<number>(END).fill(0)]);
}

/** Null where the keyboard holds no macro. */
export function decodeMacro(
  b: Uint8Array,
  index: number,
): { macro: Macro; runs: number; complete: boolean } | null {
  const events: MacroEvent[] = [];
  let complete = true;
  let at = 2;
  while (at + 1 < b.length) {
    if (b.subarray(at, at + END).every((v) => v === 0)) break;
    const code = b[at]!;
    const flags = b[at + 1]!;
    at += 2;
    if (code === MOVE) {
      // Mouse movement is not part of OpenKey's macros.
      complete = false;
      at += 2;
    } else if (code >= 0x04 && code <= 0xef)
      events.push({ type: 'key', usage: code, down: (flags & DOWN) !== 0 });
    else if (code >= 0xf0 && code <= 0xf2)
      events.push({ type: 'mouse', button: BUTTONS[code - 0xf0]!, down: (flags & DOWN) !== 0 });
    else if (!events.length)
      return null; // never written
    else complete = false;
    let ms = code === MOVE ? flags >> 1 : flags & 0x7f;
    if (ms === 0) {
      ms = (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
      at += 2;
    }
    if (ms) events.push({ type: 'delay', ms });
  }
  if (!events.some((e) => e.type !== 'delay')) return null;
  return { macro: { index, events }, runs: b[0]! | (b[1]! << 8) || 1, complete };
}

/** The four zeros that end a macro are in these bytes. */
export function hasEnd(b: Uint8Array): boolean {
  for (let i = 2; i + END <= b.length; i++)
    if (b.subarray(i, i + END).every((v) => v === 0)) return true;
  return false;
}
