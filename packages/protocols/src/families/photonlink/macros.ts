import { ProtocolError } from '@openkey/core';
import type { Macro, MacroEvent, MacroLimits } from '@openkey/core';
import { codeUsage, mouseCode, mouseOf, usageCode } from './keys.js';
import { u16 } from './session.js';

/**
 * A macro is a list of steps of four bytes: down (top bit) and the wait after the step (15 bits, in
 * the keyboard's own unit), then the key as in the key map.
 */
export interface MacroStorage {
  /** Milliseconds of one unit of a wait. */
  unitMs: number;
  slots: number;
  steps: number;
}
export const STEP_BYTES = 4;
export const STEPS_PER_PACKET = 14;
const DOWN = 0x80;
const UNITS_MAX = 0x7fff;
/** The shortest and longest wait of the maker's app. */
const MIN_WAIT_MS = 10;
const MAX_WAIT_MS = 100000;

export const macroLimits = ({ unitMs, slots, steps }: MacroStorage): MacroLimits => ({
  slots,
  storageBytes: slots * steps * STEP_BYTES,
  minDelayMs: MIN_WAIT_MS,
  maxDelayMs: Math.min(MAX_WAIT_MS, UNITS_MAX * unitMs),
  gapMs: MIN_WAIT_MS,
});

export function encodeSteps(m: Macro, s: MacroStorage): Uint8Array {
  const out: number[] = [];
  const max = macroLimits(s).maxDelayMs;
  m.events.forEach((e, i) => {
    if (e.type === 'delay') return;
    let wait = 0;
    for (let n = i + 1; m.events[n]?.type === 'delay'; n++)
      wait += (m.events[n] as { ms: number }).ms;
    const units = Math.round(Math.min(max, Math.max(MIN_WAIT_MS, wait)) / s.unitMs);
    const code = e.type === 'key' ? usageCode(e.usage) : mouseCode(e.button)!;
    out.push((e.down ? DOWN : 0) | (units >> 8), units & 0xff, code >> 8, code & 0xff);
  });
  if (out.length > s.steps * STEP_BYTES)
    throw new ProtocolError(
      `Macro ${m.index + 1} has ${out.length / STEP_BYTES} key presses and releases; this keyboard holds ${s.steps} in one macro.`,
    );
  return Uint8Array.from(out);
}

/** Null where a step holds something OpenKey's macros cannot say. */
export function decodeSteps(b: Uint8Array, s: MacroStorage): MacroEvent[] | null {
  const events: MacroEvent[] = [];
  for (let at = 0; at + STEP_BYTES <= b.length; at += STEP_BYTES) {
    const down = (b[at]! & DOWN) !== 0;
    const code = u16(b, at + 2);
    const usage = codeUsage(code);
    const button = mouseOf(code);
    if (usage !== null) events.push({ type: 'key', usage, down });
    else if (button === 'left' || button === 'right' || button === 'middle')
      events.push({ type: 'mouse', button, down });
    else return null;
    const ms = (u16(b, at) & UNITS_MAX) * s.unitMs;
    if (ms) events.push({ type: 'delay', ms });
  }
  return events;
}
