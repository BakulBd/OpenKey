import { usageName } from '@openkey/core';
import type { PhysicalKey } from '@openkey/core';
import type { ViaProfile } from '@openkey/devices/catalog';
import { knob, type ViaDefinition } from './definition.js';
import type { ViaSession } from './session.js';
import actions from './board-actions.json' with { type: 'json' };
import layouts from './board-layouts.json' with { type: 'json' };
import effects from './board-effects.json' with { type: 'json' };

type Position = [slot: number, legend: number | string, x: number, y: number, w: number, h: number];

export function positions(profile: ViaProfile): Position[] {
  return layouts[profile.layout] as Position[];
}

function legendFor(code: number | string): string {
  if (typeof code === 'string') return code;
  const short: Record<number, string> = {
    41: 'Esc',
    42: 'Bksp',
    57: 'Caps',
    70: 'PrtSc',
    71: 'ScrLk',
    72: 'Pause',
    73: 'Ins',
    75: 'PgUp',
    76: 'Del',
    78: 'PgDn',
    79: '→',
    80: '←',
    81: '↓',
    82: '↑',
    83: 'Num',
  };
  return short[code] ?? usageName(7, code).replace(/^(Left |Right |KP )/, '');
}

/** Cross-check the stride on populated rows and on another layer. A custom build
 * can reuse the USB ID with different dimensions. Never assume factory keycodes. */
export async function loadBoard(profile: ViaProfile, s: ViaSession) {
  const { rows, cols, encoderSlot } = profile;
  const positionsForBoard = positions(profile);
  for (const [layer, usage] of [
    [0, 4],
    [Math.max(1, profile.layers.indexOf('Windows')), 44],
  ] as const) {
    const [slot] = positionsForBoard.find(([, code]) => code === usage)!;
    const code = await s.getKeycode(layer, Math.floor(slot / cols), slot % cols);
    const offset = (layer * rows * cols + slot) * 2;
    const bytes = await s.readKeymapBuffer(offset, 2);
    if (code !== ((bytes[0]! << 8) | bytes[1]!)) return null;
  }
  const encoder =
    encoderSlot !== null &&
    (await s.getEncoder(0, 0, false)) !== null &&
    (await s.getEncoder(0, 0, true)) !== null;
  return buildBoard(profile, encoder);
}

/** Launcher uses the same physical positions as VIA, without a dynamic keymap. */
export function buildBoard(profile: ViaProfile, encoder = false) {
  const { name, vendorId, productId, rows, cols, encoderSlot } = profile;
  const keys = positions(profile).flatMap(([slot, code, x, y, w, h]): PhysicalKey[] => {
    const row = Math.floor(slot / cols),
      col = slot % cols;
    if (encoder && encoderSlot === slot) return knob(0, rows, cols, x, y, w, h, { row, col });
    return [
      {
        id: 'r' + row + 'c' + col,
        slot,
        usage: typeof code === 'number' ? code : 0,
        label: legendFor(code),
        x,
        y,
        w,
        h,
        light: null,
      },
    ];
  });
  const definition: ViaDefinition = {
    name,
    vendorId,
    productId,
    rows,
    cols,
    format: 'builtin',
    encoders: encoder ? 1 : 0,
    layout: {
      id: 'via-' + profile.id,
      name,
      keys,
      width: Math.max(...keys.map((k) => k.x + k.w)),
      height: Math.max(...keys.map((k) => k.y + k.h)),
      source: profile.brand + ' QMK and VIA · ANSI RGB · ' + profile.id,
    },
  };
  const vendorKeys = Object.entries(actions[profile.actions]!).map(([offset, label]) => ({
    code: 0x7e00 + Number(offset),
    label,
  }));
  return { definition, effects: effects[profile.effects]!, vendorKeys };
}
