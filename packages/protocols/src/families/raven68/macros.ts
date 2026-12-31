import { ProtocolError, validateMacro } from '@openkey/core';
import type { Macro } from '@openkey/core';
import { valid } from './keys.js';

export const limits = { slots: 10, storageBytes: 2048, minDelayMs: 0, maxDelayMs: 65535 };

// Macro values are HID button usages. Keymap entries use a separate mask.
const buttons = ['left', 'right', 'middle'] as const;

function chainSize(m: Macro) {
  return 4 * m.events.filter((e) => e.type !== 'delay').length;
}

function allocate(
  list: Macro[],
  previous: Macro[],
  unreadable: Map<number, [number, number]>,
  view: DataView,
) {
  const sizes = new Map(previous.map((m) => [m.index, chainSize(m)]));
  const chains = list.filter((m) => m.events.length && !unreadable.has(m.index));
  chains.sort((a, b) => chainSize(b) - chainSize(a));
  // Try existing locations first, then compact if growth needs a larger gap.
  for (const retain of [true, false]) {
    const ranges = new Map(unreadable);
    for (const m of chains) {
      const size = chainSize(m);
      if (retain && sizes.has(m.index) && size <= sizes.get(m.index)!) {
        const start = view.getUint16(m.index * 2, true);
        ranges.set(m.index, [start, start + size]);
      }
    }
    for (const m of chains) {
      if (ranges.has(m.index)) continue;
      const size = chainSize(m);
      let start = 68;
      for (const [a, b] of [...ranges.values()].sort((x, y) => x[0] - y[0])) {
        if (start + size <= a) break;
        start = b;
      }
      if (start + size > view.byteLength) break;
      ranges.set(m.index, [start, start + size]);
    }
    if (chains.every((m) => ranges.has(m.index))) return ranges;
  }
  throw new ProtocolError('Macro memory full.');
}

export function pack(list: Macro[], before: Uint8Array, slots = limits.slots) {
  const { complete, unreadable, macros } = unpack(before, slots);
  if (!complete) throw new ProtocolError('Unrecognised Raven68 macro storage.');
  const out = before.slice();
  const view = new DataView(out.buffer);
  const used = new Set<number>();
  const shared = slots === 32;
  if (shared) out.set([0, 0, 128, 0], 64);
  const ranges = unreadable.size ? allocate(list, macros, unreadable, view) : undefined;
  let cursor = shared ? 68 : 64;
  for (const m of [...list].sort((a, b) => a.index - b.index)) {
    if (
      !valid(m.index, 0, slots - 1) ||
      used.has(m.index) ||
      validateMacro(m, { ...limits, slots }).length
    )
      throw new ProtocolError('Invalid Raven68 macro.');
    if (unreadable.has(m.index)) {
      if (m.events.length) throw new ProtocolError('Macro is not readable.');
      continue;
    }
    if (!m.events.length) continue;
    if (ranges) cursor = ranges.get(m.index)![0];
    if (cursor + chainSize(m) > out.length) throw new ProtocolError('Macro memory full.');
    used.add(m.index);
    view.setUint16(m.index * 2, cursor, true);
    const start = cursor;
    for (const e of m.events) {
      if (e.type === 'delay') {
        const ms = cursor > start ? view.getUint16(cursor - 4, true) + e.ms : -1;
        if (!valid(ms, 0, 65535)) throw new ProtocolError('Invalid macro delay.');
        view.setUint16(cursor - 4, ms, true);
        continue;
      }
      if (shared && e.type === 'mouse') {
        const button = buttons.indexOf(e.button) + 1;
        if (!button) throw new ProtocolError('Unknown mouse button.');
        out.set([0, 0, 3 | (e.down ? 64 : 0), button], cursor);
        cursor += 4;
        continue;
      }
      if (e.type !== 'key' || !valid(e.usage, 1, 255))
        throw new ProtocolError('Unsupported macro event or macro memory full.');
      const mod = valid(e.usage, 224, 231);
      const flags = (mod ? 1 : 2) | (e.down ? 64 : 0);
      out.set([0, 0, flags, mod ? 1 << (e.usage - 224) : e.usage], cursor);
      cursor += 4;
    }
    out[cursor - 2]! |= 128;
  }
  for (let i = 0; i < slots; i++) {
    if (!used.has(i) && !unreadable.has(i)) view.setUint16(i * 2, shared ? 64 : cursor, true);
  }
  if (!shared && cursor < out.length) out.fill(0, cursor, cursor + 4);
  return out;
}

export function unpack(b: Uint8Array, slots = limits.slots) {
  const macros: Macro[] = [];
  const unreadable = new Map<number, [number, number]>();
  if (b.length !== limits.storageBytes) return { macros, unreadable, complete: false };
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const pointers = Array.from({ length: slots }, (_, i) => view.getUint16(i * 2, true));
  const occupied = new Set<number>();
  let complete = true;
  for (const [index, start] of pointers.entries()) {
    if (start === 0 || (slots === 32 ? start === 64 : start === 0xffff || start === b.length))
      continue;
    if (start < 64 || start >= b.length || start % 4) {
      complete = false;
      continue;
    }
    // Empty slots can share the first blank record after the used area.
    const first = view.getUint32(start, true);
    if (slots !== 32 && (first === 0 || first === 0xffffffff)) continue;
    const events: Macro['events'] = [];
    let ended = false;
    let unknown = false;
    for (let at = start; at < b.length; at += 4) {
      if (occupied.has(at) || (at !== start && pointers.includes(at))) break;
      occupied.add(at);
      const flags = b[at + 2]!;
      const kind = flags & 63;
      const value = b[at + 3]!;
      const down = !!(flags & 64);
      const button = buttons[value - 1];
      if (slots === 32 && kind === 3 && button) {
        events.push({ type: 'mouse', button, down });
      } else if (value && (kind === 2 || (kind === 1 && !(value & (value - 1))))) {
        const usage = kind === 1 ? 224 + Math.log2(value) : value;
        events.push({ type: 'key', usage, down });
      } else if (slots === 32) unknown = true;
      else break;
      const ms = view.getUint16(at, true);
      if (ms) events.push({ type: 'delay', ms });
      if (flags & 128) {
        if (unknown) unreadable.set(index, [start, at + 4]);
        ended = true;
        break;
      }
    }
    if (!ended) complete = false;
    else if (!unknown) macros.push({ index, events });
  }
  return { macros, unreadable, complete };
}
