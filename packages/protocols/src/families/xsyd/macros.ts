import { ProtocolError } from '@openkey/core';
import type { Macro, MacroEvent, MacroLimits } from '@openkey/core';
import { isKey, mouseCode, mouseOf, usageCode } from './keys.js';
import { bytes16, u16 } from './session.js';

/**
 * A macro is a list of steps of four bytes: the code of a key as in the key map, then the wait after
 * the step in milliseconds, with the top bit for a press. All macros share one store of steps.
 */
export interface MacroStorage {
  slots: number;
  steps: number;
}
export const STEP_BYTES = 4;
export const STEPS_PER_PACKET = 15;
const DOWN = 0x8000;
const WAIT_MAX_MS = 0x7fff;
/** The app's wait after a step that has none. */
const GAP_MS = 10;

export const macroLimits = ({ slots, steps }: MacroStorage): MacroLimits => ({
  slots,
  storageBytes: steps * STEP_BYTES,
  minDelayMs: 1,
  maxDelayMs: WAIT_MAX_MS,
  gapMs: GAP_MS,
});

export function encodeSteps(m: Macro): Uint8Array {
  const out: number[] = [];
  m.events.forEach((e, i) => {
    if (e.type === 'delay') return;
    let wait = 0;
    for (let n = i + 1; m.events[n]?.type === 'delay'; n++)
      wait += (m.events[n] as { ms: number }).ms;
    if (wait > WAIT_MAX_MS)
      throw new ProtocolError(`Macro ${m.index + 1}: a wait can be ${WAIT_MAX_MS} ms at most.`);
    const code = e.type === 'key' ? usageCode(e.usage) : mouseCode(e.button)!;
    out.push(...bytes16(code), ...bytes16((e.down ? DOWN : 0) | (Math.round(wait) || GAP_MS)));
  });
  return Uint8Array.from(out);
}

/** Null where a step holds something OpenKey's macros cannot say. */
export function decodeSteps(b: Uint8Array): MacroEvent[] | null {
  const events: MacroEvent[] = [];
  for (let at = 0; at + STEP_BYTES <= b.length; at += STEP_BYTES) {
    const [code, wait] = [u16(b, at), u16(b, at + 2)];
    const down = (wait & DOWN) !== 0;
    const button = mouseOf(code);
    if (isKey(code)) events.push({ type: 'key', usage: code, down });
    else if (button === 'left' || button === 'right' || button === 'middle')
      events.push({ type: 'mouse', button, down });
    else return null;
    if (wait & WAIT_MAX_MS) events.push({ type: 'delay', ms: wait & WAIT_MAX_MS });
  }
  return events;
}
