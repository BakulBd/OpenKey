import { ProtocolError, actionsEqual, bytesEqual } from '@openkey/core';
import type { KeyAction, KeymapState, LayerId } from '@openkey/core';
import { PLAYABLE_SLOTS } from './constants.js';

export function knownKey(u: number): boolean {
  return (
    Number.isInteger(u) &&
    ((u >= 4 && u <= 99 && u !== 50) ||
      (u >= 103 && u <= 115) ||
      (u >= 224 && u <= 231) ||
      [101, 117, 135, 137, 168, 169, 170].includes(u))
  );
}

export const controls = [
  { code: 0, label: 'Toggle lighting' },
  { code: 1, label: 'Brighter' },
  { code: 2, label: 'Dimmer' },
  { code: 4, label: 'Next colour' },
  { code: 5, label: 'Faster lighting' },
  { code: 6, label: 'Slower lighting' },
  { code: 19, label: 'Next profile' },
  { code: 20, label: 'Change light direction' },
  { code: 25, label: 'Lock keyboard' },
];

const records: [KeyAction, number[]][] = [
  [{ kind: 'disabled' }, [19, 0, 0, 0]],
  [{ kind: 'mouse', action: 'wheel-up' }, [16, 0, 0, 1]],
  [{ kind: 'mouse', action: 'wheel-down' }, [16, 0, 0, 255]],
];
for (const [i, action] of (['left', 'right', 'middle', 'back', 'forward'] as const).entries()) {
  records.push([{ kind: 'mouse', action }, [16, 1 << i, 0, 0]]);
}
for (const usage of [
  111, 112, 181, 182, 183, 205, 226, 233, 234, 0x183, 0x18a, 0x192, 0x194, 0x221, 0x223, 0x224,
  0x225, 0x226, 0x227, 0x22a,
]) {
  records.push([{ kind: 'consumer', usage }, [48, usage & 255, usage >> 8, 0]]);
}
for (const usage of [0x81, 0x82, 0x83]) {
  records.push([{ kind: 'system', usage }, [64, 1 << (usage - 0x81), 0, 0]]);
}
for (const control of controls) {
  records.push([{ kind: 'special', ...control }, [31, control.code, 0, 0]]);
}
for (let index = 0; index < PLAYABLE_SLOTS; index++) {
  records.push([{ kind: 'macro', index, mode: 'once', repeat: 1 }, [96, index, 1, 0]]);
}

export function encodeKey(action: KeyAction): number[] {
  if (action.kind === 'keyboard') {
    const { modifiers, usage } = action;
    if (Number.isInteger(modifiers) && modifiers >= 0 && modifiers <= 255) {
      if (knownKey(usage)) return [32, modifiers, usage, 0];
      if (usage === 0 && Number.isInteger(Math.log2(modifiers))) {
        return [32, 0, 224 + Math.log2(modifiers), 0];
      }
    }
  }
  const match = records.find(([candidate]) => actionsEqual(candidate, action));
  if (!match) throw new ProtocolError('Unsupported keypad assignment.');
  return match[1].slice();
}

function decodeKey(bytes: Uint8Array): KeyAction {
  if (bytes[0] === 32 && knownKey(bytes[2]!) && bytes[3] === 0) {
    return { kind: 'keyboard', modifiers: bytes[1]!, usage: bytes[2]! };
  }
  const match = records.find(([, data]) => data.every((b, i) => bytes[i] === b));
  return match ? { ...match[0] } : { kind: 'raw', bytes: [...bytes] };
}

export function decodeKeymap(
  raw: Uint8Array,
  layer: LayerId,
  slots: readonly number[],
  defaults: Uint8Array | null,
): KeymapState {
  const factory: Record<number, KeyAction> = {};
  const map: Record<number, KeyAction> = {};
  for (const slot of slots) {
    const bytes = raw.subarray(slot * 4, slot * 4 + 4);
    const original = defaults?.subarray(slot * 4, slot * 4 + 4);
    if (original) factory[slot] = decodeKey(original);
    const action = decodeKey(bytes);
    map[slot] =
      original && action.kind !== 'raw' && bytesEqual(original, bytes)
        ? { kind: 'default' }
        : action;
  }
  return { layer, slots: map, factory, provenance: 'device' };
}

export function applyKeymap(
  base: Uint8Array,
  incoming: Record<number, KeyAction>,
  validSlots: ReadonlySet<number>,
  defaults: Uint8Array | null,
): { next: Uint8Array; changed: number[] } {
  const next = base.slice();
  const changed: number[] = [];
  for (const [key, action] of Object.entries(incoming)) {
    const slot = Number(key);
    if (!Number.isInteger(slot) || !validSlots.has(slot)) {
      throw new ProtocolError(`This keypad has no key or knob slot ${key}.`);
    }
    const at = slot * 4;
    const current = base.subarray(at, at + 4);
    if (action.kind === 'raw') {
      if (action.bytes.length === 4 && current.every((b, i) => action.bytes[i] === b)) continue;
      throw new ProtocolError('Raw records can only stay in their original position.');
    }
    const bytes =
      action.kind === 'default'
        ? defaults?.subarray(at, at + 4)
        : Uint8Array.from(encodeKey(action));
    if (!bytes) throw new ProtocolError('Factory assignment unavailable.');
    if (!bytesEqual(current, bytes)) {
      next.set(bytes, at);
      changed.push(slot);
    }
  }
  return { next, changed };
}
