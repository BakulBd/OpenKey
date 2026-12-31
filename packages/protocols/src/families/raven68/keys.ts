import { actionsEqual, ProtocolError } from '@openkey/core';
import type { KeyAction, KeymapState, LayerId } from '@openkey/core';
import { codeOf, keyTriple, keyUsage, sameTriple, tripleOf } from '../drunkdeer/keys.js';
import type { Triple } from '../drunkdeer/keys.js';
import { decodeDynamic, encodeDynamic } from '../drunkdeer/records.js';
import { FN } from './models.js';
import type { Raven68Session } from './session.js';

export const layers: LayerId[] = ['base', 'fn', 'layer2', 'layer3'];
export const valid = (v: number, min: number, max: number) =>
  Number.isInteger(v) && v >= min && v <= max;

function key(v: number) {
  if (!valid(v, 1, 255)) throw new ProtocolError('Invalid key usage.');
  return keyTriple(v);
}

function plain(t: Triple): KeyAction {
  const [type, a, b] = t;
  if (type === 16) {
    if (!a && !b) return { kind: 'disabled' };
    const usage = keyUsage(t);
    return { kind: 'keyboard', usage: usage ?? b, modifiers: usage ? 0 : a };
  }
  if (type === 48) return { kind: 'consumer', usage: a + 256 * b };
  if (type === 240 && a === 255 && valid(b, 1, 3))
    return { kind: 'layer', layer: b, mode: 'momentary' };
  return { kind: 'raw', bytes: t };
}

/** Keys, shortcuts, media and layer keys, which need no record of their own. */
export function plainTriple(a: KeyAction): Triple {
  if (a.kind === 'keyboard' && valid(a.modifiers, 0, 255)) {
    if (!a.modifiers) return key(a.usage);
    if (valid(a.usage, 0, 223)) return [16, a.modifiers, a.usage];
  }
  if (a.kind === 'consumer' && valid(a.usage, 1, 65535)) return [48, a.usage & 255, a.usage >> 8];
  throw new ProtocolError('Unsupported assignment.');
}

const recordBank = (type: number) => {
  if (type === 0x90) return 'dynamic';
  if (type === 0x91) return 'toggle';
  if (type >= 0x92 && type <= 0x94) return 'pairs';
  return null;
};
type Pool = NonNullable<ReturnType<typeof recordBank>>;
const width = { dynamic: 24, toggle: 3, pairs: 6 };
export const priorities = { 'last-input': [0, 0], 'key-a': [1, 2], 'key-b': [2, 1] } as const;
export type Priority = keyof typeof priorities;

function dynamicRecord(action: Extract<KeyAction, { kind: 'dynamic' }>) {
  const bytes = encodeDynamic(action, 4);
  for (let row = action.keys.length; row < 4; row++) bytes[4 + row * 5] = 0x10;
  return bytes;
}

function readDynamic(record: Uint8Array) {
  // The shared decoder recognises zero padding. Normalise only idle disabled rows.
  const bytes = record.slice();
  for (let at = 4; at < bytes.length; at += 5) {
    if (bytes[at] === 0x10 && bytes.subarray(at + 1, at + 5).every((v) => v === 0)) bytes[at] = 0;
  }
  return decodeDynamic(bytes);
}

function validDepth(mm: number) {
  const steps = Math.round(mm * 10);
  return valid(steps, 1, 40) && Math.abs(mm * 10 - steps) < 1e-6;
}

export class RavenKeys {
  private readonly pools = new Map<Pool, { old: Uint8Array; next: Uint8Array }>();
  private readonly reserved = new Set<string>();
  private fnFactory?: Promise<Uint8Array>;

  constructor(
    private readonly s: Awaited<ReturnType<Raven68Session['active']>>,
    private readonly base: Uint8Array,
    private readonly usages: ReadonlyMap<number, number>,
  ) {}

  private get he() {
    return this.s.memory.profiles > 1;
  }

  private get fn() {
    return FN + this.s.profile * layers.length;
  }

  private factory(layer: number) {
    if (layer === 0) {
      if (!this.s.profile) return this.base;
      const table = this.base.slice();
      for (const [slot, usage] of this.usages) if (!usage) table[slot * 3 + 2] = this.fn & 255;
      return table;
    }
    if (layer >= this.s.memory.factoryLayers)
      throw new ProtocolError('No factory keys for this layer.');
    return (this.fnFactory ??= this.s.read('factory', 1));
  }

