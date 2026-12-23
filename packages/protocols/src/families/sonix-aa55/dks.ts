import { ProtocolError } from '@openkey/core';
import type { DynamicKey, DynamicStage, KeyAction } from '@openkey/core';
import { Page } from '../common/key-slot.js';
import { DKS_BYTES, DKS_RECORDS, KEY_SLOTS } from './constants.js';

/**
 * Dynamic keystrokes. A key's entry holds only a record number; the record says what happens at the
 * four depths of a press. Both the web driver and the makers' app write it like this:
 *
 *   0–3    depths in 0.1 mm: down 1, down 2, up 1, up 2 (all 0 = record not used)
 *   5 7 9 11  HID usage of each key (the byte before each stays 0)
 *   12–15  one byte per depth: low half = keys that tap, high half = keys held until the next depth
 */
export type DynamicAction = Extract<KeyAction, { kind: 'dynamic' }>;

const RECORD = 16;
const record = (store: Uint8Array, i: number) => store.subarray(i * RECORD, (i + 1) * RECORD);
const unused = (r: Uint8Array) => r.subarray(0, 4).every((b) => b === 0);

/** Whether the record holds only what the format explains; anything else must survive untouched. */
function understood(r: Uint8Array): boolean {
  const none = [0, 1, 2, 3].reduce((m, k) => m | (r[5 + k * 2] ? 0 : 0x11 << k), 0);
  return (
    [4, 6, 8, 10].every((i) => r[i] === 0) &&
    [12, 13, 14, 15].every((i) => !(r[i]! & none) && !(r[i]! & (r[i]! >> 4) & 0x0f)) &&
    r[15]! < 0x10
  );
}

function decodeRecord(r: Uint8Array): DynamicAction | null {
  if (unused(r) || !understood(r)) return null;
  const keys: DynamicKey[] = [];
  for (let k = 0; k < 4; k++) {
    const usage = r[5 + k * 2]!;
    if (!usage) continue;
    const stage = (byte: number): DynamicStage =>
      byte & (1 << k) ? 'tap' : byte & (0x10 << k) ? 'hold' : 'none';
    keys.push({ usage, stages: [stage(r[12]!), stage(r[13]!), stage(r[14]!), stage(r[15]!)] });
  }
  const depths = [r[0]! / 10, r[1]! / 10, r[2]! / 10, r[3]! / 10] as DynamicAction['depths'];
  return keys.length ? { kind: 'dynamic', depths, keys } : null;
}

export function encodeRecord(a: DynamicAction, maxMm: number): Uint8Array {
  const refuse = (why: string) => {
    throw new ProtocolError(`Dynamic keystroke: ${why}`);
  };
  if (!a.keys.length || a.keys.length > 4) refuse('it needs one to four keys.');
  const [down1, down2, up1, up2] = a.depths.map((d) => Math.round(d * 10)) as [
    number,
    number,
    number,
    number,
  ];
  if (!(up2 > 0 && down1 > 0 && down1 < down2 && up2 < up1))
    refuse('the second depth must be below the first.');
  if (Math.max(down2, up1) > Math.round(maxMm * 10)) refuse(`the switches travel ${maxMm} mm.`);
  const r = new Uint8Array(RECORD);
  r.set([down1, down2, up1, up2]);
  a.keys.forEach(({ usage, stages }, k) => {
    if (!(usage > 0 && usage <= 0xff)) refuse('one of its keys is missing.');
    if (stages[3] === 'hold') refuse('no key can stay down after the last depth.');
    r[5 + k * 2] = usage;
    stages.forEach((s, i) => {
      if (s !== 'none') r[12 + i]! |= (s === 'tap' ? 1 : 0x10) << k;
    });
  });
  return r;
}

const isDks = (table: Uint8Array, slot: number) => table[slot * 4] === Page.DKS;
const recordOf = (table: Uint8Array, slot: number) => table[slot * 4 + 1]!;

/** The keystroke behind a key's entry, or null when its record is empty or not one OpenKey knows. */
export function dynamicAt(
  store: Uint8Array | null | undefined,
  entry: ArrayLike<number>,
): DynamicAction | null {
  if (!store || entry[0] !== Page.DKS || entry[1]! >= DKS_RECORDS || entry[2] || entry[3])
    return null;
  return decodeRecord(record(store, entry[1]!));
}

/** Hands out records for the keys of one key table and collects the ones no key uses any more. */
export class DksRecords {
  private readonly store: Uint8Array;
  private readonly held = new Map<number, Set<number>>();
  private readonly mine = new Set<number>();

  constructor(
    private readonly before: Uint8Array,
    private readonly table: Uint8Array,
    private readonly maxMm: number,
  ) {
    if (before.length !== DKS_BYTES) throw new ProtocolError('Incomplete dynamic keystrokes.');
    this.store = before.slice();
    for (let slot = 0; slot < KEY_SLOTS; slot++)
      if (isDks(table, slot)) {
        const i = recordOf(table, slot);
        this.held.set(i, (this.held.get(i) ?? new Set()).add(slot));
      }
  }

  /** The key no longer uses the record it had. */
  release(slot: number): void {
    if (isDks(this.table, slot)) this.held.get(recordOf(this.table, slot))?.delete(slot);
  }

  /** Stores the keystroke and returns the key's entry. Call `release` for the key first. */
  put(slot: number, a: DynamicAction): [number, number, number, number] {
    const r = encodeRecord(a, this.maxMm);
    const own = isDks(this.table, slot) ? recordOf(this.table, slot) : -1;
    const free = (i: number) =>
      i >= 0 && i < DKS_RECORDS && !this.mine.has(i) && !this.held.get(i)?.size;
    // Keep the key's record; else take one that is empty (a filled one may belong to the Fn layer).
    const i = free(own)
      ? own
      : Array.from({ length: DKS_RECORDS }, (_, n) => n).find(
          (n) => free(n) && unused(record(this.before, n)),
        );
    if (i === undefined)
      throw new ProtocolError(`All ${DKS_RECORDS} dynamic keystrokes of this keyboard are in use.`);
    this.mine.add(i);
    record(this.store, i).set(r);
    return [Page.DKS, i, 0, 0];
  }

  /**
   * What to write: `first` before the key table, so no key ever points at an empty record, and
   * `last` after it, with the records no key uses any more emptied. Null where nothing changes.
   */
  finish(): { first: Uint8Array | null; last: Uint8Array | null } {
    const last = this.store.slice();
    for (const [i, slots] of this.held)
      if (!slots.size && !this.mine.has(i) && i < DKS_RECORDS) record(last, i).fill(0);
    const differs = (a: Uint8Array, b: Uint8Array) => a.some((v, i) => v !== b[i]);
    return {
      first: differs(this.store, this.before) ? this.store : null,
      last: differs(last, this.store) ? last : null,
    };
  }
}
