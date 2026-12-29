import { ProtocolError } from '@openkey/core';
import type { DynamicKey, DynamicStage, KeyAction } from '@openkey/core';
import { hasRecord, keyTriple, keyUsage, KeyType, LAYERS, tripleOf } from './keys.js';
import type { Triple } from './keys.js';

/**
 * What a key does when it takes more than three bytes is kept in one of 32 records of each kind; the
 * key-table entry holds the record's number. The four layers of a profile share them.
 *
 *   dynamic    24 bytes: depths in 0.1 mm (down 1, down 2, up 1, up 2), then four times key + stages.
 *              Stages: three bits for each of the first three depths, one for the last:
 *              1 tap, 3 down until the next depth, 7 down past the next depth as well.
 *   tap/hold    6 bytes: key on a tap, key while held. For a key pair: the key itself, its partner.
 *   toggle      3 bytes: the key that stays down.
 */
export const RECORDS = 32;
export const RECORD_KINDS = {
  dynamic: { size: 24, bytes: 768, types: [KeyType.DYNAMIC] as number[] },
  tapHold: {
    size: 6,
    bytes: 256,
    types: [
      KeyType.TAP_HOLD,
      KeyType.PAIR_DEEPER,
      KeyType.PAIR_SOCD,
      KeyType.PAIR_HOLD,
    ] as number[],
  },
  toggle: { size: 3, bytes: 128, types: [KeyType.TOGGLE] as number[] },
} as const;
export type RecordKind = keyof typeof RECORD_KINDS;
export type RecordBytes = Record<RecordKind, Uint8Array>;
export const kindOf = (type: number): RecordKind | null =>
  (Object.keys(RECORD_KINDS) as RecordKind[]).find((k) => RECORD_KINDS[k].types.includes(type)) ??
  null;

const record = (all: RecordBytes, kind: RecordKind, i: number) =>
  all[kind].subarray(i * RECORD_KINDS[kind].size, (i + 1) * RECORD_KINDS[kind].size);
const triple = (r: Uint8Array, at: number): Triple => [r[at]!, r[at + 1]!, r[at + 2]!];

type Dynamic = Extract<KeyAction, { kind: 'dynamic' }>;

const FIELD = [0, 3, 6, 9] as const;
function stagesOf(word: number): DynamicKey['stages'] | null {
  const v = FIELD.map((at, i) => (word >> at) & (i === 3 ? 1 : 7));
  const out: DynamicStage[] = [];
  for (const [i, bits] of v.entries()) {
    if (bits === 0) out.push('none');
    else if (bits === 1) out.push('tap');
    // 7 runs past the next depth, so that one has to be held as well; 3 ends at it.
    else if (bits === 3 && !(i < 2 && v[i + 1]! >= 3)) out.push('hold');
    else if (bits === 7 && i < 2 && v[i + 1]! >= 3) out.push('hold');
    else return null;
  }
  return word >> 10 ? null : (out as DynamicKey['stages']);
}
function wordOf(stages: DynamicKey['stages']): number {
  if (stages[3] === 'hold')
    throw new ProtocolError('Dynamic keystroke: no key can stay down after the last depth.');
  return stages.reduce(
    (word, s, i) =>
      word | ((s === 'none' ? 0 : s === 'tap' ? 1 : stages[i + 1] === 'hold' ? 7 : 3) << FIELD[i]!),
    0,
  );
}

export function decodeDynamic(r: Uint8Array): Dynamic | null {
  const keys: DynamicKey[] = [];
  for (let k = 0; k < 4; k++) {
    const t = triple(r, 4 + k * 5);
    const word = r[7 + k * 5]! | (r[8 + k * 5]! << 8);
    if (t.every((v) => v === 0) && word === 0) continue;
    const usage = keyUsage(t);
    const stages = stagesOf(word);
    if (usage === null || !stages) return null;
    keys.push({ usage, stages });
  }
  if (!keys.length) return null;
  return { kind: 'dynamic', depths: [r[0]! / 10, r[1]! / 10, r[2]! / 10, r[3]! / 10], keys };
}

