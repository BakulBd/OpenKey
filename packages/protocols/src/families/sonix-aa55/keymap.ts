import { ProtocolError, actionsEqual, modifierBitForUsage, usageName } from '@openkey/core';
import type { KeyAction, KeyboardLayout, KeymapState, LayerId, PhysicalKey } from '@openkey/core';
import { Page } from '../common/key-slot.js';
import { KEY_SLOTS, KEY_TABLE_BYTES, MACRO_SLOTS } from './constants.js';
import { decodeSlotAa55, encodeSlotAa55, isFunctionSlot, slotCode } from './codecs.js';
import { DksRecords, dynamicAt } from './dks.js';
import { functionName } from './functions.js';

/** What a key table (128 keys × 4 bytes) is read against. */
export interface KeyTableContext {
  layout: KeyboardLayout;
  layer: LayerId;
  /** The keyboard's own factory table of this layer, where it gave one. */
  factory: Uint8Array | null;
  /** The dynamic keystrokes the entries point into, where the keyboard has them. */
  dks?: Uint8Array | null;
}

const entry = (table: Uint8Array, slot: number) => table.subarray(slot * 4, slot * 4 + 4);
const same = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  [0, 1, 2, 3].every((i) => a[i] === b[i]);
const blank = (b: ArrayLike<number>) => same(b, [0, 0, 0, 0]);
/** An entry that spells out the key's own function: some firmware fills its table with these. */
const isOwn = (b: ArrayLike<number>, usage: number) =>
  usage > 0 &&
  (same(b, [Page.KEYBOARD, 0, usage, 0]) ||
    same(b, [Page.KEYBOARD, modifierBitForUsage(usage) ?? -1, 0, 0]));

const mapped = (layout: KeyboardLayout): PhysicalKey[] =>
  layout.keys.filter((k) => k.slot >= 0 && k.slot < KEY_SLOTS);

function decodeKey(b: Uint8Array, k: PhysicalKey, ctx: KeyTableContext): KeyAction {
  const factory =
    blank(b) ||
    (ctx.factory && same(entry(ctx.factory, k.slot), b)) ||
    (ctx.layer === 'base' && isOwn(b, k.usage));
  return factory ? { kind: 'default' } : (dynamicAt(ctx.dks, b) ?? decodeSlotAa55(b, functionName));
}

export function decodeKeyTable(table: Uint8Array, ctx: KeyTableContext): KeymapState {
  const slots: Record<number, KeyAction> = {};
  const factory: Record<number, KeyAction> = {};
  for (const k of mapped(ctx.layout)) {
    slots[k.slot] = decodeKey(entry(table, k.slot), k, ctx);
    const f = ctx.factory && entry(ctx.factory, k.slot);
    if (f && !blank(f) && !isOwn(f, k.usage)) factory[k.slot] = decodeSlotAa55(f, functionName);
  }
  return {
    layer: ctx.layer,
    slots,
    ...(Object.keys(factory).length ? { factory } : {}),
    provenance: 'device',
  };
}

/** Two keys that work as one (SOCD, RS): both entries hold the same four bytes. */
const isPair = (b: ArrayLike<number>) => b[0] === Page.SOCD || b[0] === Page.RS;

export interface KeyTableChange {
  table: Uint8Array;
  changed: number[];
  /** Dynamic keystrokes to write before and after the table; null where nothing changes. */
  dks: { first: Uint8Array | null; last: Uint8Array | null };
}

/**
 * The table to write for a wanted state: the one read, with only the changed keys replaced, so
 * everything OpenKey does not edit stays as it was. `functions` are the function codes on offer.
 */
export function changeKeyTable(
  before: Uint8Array,
  state: KeymapState,
  ctx: KeyTableContext,
  offer: { functions: ReadonlySet<number>; advanced: readonly string[]; travelMm?: number },
): KeyTableChange {
  if (before.length !== KEY_TABLE_BYTES) throw new ProtocolError('Incomplete key table.');
  const keys = new Map(mapped(ctx.layout).map((k) => [k.slot, k]));
  const table = before.slice();
  const changed: number[] = [];
  const wanted: [PhysicalKey, KeyAction][] = [];
  for (const [s, action] of Object.entries(state.slots)) {
    const k = keys.get(Number(s));
    if (!k) {
      if (action.kind === 'default') continue;
      throw new ProtocolError(`Key ${s} is not a key of this keyboard.`);
    }
    if (actionsEqual(decodeKey(entry(before, k.slot), k, ctx), action)) continue;
    if (ctx.layer === 'fn' && k.fnLocked)
      throw new ProtocolError(`The maker keeps the Fn function of “${k.label}” fixed.`);
    wanted.push([k, action]);
  }
  const records = ctx.dks ? new DksRecords(ctx.dks, before, offer.travelMm ?? 0) : null;
  for (const [k] of wanted) records?.release(k.slot);
  for (const [k, action] of wanted) {
    if (action.kind === 'dynamic') {
      if (!records || !offer.advanced.includes('DKS'))
        throw new ProtocolError(`“${k.label}”: this keyboard has no dynamic keystrokes here.`);
      table.set(records.put(k.slot, action), k.slot * 4);
      changed.push(k.slot);
      continue;
    }
    const factory = ctx.factory ? entry(ctx.factory, k.slot) : [0, 0, 0, 0];
    const bytes = action.kind === 'default' ? factory : encodeSlotAa55(action, offer.advanced);
    if (same(bytes, entry(before, k.slot))) continue;
    if (!same(bytes, factory)) checkAllowed(bytes, k, offer);
    table.set(bytes, k.slot * 4);
    changed.push(k.slot);
  }
  checkPairs(before, table, changed, keys);
  return { table, changed, dks: records?.finish() ?? { first: null, last: null } };
}

