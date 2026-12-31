export type MacroEvent =
  | { type: 'key'; usage: number; down: boolean }
  | { type: 'mouse'; button: 'left' | 'right' | 'middle'; down: boolean }
  | { type: 'delay'; ms: number };

export interface Macro {
  /** Firmware slot (0-based). */
  index: number;
  /** Names are host-side only; firmware does not store them. */
  name?: string;
  events: MacroEvent[];
}

export interface MacroLimits {
  slots: number;
  /** Total bytes of on-device macro storage, including the index table. */
  storageBytes: number;
  minDelayMs: number;
  maxDelayMs: number;
  /** Wait the keyboard keeps after a key the macro gives none for. */
  gapMs?: number;
  /** Slots with a macro the driver cannot read. They stay as they are and take no new macro. */
  unreadableSlots?: readonly number[];
}

/**
 * The macro as the keyboard will hold it: one wait after each key, `gapMs` where there is none. What
 * is read back can then be compared with what was sent.
 */
export function withGaps(m: Macro, gapMs = 0): Macro {
  if (!gapMs) return m;
  const events: MacroEvent[] = [];
  m.events.forEach((e, i) => {
    const last = events.at(-1);
    if (e.type !== 'delay') events.push(e);
    else if (last?.type === 'delay') events[events.length - 1] = { ...e, ms: last.ms + e.ms };
    else events.push(e);
    if (e.type !== 'delay' && m.events[i + 1]?.type !== 'delay')
      events.push({ type: 'delay', ms: gapMs });
  });
  return { ...m, events };
}

export function macroToText(m: Macro): string {
  return m.events
    .map((e) =>
      e.type === 'delay'
        ? `wait ${e.ms}ms`
        : e.type === 'key'
          ? `${e.down ? '↓' : '↑'}key 0x${e.usage.toString(16)}`
          : `${e.down ? '↓' : '↑'}mouse ${e.button}`,
    )
    .join(', ');
}

/** Ensures every key/mouse down has a matching up and delays are within limits. */
export function validateMacro(m: Macro, limits: MacroLimits): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(m.index) || m.index < 0 || m.index >= limits.slots)
    problems.push(`slot ${m.index} outside 0..${limits.slots - 1}`);
  const held = new Map<string, number>();
  const unmatched = new Set<string>();
  for (const e of m.events) {
    if (e.type === 'delay') {
      if (e.ms < limits.minDelayMs || e.ms > limits.maxDelayMs) {
        problems.push(`delay ${e.ms}ms outside ${limits.minDelayMs}..${limits.maxDelayMs}`);
      }
      continue;
    }
    const k = e.type === 'key' ? `k${e.usage}` : `m${e.button}`;
    const count = held.get(k) ?? 0;
    if (!e.down && count === 0) unmatched.add(k);
    else held.set(k, count + (e.down ? 1 : -1));
  }
  for (const [k, n] of held) if (n !== 0) unmatched.add(k);
  for (const k of unmatched) problems.push(`unbalanced press/release for ${k}`);
  return problems;
}