export function encodeDynamic(a: Dynamic, maxMm: number): Uint8Array {
  const refuse = (why: string) => {
    throw new ProtocolError(`Dynamic keystroke: ${why}`);
  };
  if (!a.keys.length || a.keys.length > 4) refuse('it needs one to four keys.');
  const depths = a.depths.map((d) => Math.round(d * 10));
  const [down1, down2, up1, up2] = depths as [number, number, number, number];
  if (!(up2 > 0 && down1 > 0 && down1 < down2 && up2 < up1))
    refuse('the second depth must be below the first.');
  if (Math.max(down2, up1) > Math.round(maxMm * 10)) refuse(`the switches travel ${maxMm} mm.`);
  const r = new Uint8Array(RECORD_KINDS.dynamic.size);
  r.set(depths);
  a.keys.forEach(({ usage, stages }, k) => {
    if (!(usage > 0 && usage <= 0xff)) refuse('one of its keys is missing.');
    const word = wordOf(stages);
    r.set([...keyTriple(usage), word & 0xff, word >> 8], 4 + k * 5);
  });
  return r;
}

/** Tap/hold times are kept in steps of 10 ms. */
export const HOLD_MS = { min: 10, max: 1000 } as const;

export type RecordAction = Extract<KeyAction, { kind: 'dynamic' | 'tap-hold' | 'key-toggle' }>;
export const isRecordAction = (a: KeyAction): a is RecordAction =>
  a.kind === 'dynamic' || a.kind === 'tap-hold' || a.kind === 'key-toggle';

/** The action behind an entry with a record, or null where OpenKey does not know all of it. */
export function decodeRecord([type, i, b]: Triple, all: RecordBytes): RecordAction | null {
  const kind = kindOf(type);
  if (!kind || i >= RECORDS) return null;
  const r = record(all, kind, i);
  if (type === KeyType.DYNAMIC) return b ? null : decodeDynamic(r);
  if (type === KeyType.TOGGLE) {
    const usage = keyUsage(triple(r, 0));
    return usage === null || b ? null : { kind: 'key-toggle', usage };
  }
  if (type !== KeyType.TAP_HOLD) return null;
  const tap = keyUsage(triple(r, 0));
  const hold = keyUsage(triple(r, 3));
  return tap === null || hold === null ? null : { kind: 'tap-hold', tap, hold, ms: b * 10 };
}

/** The key a paired entry stands for, and its partner's. */
export const pairKeys = ([, i]: Triple, all: RecordBytes): [own: Triple, partner: Triple] => {
  const r = record(all, 'tapHold', i % RECORDS);
  return [triple(r, 0), triple(r, 3)];
};

/** Gives out records nobody uses. A record is only filled before a key points at it. */
export class RecordStore {
  readonly next: RecordBytes;
  private readonly users = new Map<string, number>();

  constructor(
    before: RecordBytes,
    table: Uint8Array,
    slots: readonly number[],
    private readonly maxMm: number,
  ) {
    this.next = {
      dynamic: before.dynamic.slice(),
      tapHold: before.tapHold.slice(),
      toggle: before.toggle.slice(),
    };
    for (let layer = 0; layer < LAYERS; layer++)
      for (const slot of slots) this.count(tripleOf(table, slot, layer), 1);
  }

  private count([type, i]: Triple, by: number): void {
    const kind = kindOf(type);
    if (!kind) return;
    const id = `${kind}${i}`;
    this.users.set(id, (this.users.get(id) ?? 0) + by);
  }

  /** The key with this entry no longer uses its record. */
  release(t: Triple): void {
    if (hasRecord(t[0])) this.count(t, -1);
  }

  put(kind: RecordKind, bytes: ArrayLike<number>): number {
    for (let i = 0; i < RECORDS; i++)
      if (!this.users.get(`${kind}${i}`)) {
        this.users.set(`${kind}${i}`, 1);
        record(this.next, kind, i).set(bytes);
        return i;
      }
    const name = { dynamic: 'dynamic keystrokes', tapHold: 'tap-and-hold keys and pairs' };
    throw new ProtocolError(
      `All ${RECORDS} ${kind === 'toggle' ? 'on/off keys' : name[kind]} of this keyboard are in use.`,
    );
  }

  /** Stores the action and returns the entry that points at it. */
  encode(a: RecordAction): Triple {
    if (a.kind === 'dynamic')
      return [KeyType.DYNAMIC, this.put('dynamic', encodeDynamic(a, this.maxMm)), 0];
    if (a.kind === 'key-toggle') return [KeyType.TOGGLE, this.put('toggle', keyTriple(a.usage)), 0];
    const ms = Math.round(a.ms / 10) * 10;
    if (ms < HOLD_MS.min || ms > HOLD_MS.max)
      throw new ProtocolError(`The hold time is ${HOLD_MS.min} to ${HOLD_MS.max} ms.`);
    return [
      KeyType.TAP_HOLD,
      this.put('tapHold', [...keyTriple(a.tap), ...keyTriple(a.hold)]),
      ms / 10,
    ];
  }
}