  private async pool(bank: Pool) {
    let p = this.pools.get(bank);
    if (!p) {
      const old = await this.s.read(bank);
      p = { old, next: old.slice() };
      this.pools.set(bank, p);
    }
    return p;
  }

  private async decode(t: Triple): Promise<KeyAction> {
    const [type, id, arg] = t;
    if (this.he) {
      if (type === 0 || type === 255) return { kind: 'disabled' };
      if (type === 0x70 && id < this.s.memory.macros && arg)
        return { kind: 'macro', index: id, mode: arg === 1 ? 'once' : 'repeat', repeat: arg };
      if (type === 240 && valid(id, 251, 253)) return { kind: 'special', code: id };
      if (type === 240 && id === 255) {
        const layer = arg - this.s.profile * layers.length;
        return valid(layer, 1, 3)
          ? { kind: 'layer', layer, mode: 'momentary' }
          : { kind: 'raw', bytes: t };
      }
    }
    const bank = recordBank(type);
    if (this.he && (type === 0x93 || type === 0x94))
      return { kind: 'raw', bytes: t, label: 'Unknown action' };
    if (type === 0x93) return { kind: 'raw', bytes: t, label: 'Deeper key wins' };
    if (type === 0x94) return { kind: 'raw', bytes: t, label: 'SOCD' };
    if (!bank || id >= this.s.memory.records || type >= 0x93) return plain(t);
    const start = width[bank] * id;
    const r = (await this.pool(bank)).old.subarray(start, start + width[bank]);
    if (bank === 'dynamic') return readDynamic(r) ?? plain(t);
    const tap = keyUsage(tripleOf(r, 0));
    if (tap && bank === 'toggle') return { kind: 'key-toggle', usage: tap };
    const hold = keyUsage(tripleOf(r, 1));
    if (tap && hold && arg) return { kind: 'tap-hold', ms: arg * 10, tap, hold };
    return plain(t);
  }

  async get(layer: LayerId): Promise<KeymapState> {
    const n = layers.indexOf(layer);
    const table = await this.s.read('keys', n);
    const own = n < this.s.memory.factoryLayers ? await this.factory(n) : null;
    const slots: Record<number, KeyAction> = {};
    const factory: Record<number, KeyAction> = {};
    for (const i of this.usages.keys()) {
      const t = tripleOf(table, i);
      if (own) factory[i] = this.he ? await this.decode(tripleOf(own, i)) : plain(tripleOf(own, i));
      slots[i] =
        own && sameTriple(t, tripleOf(own, i)) ? { kind: 'default' } : await this.decode(t);
    }
    return { slots, factory, layer, provenance: 'device' };
  }

  private async allocate(bank: Pool, bytes: ArrayLike<number>) {
    const p = await this.pool(bank);
    for (let id = 0; id < this.s.memory.records; id++) {
      if (this.reserved.has(bank + id)) continue;
      this.reserved.add(bank + id);
      p.next.set(bytes, width[bank] * id);
      return id;
    }
    throw new ProtocolError('No free advanced key record.');
  }

