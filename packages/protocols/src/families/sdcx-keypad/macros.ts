import { ProtocolError, u16le, validateMacro } from '@openkey/core';
import type { Macro, MacroEvent, MacroLimits } from '@openkey/core';
import { MACRO_BYTES, PLAYABLE_SLOTS } from './constants.js';
import { knownKey } from './keys.js';
import { le16 } from './session.js';

export const limits: MacroLimits = {
  slots: PLAYABLE_SLOTS,
  storageBytes: MACRO_BYTES,
  minDelayMs: 0,
  maxDelayMs: 65535,
};

const buttons = ['left', 'right', 'middle'] as const;
const start = 64;

function unpack(data: Uint8Array, index: number): Macro | null {
  const events: MacroEvent[] = [];
  for (let i = 0; i + 4 <= data.length; i += 4) {
    const flags = data[i + 2]!;
    const down = Boolean(flags & 64);
    const code = data[i + 3]!;
    const button = buttons.find((_, bit) => code === 1 << bit);
    if ((flags & 63) === 2 && knownKey(code)) events.push({ type: 'key', usage: code, down });
    else if ((flags & 63) === 3 && button) events.push({ type: 'mouse', button, down });
    else return null;
    const ms = u16le(data, i);
    if (ms) events.push({ type: 'delay', ms });
    if (flags & 128) {
      const m = { index, events };
      return validateMacro(m, limits).length ? null : m;
    }
  }
  return null;
}

function pack(m: Macro): number[] {
  const problems = validateMacro(m, limits);
  if (problems.length) throw new ProtocolError(problems.join(', '));
  const bytes: number[] = [];
  for (const e of m.events) {
    if (e.type === 'delay') {
      const at = bytes.length - 4;
      const ms = e.ms + (bytes[at] ?? 0) + 256 * (bytes[at + 1] ?? 0);
      if (at < 0 || !Number.isInteger(ms) || ms > 65535) {
        throw new ProtocolError('Each delay must fit after a press or release.');
      }
      [bytes[at], bytes[at + 1]] = le16(ms);
    } else {
      const press = e.down ? 64 : 0;
      if (e.type === 'key' && knownKey(e.usage)) bytes.push(0, 0, press | 2, e.usage);
      else if (e.type === 'mouse' && buttons.includes(e.button)) {
        bytes.push(0, 0, press | 3, 1 << buttons.indexOf(e.button));
      } else throw new ProtocolError('Unsupported macro event.');
    }
  }
  if (bytes.length) bytes[bytes.length - 2] = bytes[bytes.length - 2]! | 128;
  return bytes;
}

export function inspectArea(area: Uint8Array) {
  const spans: { index: number; at: number; end: number }[] = [];
  // Reserved slots can share storage with playable slots.
  for (let index = 0; index < start / 2; index++) {
    const at = u16le(area, index * 2);
    if (!(at & 255) || at === 65535) continue;
    let end = at;
    while (end < area.length) {
      const flags = area[end + 2];
      end = Math.min(end + 4, area.length);
      if (!flags || flags & 128) break;
    }
    spans.push({ index, at, end });
  }

  const unreadableSlots: number[] = [];
  const macros: Macro[] = [];
  for (const span of spans) {
    const { index, at, end } = span;
    if (index >= PLAYABLE_SLOTS) continue;
    const shared = spans.some((s) => s !== span && s.at < end && at < s.end);
    const macro =
      !shared && at >= start && at % 4 === 0 ? unpack(area.subarray(at, end), index) : null;
    if (macro) macros.push(macro);
    else unreadableSlots.push(index);
  }
  return { macros, unreadableSlots, spans };
}

export function editArea(area: Uint8Array, edits: Macro[]): Uint8Array {
  const { spans, unreadableSlots } = inspectArea(area);
  const next = area.slice();
  const blocked = area.slice();
  for (const { index, at, end } of spans) {
    if (at < start) throw new ProtocolError('Macro data overlaps the pointer table.');
    if (index >= PLAYABLE_SLOTS || unreadableSlots.includes(index)) {
      blocked.fill(1, at, end);
    } else {
      // The editor submits all nonempty slots. Release omitted lists too.
      next.fill(255, index * 2, index * 2 + 2);
      next.fill(0, at, end);
      blocked.fill(0, at, end);
    }
  }
  const lists = new Map<number, number[]>();
  for (const m of edits) {
    if (lists.has(m.index) || unreadableSlots.includes(m.index)) {
      throw new ProtocolError('Duplicate or protected macro slot.');
    }
    lists.set(m.index, pack(m));
  }
  for (const [index, bytes] of [...lists].sort(([a], [b]) => a - b)) {
    let at = start;
    if (!bytes.length) {
      next.fill(255, index * 2, index * 2 + 2);
      continue;
    }
    // A pointer with a zero low byte is interpreted as empty.
    while (
      at + bytes.length <= area.length &&
      (!(at & 255) || blocked.subarray(at, at + bytes.length).some(Boolean))
    )
      at += 4;
    if (at + bytes.length > area.length) throw new ProtocolError('Macros do not fit.');
    next.set(le16(at), index * 2);
    next.set(bytes, at);
    blocked.fill(1, at, at + bytes.length);
  }
  return next;
}
