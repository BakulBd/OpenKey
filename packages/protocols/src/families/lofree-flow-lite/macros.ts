import { ProtocolError, validateMacro } from '@openkey/core';
import type { Macro, MacroLimits } from '@openkey/core';
import { MACRO_SLOTS, checkByte, record } from './constants.js';
import { pack, unpack } from './keys.js';

export const limits: MacroLimits = {
  slots: MACRO_SLOTS,
  storageBytes: MACRO_SLOTS * 384,
  minDelayMs: 1,
  maxDelayMs: 65535,
};

export function parseSlot(index: number, b: Uint8Array): Macro | null {
  const size = b[0]!;
  const end = 32 + 5 * b[31]!;
  if (!size || size > 30 || end > 382 || checkByte(b.subarray(31, end + 1))) return null;
  let name: string;
  try {
    name = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b.slice(1, size + 1));
  } catch {
    return null;
  }
  const m: Macro = { index, name, events: [] };
  for (let i = 32; i < end; i += 5) {
    const flags = b[i]!;
    if (![64, 128].includes(flags & 240)) return null;
    const a = unpack(record(flags & 15, b[i + 1]!, b[i + 2]!));
    const down = flags >= 128;
    if (a.kind === 'keyboard') m.events.push({ type: 'key', usage: a.usage, down });
    else if (
      a.kind === 'mouse' &&
      a.action !== 'forward' &&
      a.action !== 'back' &&
      a.action !== 'wheel-up' &&
      a.action !== 'wheel-down' &&
      a.action !== 'left+right'
    )
      m.events.push({ type: 'mouse', button: a.action, down });
    else return null;
    const ms = 256 * b[i + 3]! + b[i + 4]!;
    if (ms) m.events.push({ type: 'delay', ms });
  }
  return validateMacro(m, limits).length ? null : m;
}

export function editSlot(m: Macro, before: Uint8Array): Uint8Array {
  const name = new TextEncoder().encode(m.name);
  if (!name.length || name.length > 30 || validateMacro(m, limits).length)
    throw new ProtocolError('Use a 1–30 byte name and balanced macro events.');
  const out = before.slice();
  out[0] = name.length;
  out.set(name, 1);
  const view = new DataView(out.buffer);
  let end = 32;
  let timed = true;
  for (const e of m.events) {
    if (e.type === 'delay') {
      if (timed || !Number.isInteger(e.ms))
        throw new ProtocolError('Use one delay after an event.');
      view.setUint16(end - 2, e.ms);
      timed = true;
      continue;
    }
    if (end >= 382 || typeof e.down !== 'boolean') throw new ProtocolError('Invalid macro event.');
    const key =
      e.type === 'key'
        ? pack({ kind: 'keyboard', usage: e.usage, modifiers: 0 })
        : pack({ kind: 'mouse', action: e.button });
    out.set([(e.down ? 128 : 64) | key[0]!, key[1]!, key[2]!, 0, 0], end);
    end += 5;
    timed = false;
  }
  out[31] = (end - 32) / 5;
  out[end] = checkByte(out.subarray(31, end));
  return out.slice(0, end + 1);
}