  private async encode(a: KeyAction, slot: number, n: number): Promise<Triple> {
    const hid = keyUsage(tripleOf(this.base, slot)) ?? 255;
    switch (a.kind) {
      case 'default': {
        const own = await this.factory(n);
        const t = tripleOf(own, slot);
        if (t[0] === 0xf0 && (t[1] === 8 || t[1] === 0xfe)) break;
        return t;
      }
      case 'disabled':
        return this.he ? [0, 0, 0] : [16, 0, 0];
      case 'special':
        if (this.he && valid(a.code, 251, 253)) return [240, a.code, 0];
        break;
      case 'macro':
        if (!this.he || !valid(a.index, 0, this.s.memory.macros - 1)) break;
        if (a.mode === 'once') return [0x70, a.index, 1];
        if (a.mode === 'repeat' && valid(a.repeat, 2, 255)) return [0x70, a.index, a.repeat];
        break;
      case 'keyboard':
      case 'consumer':
        return plainTriple(a);
      case 'layer':
        if (a.mode === 'momentary' && valid(a.layer, 1, 3))
          return [240, 255, this.s.profile * layers.length + a.layer];
        break;
      case 'tap-hold':
        if (valid(a.ms / 10, 1, 255))
          return [0x92, await this.allocate('pairs', [...key(a.tap), ...key(a.hold)]), a.ms / 10];
        break;
      case 'key-toggle':
        return [0x91, await this.allocate('toggle', key(a.usage)), this.he ? 0 : hid];
      case 'dynamic':
        if (a.depths.length !== 4 || !a.depths.every(validDepth)) break;
        for (const k of a.keys) {
          key(k.usage);
          if (k.stages.length !== 4 || k.stages.some((v) => !['tap', 'hold', 'none'].includes(v)))
            throw new ProtocolError('Invalid dynamic stage.');
        }
        if (this.he) {
          const [a1, a2, b2, b1] = a.depths;
          if (hid === 255 || a1 !== b1 || a2 !== b2) break;
          const record = encodeDynamic(a, this.s.memory.travel.full);
          return [0x90, await this.allocate('dynamic', record), hid];
        }
        return [0x90, await this.allocate('dynamic', dynamicRecord(a)), hid];
    }
    throw new ProtocolError('Unsupported Raven68 action.');
  }

  async set(
    state: KeymapState,
    pair?: { a: number; b: number; mode: Priority | 'deeper' | 'off' },
  ) {
    const n = layers.indexOf(state.layer);
    const before = await this.s.read('keys', n);
    const next = before.slice();
    // Reserve even hidden positions and keep live records intact until the map changes.
    for (let l = 0; l < layers.length; l++) {
      const table = l === n ? before : await this.s.read('keys', l);
      for (let i = 0; i < table.length; i += 3)
        this.reserved.add(String(recordBank(table[i]!)) + table[i + 1]!);
    }
    for (const [id, action] of Object.entries(state.slots)) {
      const slot = Number(id);
      if (!this.usages.has(slot)) throw new ProtocolError('Unknown Raven68 slot.');
      const t = tripleOf(before, slot);
      if (actionsEqual(action, await this.decode(t))) continue;
      if (action.kind === 'default' && n < this.s.memory.factoryLayers) {
        const own = await this.factory(n);
        if (sameTriple(t, tripleOf(own, slot))) continue;
      }
      if (t[0] === 0x93 || t[0] === 0x94) throw new ProtocolError('Remove the pair first.');
      next.set(await this.encode(action, slot, n), slot * 3);
    }
    let travel: Uint8Array | undefined;
    let updated: Uint8Array | undefined;
    if (pair) {
      if (this.he) throw new ProtocolError('Unsupported action.');
      const { a, b, mode } = pair;
      const x = tripleOf(before, a);
      const y = tripleOf(before, b);
      const linked = [0x93, 0x94].includes(x[0]) && x[0] === y[0] && x[2] === b && y[2] === a;
      if (!linked && (mode === 'off' || [x, y].some(([v]) => v === 0x93 || v === 0x94)))
        throw new ProtocolError('Check both keys of the pair.');
      const first = tripleOf(this.base, a);
      const second = tripleOf(this.base, b);
      if (mode === 'off') {
        next.set(first, a * 3);
        next.set(second, b * 3);
      } else {
        const type = mode === 'deeper' ? 0x93 : 0x94;
        next.set([type, await this.allocate('pairs', [...first, ...second]), b], a * 3);
        next.set([type, await this.allocate('pairs', [...second, ...first]), a], b * 3);
      }
      if (next[a * 3] === 0x94 || x[0] === 0x94) {
        travel = await this.s.read('travel');
        updated = travel.slice();
        const p = mode === 'off' || mode === 'deeper' ? [0, 0] : priorities[mode];
        for (const [i, slot] of [a, b].entries()) {
          const at = slot * 8 + 1;
          updated[at] = (updated[at]! & 15) | (p[i]! << 4);
        }
      }
    }
    if (!n && ![...this.usages.keys()].some((i) => codeOf(tripleOf(next, i)) === this.fn))
      throw new ProtocolError('Keep a Fn key on the base layer.');
    for (const [bank, p] of this.pools) await this.s.commit(bank, p.old, p.next);
    if (travel && updated) await this.s.commit('travel', travel, updated);
    await this.s.commit('keys', before, next, n);
  }
}
