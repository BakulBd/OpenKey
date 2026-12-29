import { ProtocolError, validateMacro } from '@openkey/core';
import type { Macro } from '@openkey/core';
import { valid } from './keys.js';

export const limits = { slots: 10, storageBytes: 2048, minDelayMs: 0, maxDelayMs: 65535 };

export function pack(list: Macro[], before: Uint8Array) {
  const out = before.slice();
  const view = new DataView(out.buffer);
  const used = new Set<number>();
  let cursor = 64;
  for (const m of [...list].sort((a, b) => a.index - b.index)) {
    if (!valid(m.index, 0, 9) || used.has(m.index) || validateMacro(m, limits).length)
      throw new ProtocolError('Invalid Raven68 macro.');
    if (!m.events.length) continue;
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
      if (e.type !== 'key' || !valid(e.usage, 1, 255) || cursor + 4 > out.length)
        throw new ProtocolError('Unsupported macro event or macro memory full.');
      const mod = valid(e.usage, 224, 231);
      const flags = (mod ? 1 : 2) | (e.down ? 64 : 0);
      out.set([0, 0, flags, mod ? 1 << (e.usage - 224) : e.usage], cursor);
      cursor += 4;
    }
    out[cursor - 2]! |= 128;
  }
  for (let i = 0; i < 10; i++) {
    if (!used.has(i)) view.setUint16(i * 2, cursor, true);
  }
  if (cursor < out.length) out.fill(0, cursor, cursor + 4);
  return out;
}

export function unpack(b: Uint8Array) {
  const macros: Macro[] = [];
  if (b.length !== limits.storageBytes) return { macros, complete: false };
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const pointers = Array.from({ length: limits.slots }, (_, i) => view.getUint16(i * 2, true));
  const occupied = new Set<number>();
  let complete = true;
  for (const [index, start] of pointers.entries()) {
    if (start === 0 || start === 0xffff || start === b.length) continue;
    if (start < 64 || start > b.length || start % 4) {
      complete = false;
      continue;
    }
    // Empty slots can share the first blank record after the used area.
    const first = view.getUint32(start, true);
    if (first === 0 || first === 0xffffffff) continue;
    const events: Macro['events'] = [];
    let ended = false;
    for (let at = start; at < b.length; at += 4) {
      if (occupied.has(at) || (at !== start && pointers.includes(at))) break;
      occupied.add(at);
      const flags = b[at + 2]!;
      const kind = flags & 63;
      const value = b[at + 3]!;
      if (!value || (kind !== 1 && kind !== 2)) break;
      if (kind === 1 && (value & (value - 1)) !== 0) break;
      const usage = kind === 1 ? 224 + Math.log2(value) : value;
      events.push({ type: 'key', usage, down: !!(flags & 64) });
      const ms = view.getUint16(at, true);
      if (ms) events.push({ type: 'delay', ms });
      if (flags & 128) {
        ended = true;
        break;
      }
    }
    if (ended) macros.push({ index, events });
    else complete = false;
  }
  return { macros, complete };
}