function checkAllowed(
  b: ArrayLike<number>,
  k: PhysicalKey,
  offer: { functions: ReadonlySet<number>; advanced: readonly string[] },
): void {
  const refuse = (why: string) => {
    throw new ProtocolError(`“${k.label}”: ${why}`);
  };
  if (isFunctionSlot(b) && !offer.functions.has(slotCode(b)))
    refuse(
      `the function “${functionName(slotCode(b)) ?? 'unknown'}” is not offered on this keyboard.`,
    );
  if (b[0] === Page.MACRO && b[1]! >= MACRO_SLOTS) refuse('there is no such macro.');
  // Their settings live in other tables, so an entry alone would point at nothing.
  if (b[0] === Page.DKS || b[0] === Page.MPT || b[0] === Page.END || b[0] === Page.EXTRA_FUNCTION)
    refuse('OpenKey cannot set this kind of key.');
  if (isPair(b) && !offer.advanced.includes(b[0] === Page.SOCD ? 'SOCD' : 'RS'))
    refuse('this keyboard has no key pairs.');
}

/** A pair only works with both keys: neither may be changed or written alone. */
function checkPairs(
  before: Uint8Array,
  after: Uint8Array,
  changed: readonly number[],
  keys: ReadonlyMap<number, PhysicalKey>,
): void {
  const name = (slot: number) => keys.get(slot)?.label ?? `key ${slot}`;
  const holders = (table: Uint8Array, b: ArrayLike<number>) =>
    Array.from({ length: KEY_SLOTS }, (_, i) => i).filter((i) => same(entry(table, i), b));
  for (const slot of changed) {
    const old = entry(before, slot);
    if (isPair(old)) {
      const left = holders(after, old).filter((s) => s !== slot);
      if (left.length)
        throw new ProtocolError(
          `“${name(slot)}” and “${name(left[0]!)}” work as a pair (${describePair(old)}). Change both keys, or switch the pair off first.`,
        );
    }
    const now = entry(after, slot);
    if (isPair(now)) {
      const usages = holders(after, now).map((s) => keys.get(s)?.usage);
      if (usages.length !== 2 || !usages.includes(now[2]!) || !usages.includes(now[3]!))
        throw new ProtocolError(`“${name(slot)}” needs the second key of its pair as well.`);
    }
  }
}

const describePair = (b: ArrayLike<number>) =>
  `${usageName(0x07, b[2]!)} + ${usageName(0x07, b[3]!)}`;

/** The keys that did not keep what was written, judged by what they do rather than by their bytes. */
export function lostKeys(
  wrote: Uint8Array,
  back: Uint8Array,
  changed: readonly number[],
  ctx: KeyTableContext,
  dks: { wrote: Uint8Array | null; back: Uint8Array | null } = { wrote: null, back: null },
): number[] {
  const keys = new Map(mapped(ctx.layout).map((k) => [k.slot, k]));
  return changed.filter((slot) => {
    const k = keys.get(slot)!;
    return !actionsEqual(
      decodeKey(entry(wrote, slot), k, { ...ctx, dks: dks.wrote }),
      decodeKey(entry(back, slot), k, { ...ctx, dks: dks.back }),
    );
  });
}

export interface KeyPair {
  /** HID usages of the two keys. */
  a: number;
  b: number;
  mode: number;
}

/** The SOCD pairs in a base table. */
export function socdPairs(table: Uint8Array): KeyPair[] {
  const out = new Map<string, KeyPair>();
  for (let slot = 0; slot < KEY_SLOTS; slot++) {
    const [page, mode, a, b] = entry(table, slot) as unknown as [number, number, number, number];
    if (page === Page.SOCD) out.set(`${a}:${b}`, { a, b, mode });
  }
  return [...out.values()];
}
