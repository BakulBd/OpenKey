import { deepEqual } from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { check, LIMIT, Op } from './constants.js';
import { usages } from './models.js';
import type { NizModel } from './models.js';

type Entry = Uint8Array[];
export type Table = Entry[];
export const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const word = (p: Uint8Array, i: number) => 256 * p[i]! + p[i + 1]!;
const linked = (code: number) => code === 156 || code === 166;

function payload(parts: Entry) {
  const p = parts[0]!;
  return parts.flatMap((b) => [...b.subarray(11)]).slice(0, word(p, 9));
}

export function unpack(m: NizModel, frames: Entry): Table {
  check(frames.length <= LIMIT);
  const entries = new Map<number, Entry>();
  let cursor = 0;
  while (cursor < frames.length) {
    const p = frames[cursor]!;
    const key = p[3]!;
    const bank = p[2]!;
    const index = (bank - 1) * m.size + key - 1;
    check(p.length === 64 && !p[0] && p[1] === Op.entry && !entries.has(index));
    check(key > 0 && key <= m.size && bank > 0 && bank <= m.extra);
    check(p[4]! <= 4);
    let count = 1;
    if (p[4] === 0) check(p[5]! <= 58);
    if (p[4] === 1) check(p[7]! <= 56);
    if ([2, 3, 4].includes(p[4]!)) {
      const n = word(p, 9);
      check(n > 0 && n <= 155 * 53 && p[6]! <= 1);
      count = Math.ceil(n / 53);
    }
    const parts = frames.slice(cursor, cursor + count);
    check(
      parts.length === count &&
        parts.every((b) => b.length === 64 && same(b.subarray(0, 11), p.subarray(0, 11))),
    );
    if (p[4]! >= 2 && p[4]! <= 4 && p[6]) {
      const data = payload(parts);
      check(data.length % 4 === 1 && data.every((v, i) => i % 4 !== 1 || v === 200));
    }
    entries.set(index, parts);
    cursor += count;
  }
  check(entries.size === 3 * m.size || entries.size === m.extra * m.size);
  return Array.from({ length: entries.size }, (_, i) => {
    const entry = entries.get(i);
    check(entry);
    return entry;
  });
}

// A macro belongs to one key on one layer. Only counted playback has unambiguous fields.
export function macroAt(parts: Entry, index: number): Macro | undefined {
  const p = parts[0]!;
  if (p[4] !== 2 || !p[5]) return;
  const events: Macro['events'] = [];
  const data = payload(parts);
  const stride = p[6] ? 4 : 1;
  if (Math.ceil(data.length / stride) > 2048) return;
  for (let i = 0; i < data.length; i += stride) {
    const usage = usages[data[i]!];
    if (!usage) return;
    events.push({ type: 'key', usage, down: true }, { type: 'key', usage, down: false });
    if (i + stride < data.length) {
      const ms = p[6] ? 256 * data[i + 2]! + data[i + 3]! : word(p, 7);
      if (ms) events.push({ type: 'delay', ms });
    }
  }
  return { index, events };
}

export function action(parts: Entry, index: number): KeyAction {
  const p = parts[0]!;
  if (macroAt(parts, index))
    return { kind: 'macro', index, mode: p[5] === 1 ? 'once' : 'repeat', repeat: p[5]! };
  if (!p[4]) {
    if (!p[5]) return { kind: 'disabled' };
    const code = p[6]!;
    if (p[5] === 1 && linked(code))
      return { kind: 'special', code, label: code === 156 ? 'Right Fn' : 'Left Fn' };
    const codes = [...p.slice(6, 6 + p[5]!)];
    const usage = usages[codes.pop()!];
    let modifiers = 0;
    for (const c of codes) {
      const bit = (usages[c] ?? 0) - 224;
      if (bit < 0 || bit > 7 || modifiers & (1 << bit)) {
        modifiers = -1;
        break;
      }
      modifiers |= 1 << bit;
    }
    if (usage && modifiers >= 0) return { kind: 'keyboard', usage, modifiers };
  }
  return { kind: 'raw', bytes: parts.flatMap((b) => [...b]), label: 'NiZ (preserved)' };
}

function wire(usage: number) {
  const code = usages.indexOf(usage);
  check(code > 0);
  return code;
}

/** The key codes of a plain assignment, modifiers first. */
export function codesOf(next: KeyAction): number[] {
  if (next.kind === 'special') {
    check(linked(next.code));
    return [next.code];
  }
  if (next.kind !== 'keyboard') {
    check(next.kind === 'disabled');
    return [];
  }
  const mask = next.modifiers;
  check(Number.isInteger(mask) && mask >= 0 && mask <= 255);
  const codes: number[] = [];
  for (let bit = 0; bit < 8; bit++) if (mask & (1 << bit)) codes.push(wire(224 + bit));
  // A modifier alone is a key of its own.
  if (next.usage || !mask) codes.push(wire(next.usage));
  return codes;
}

export function assign(table: Table, i: number, next: KeyAction) {
  const parts = table[i]!;
  const old = action(parts, i);
  if (deepEqual(old, next)) return;
  check(old.kind !== 'raw');
  const p = parts[0]!.slice();
  if (next.kind === 'macro') {
    check(old.kind === 'macro' && i === next.index);
    check(next.mode === 'once' || next.mode === 'repeat');
    const n = next.mode === 'once' ? 1 : next.repeat;
    check(Number.isInteger(n) && n >= 1 && n <= 255);
    for (const b of parts) b[5] = n;
    return;
  }
  const codes = codesOf(next);
  p.fill(0, 4, p[4] ? 64 : 6 + p[5]!);
  p[5] = codes.length;
  p.set(codes, 6);
  table[i] = [p];
}

export function guardFn(table: Table, size: number) {
  let found = false;
  for (let i = 0; i < size; i++) {
    const trio = [i, i + size, i + size * 2].map((j) => action(table[j]!, j));
    const fn = trio.find((a) => a.kind === 'special');
    if (!fn) continue;
    check(trio.every((a) => deepEqual(a, fn)));
    found = true;
  }
  check(found);
}

export function install(table: Table, macro: Macro) {
  const { events, index } = macro;
  const before = table[index]!;
  if (!events.length) {
    if (macroAt(before, index)) assign(table, index, { kind: 'disabled' });
    return;
  }
  check(action(before, index).kind !== 'raw');
  if (deepEqual(macroAt(before, index)?.events, events)) return;
  const bytes: number[] = [];
  for (let i = 0; i < events.length;) {
    const down = events[i++];
    const up = events[i++];
    check(down?.type === 'key' && down.down && up?.type === 'key' && !up.down);
    check(down.usage === up.usage && bytes.length < 8192);
    bytes.push(wire(down.usage));
    if (i === events.length) break;
    const gap = events[i];
    const ms = gap?.type === 'delay' ? gap.ms : 0;
    if (gap?.type === 'delay') i++;
    check(i < events.length && Number.isInteger(ms) && ms >= 0 && ms <= 65535);
    bytes.push(200, ms >> 8, ms & 255);
  }
  const head = before[0]!;
  const cycles = head[4] === 2 ? head[5]! : 1;
  table[index] = Array.from({ length: Math.ceil(bytes.length / 53) }, (_, n) => {
    const b = new Uint8Array(64);
    b.set(head.subarray(0, 4));
    b.set([2, cycles, 1, 0, 0, bytes.length >> 8, bytes.length & 255], 4);
    b.set(bytes.slice(n * 53, n * 53 + 53), 11);
    return b;
  });
}
