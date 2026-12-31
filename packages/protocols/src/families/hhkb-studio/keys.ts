import { ProtocolError, layerIndex } from '@openkey/core';
import type { KeyAction, KeymapState, LayerId } from '@openkey/core';
import { LAYER_BYTES } from './constants.js';
import { US, studioLayout } from './models.js';

export const layers: readonly LayerId[] = ['base', 'fn', 'layer2', 'layer3'];
const physical = studioLayout(US).keys;
const slots = physical.map((k) => k.slot).filter((s) => s >= 0);
export const functions = [1, 2, 3].map((n) => ({ code: 0x5100 + n, label: 'Fn' + n }));

function plain(n: number): boolean {
  return (
    Number.isInteger(n) &&
    ((n >= 4 && n <= 0x65) ||
      (n >= 0x68 && n <= 0x6e) ||
      (n >= 0x87 && n <= 0x8b) ||
      n === 0x90 ||
      n === 0x91 ||
      (n >= 0xe0 && n <= 0xe7))
  );
}

function decode(code: number): KeyAction {
  if (plain(code)) return { kind: 'keyboard', usage: code, modifiers: 0 };
  const fn = functions.find((f) => f.code === code);
  if (fn) return { kind: 'special', ...fn };
  return { kind: 'raw', bytes: [code >> 8, code & 255], ...(code ? {} : { label: 'Empty' }) };
}

export function unpack(data: Uint8Array, layer: LayerId): KeymapState {
  const view = new DataView(data.buffer, data.byteOffset + layerIndex(layer) * LAYER_BYTES);
  return {
    layer,
    provenance: 'device',
    slots: Object.fromEntries(slots.map((s) => [s, decode(view.getUint16(s * 2))])),
  };
}

interface Edit {
  at: number;
  code: number;
  raw: boolean;
}

/** The code of an action somebody chose; `raw` is only what the keyboard reported. */
export function encodeAction(action: KeyAction): number {
  if (action.kind === 'keyboard' && action.modifiers === 0 && plain(action.usage))
    return action.usage;
  if (action.kind === 'special' && functions.some((f) => f.code === action.code))
    return action.code;
  throw new ProtocolError('Unsupported assignment.');
}

export function prepare(state: KeymapState): Edit[] {
  if (!layers.includes(state.layer)) throw new ProtocolError('Unknown Studio layer.');
  const start = layerIndex(state.layer) * LAYER_BYTES;
  return Object.entries(state.slots).map(([key, action]) => {
    const slot = Number(key);
    if (String(slot) !== key || !slots.includes(slot)) throw new ProtocolError('Unknown key.');
    const at = start + slot * 2;
    if (action.kind === 'raw' && action.bytes.length === 2) {
      const [hi, lo] = action.bytes;
      if ([hi, lo].every((b) => b !== undefined && Number.isInteger(b) && b >= 0 && b <= 255))
        return { at, code: hi! * 256 + lo!, raw: true };
    }
    return { at, code: encodeAction(action), raw: false };
  });
}

export function patch(data: Uint8Array, edits: Edit[]): void {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (const { at, code, raw } of edits) {
    if (!raw) view.setUint16(at, code);
    else if (view.getUint16(at) !== code || decode(code).kind !== 'raw')
      throw new ProtocolError('Changed raw key.');
  }
}
