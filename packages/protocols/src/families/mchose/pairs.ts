import type { KeyboardLayout } from '@openkey/core';
import { check, integer } from './constants.js';
import { record, table } from './keys.js';
import type { MchoseSession } from './session.js';

const rules = ['last-input', 'key-a', 'key-b', 'neutral'] as const;
export type Rule = (typeof rules)[number];
const mirror = [0, 2, 1, 3];

export function pairs(layout: KeyboardLayout, map: Uint8Array, travel: Uint8Array) {
  const result: { a: number; b: number; mode: Rule }[] = [];
  for (const { slot, usage } of layout.keys) {
    const entry = record(map, slot);
    if (entry[0] !== 148) continue;
    const other = layout.keys.find((k) => k.slot === entry[2]);
    check(other && slot !== other.slot);
    const back = record(map, other.slot);
    const rule = integer(travel[8 * slot + 1]! >> 4, 3);
    check(back[0] === 148 && back[2] === slot && travel[8 * other.slot + 1]! >> 4 === mirror[rule]);
    if (slot < other.slot) result.push({ a: usage, b: other.usage, mode: rules[rule]! });
  }
  return result;
}

export async function pair(
  s: MchoseSession,
  p: number,
  layout: KeyboardLayout,
  a: number,
  b: number,
  mode: Rule | 'off' | 'snap',
) {
  const slots = [a, b].map((u) => {
    const k = layout.keys.find((x) => x.usage === u);
    check(k && u < 251 && a !== b);
    return k.slot;
  });
  const layers: Uint8Array[] = [];
  for (let i = 0; i < 4; i++) layers.push(await s.read('map', 4 * p + i));
  const original = await s.read('original');
  const map = layers[0]!,
    bank = await s.read('hold', p),
    travel = await s.read('travel', p);
  const next = map.slice(),
    records = bank.slice(),
    settings = travel.slice();
  const used = new Set<number>();
  for (const layer of layers) {
    for (let i = 0; i < 128; i++) {
      if (layer === map && slots.includes(i)) continue;
      const e = record(layer, i);
      if (table(e[0]!) === 'hold') used.add(e[1]!);
      if (e[0]! >= 147 && e[0]! <= 149) check(!slots.includes(i) && !slots.includes(e[2]!));
    }
  }
  const first = record(map, slots[0]!)[0]!;
  const existing = first === 147 || first === 148;
  check(existing || mode !== 'off');
  const rule = mode === 'off' || mode === 'snap' ? 0 : integer(rules.indexOf(mode), 3);
  slots.forEach((slot, i) => {
    const partner = slots[1 - i]!;
    const e = record(next, slot);
    const own = record(original, slot);
    check(own[0] === 16);
    if (existing) check(e[0] === first && e[2] === partner);
    else check(!table(e[0]!));
    const id = existing
      ? integer(e[1]!, 31)
      : Array.from({ length: 32 }, (_, j) => j).find(
          (j) => !used.has(j) && !record(records, j, 6).some(Boolean),
        );
    check(id !== undefined && !used.has(id));
    used.add(id);
    const data = record(records, id, 6);
    if (mode === 'off') {
      data.fill(0);
      e.set(own);
    } else {
      data.set(own);
      data.set(record(original, partner), 3);
      e.set([mode === 'snap' ? 147 : 148, id, partner]);
    }
    const at = slot * 8 + 1;
    settings[at] = (settings[at]! & 15) | ((i ? mirror[rule]! : rule) << 4);
  });
  if (mode !== 'off') await s.save('hold', p, bank, records);
  await s.save('map', 4 * p, map, next);
  await s.save('travel', p, travel, settings);
  if (mode === 'off') await s.save('hold', p, bank, records);
}
