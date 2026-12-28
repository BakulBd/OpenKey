import { deepEqual } from '@openkey/core';
import type { KeyAction, KeymapState, LayerId } from '@openkey/core';
import { check, integer } from './constants.js';
import { advanced, decode, encode, plain, record, sizes, table } from './keys.js';
import type { Table } from './keys.js';
import { equal } from './session.js';
import type { MchoseSession } from './session.js';

export const layers: LayerId[] = ['base', 'fn', 'layer2', 'layer3'];

export async function maps(
  s: MchoseSession,
  profile: number,
  layer: LayerId,
  slots: number[],
  available: Table[],
  edit?: KeymapState,
) {
  const n = integer(layers.indexOf(layer), 3);
  const index = 4 * profile + n;
  const original = await s.read('original', n);
  const before = await s.read('map', index);
  const next = before.slice();
  const banks: Partial<Record<Table, Uint8Array>> = {};
  for (const name of available) banks[name] = await s.read(name, profile);
  const factory: Record<number, KeyAction> = {};
  const state: KeymapState = { layer, slots: {}, provenance: 'device', factory };
  for (const slot of slots) {
    const b = record(before, slot),
      f = record(original, slot);
    factory[slot] = plain(f);
    state.slots[slot] = equal(b, f) ? { kind: 'default' } : decode(b, banks);
  }
  if (!edit) return state;
  const all = [before];
  const staged: typeof banks = {};
  const removed: [Table, number][] = [];
  const used = (name: Table, id: number) =>
    all.some((map) => {
      for (let i = 0; i < 384; i += 3)
        if (table(map[i]!) === name && map[i + 1] === id) return true;
      return false;
    });
  for (const [k, action] of Object.entries(edit.slots)) {
    const slot = Number(k);
    check(slots.includes(slot));
    if (deepEqual(action, state.slots[slot])) continue;
    const dest = record(next, slot);
    const old = table(dest[0]!);
    check(!old || dest[0]! < 147, 'Paired keys are protected.');
    if (old) removed.push([old, integer(dest[1]!, 31)]);
    if (action.kind === 'default') {
      const f = record(original, slot);
      check(!(f[0] === 240 && f[1] === 8), 'Refused to write a reset action.');
      dest.set(f);
    } else if (['dynamic', 'tap-hold', 'key-toggle'].includes(action.kind)) {
      const spec = advanced(action);
      const name = table(spec.type)!;
      check(banks[name]);
      const bank = (staged[name] ??= banks[name].slice());
      if (all.length === 1) {
        for (let j = 0; j < 4; j++) if (j !== n) all.push(await s.read('map', 4 * profile + j));
      }
      const id = Array.from({ length: 32 }, (_, i) => i).find(
        (i) => !used(name, i) && !record(bank, i, sizes[name]).some(Boolean),
      );
      check(id !== undefined, 'No empty advanced slot.');
      record(bank, id, sizes[name]).set(spec.value);
      dest.set([spec.type, id, spec.time]);
    } else dest.set(encode(action));
  }
  if (removed.length && all.length === 1)
    for (let j = 0; j < 4; j++) if (j !== n) all.push(await s.read('map', 4 * profile + j));
  for (const [name] of removed) check(banks[name]);
  for (const name of available)
    if (staged[name]) await s.save(name, profile, banks[name]!, staged[name]!);
  await s.save('map', index, before, next);
  all[0] = next;
  for (const [name, id] of removed) {
    if (used(name, id)) continue;
    const current = staged[name] ?? banks[name]!;
    const cleared = current.slice();
    record(cleared, id, sizes[name]).fill(0);
    await s.save(name, profile, current, cleared);
    staged[name] = cleared;
  }
  return state;
}
