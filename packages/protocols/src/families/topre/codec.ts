import { ProtocolError, capUsageName } from '@openkey/core';
import type { KeyboardLayout, KeyAction, KeymapState, LayerId } from '@openkey/core';
import { hasChart, isRc } from './models.js';
import type { TopreModel } from './models.js';

function ascii(b: Uint8Array) {
  let end = b.length;
  while (end && (b[end - 1] === 0 || b[end - 1] === 32)) end--;
  return String.fromCharCode(...b.slice(0, end));
}

export function decodeIdentity(m: TopreModel, data: Uint8Array) {
  const rc = isRc(m);
  if (data.length < (rc ? 12 : 57)) throw new ProtocolError('Short Topre identity reply.');
  const type = ascii(data.slice(0, rc ? 8 : 20));
  const valid = rc ? /^C1H[JK]\d{4}$/ : /^PD-KB8(?:00|20)[A-Z0-9]*$/;
  if (!valid.test(type) || !type.startsWith(m.tag) || (!rc && data[56] !== 0))
    throw new ProtocolError('Unexpected Topre model or operating state.');
  const offset = rc ? 8 : 40;
  const digits = data.slice(offset, offset + 4);
  if (!digits.some(Boolean) || digits.some((v) => v > 15))
    throw new ProtocolError('Invalid firmware version.');
  const hex = Array.from(digits, (v) => v.toString(16))
    .join('')
    .toUpperCase();
  const version = hex.slice(0, 2) + '.' + hex.slice(2);
  const revision = rc ? '' : ascii(data.slice(20, 24));
  const model =
    type === 'PD-KB820BS' && hasChart(m) ? 'HHKB Professional Hybrid Type-S JIS' : m.name;
  return { model, type, revision, version };
}

/**
 * Factory usages of the Japanese HHKB in visual order (team-mirae/openhhkb, CC0); 1 and 2 are Fn keys.
 * The first key is place 69 and the numbers go down from there. The widths are the usual ones of this
 * keyboard, which has a tall Enter, and only matter for the drawing.
 */
export const rows = [
  [41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 137, 42],
  [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 40],
  [224, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 50],
  [225, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 135, 82, 229],
  [2, 53, 227, 226, 139, 44, 138, 136, 230, 1, 80, 81, 79],
];
const widths: Record<number, number> = { 43: 1.5, 224: 1.75, 225: 2, 44: 3 };

export function topreLayout(m: TopreModel): KeyboardLayout {
  let next = 69;
  const keys = hasChart(m)
    ? rows.flatMap((row, y) => {
        let x = 0;
        return row.map((code) => {
          const slot = next--;
          const usage = code <= 2 ? 0 : code;
          const enter = usage === 40;
          const at = enter ? 13.75 : x;
          const w = enter ? 1.25 : (widths[code] ?? 1);
          x = at + w;
          return {
            slot,
            usage,
            id: 'key-' + slot,
            label: usage ? capUsageName(7, usage) : 'Fn',
            light: null,
            x: at,
            y,
            w,
            h: enter ? 2 : 1,
            fnLocked: slot === 53 || slot === 13,
          };
        });
      })
    : [];
  return {
    id: 'topre-' + m.productId.toString(16),
    name: m.name,
    keys,
    width: keys.length ? 15 : 0,
    height: keys.length ? 5 : 0,
    source: keys.length ? 'team-mirae/openhhkb (CC0)' : 'Key positions unknown',
  };
}

function action(code: number, shortcut: number): KeyAction {
  if (shortcut) return { kind: 'raw', bytes: [code, shortcut], label: 'Shortcut' };
  if (code === 1 || code === 2) return { kind: 'layer', layer: 1, mode: 'momentary' };
  if (code >= 4 && code <= 0xe7 && ![0x66, 0x78, 0xaa, 0xc7, 0xd0].includes(code))
    return { kind: 'keyboard', usage: code, modifiers: 0 };
  return { kind: 'raw', bytes: [code] };
}

export function decodeLayer(
  layout: KeyboardLayout,
  layer: LayerId,
  map: Uint8Array,
  extra: Uint8Array,
): KeymapState {
  const slots: KeymapState['slots'] = {};
  for (const { slot } of layout.keys) slots[slot] = action(map[slot]!, extra[slot] ?? 0);
  return { slots, layer, provenance: 'device' };
}

export function encodeAction(next: KeyAction): number {
  if (
    next.kind !== 'keyboard' ||
    next.modifiers !== 0 ||
    !Number.isInteger(next.usage) ||
    action(next.usage, 0).kind !== 'keyboard'
  )
    throw new ProtocolError('Choose a plain keyboard key.');
  return next.usage;
}

export function encodeLayer(state: KeymapState, map: Uint8Array, extra: Uint8Array) {
  const result = map.slice();
  for (const [key, next] of Object.entries(state.slots)) {
    const slot = Number(key);
    if (!Number.isInteger(slot) || String(slot) !== key || slot < 1 || slot > 69)
      throw new ProtocolError('Invalid JIS key position.');
    const current = action(map[slot]!, extra[slot]!);
    // A full map can include opaque shortcuts and both kinds of Fn.
    if (
      next.kind === 'raw' &&
      current.kind === 'raw' &&
      next.bytes.length === current.bytes.length &&
      current.bytes.every((v, i) => next.bytes[i] === v)
    )
      continue;
    if (
      next.kind === 'layer' &&
      current.kind === 'layer' &&
      next.layer === current.layer &&
      next.mode === current.mode
    )
      continue;
    if (
      next.kind === 'keyboard' &&
      current.kind === 'keyboard' &&
      next.modifiers === 0 &&
      next.usage === current.usage
    )
      continue;
    if (slot === 13 || (state.layer === 'fn' && slot === 53) || extra[slot])
      throw new ProtocolError('This JIS key is locked or has a shortcut.');
    result[slot] = encodeAction(next);
  }
  return result;
}
