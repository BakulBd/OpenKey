import { capUsageName } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import { COLS, PAGES, ROWS } from './constants.js';
import { action, basic } from './codec.js';

export interface WuqueModel {
  vendorId: number;
  productId: number;
  model: string;
  board: number | null;
  ae64: boolean;
}

export const WUQUE_MODELS: WuqueModel[] = [
  { vendorId: 0x1ca6, productId: 0x1b10, model: 'BABAO60 HE', board: 0x001b0010, ae64: false },
  { vendorId: 0x36b5, productId: 0x75d4, model: 'BABAO80 HE', board: null, ae64: false },
  { vendorId: 0x1ca6, productId: 0x1b09, model: 'ZOOM TIGA HE', board: null, ae64: false },
  {
    vendorId: 0x1ca6,
    productId: 0x300d,
    model: 'Everglide AE64 Max',
    board: 0x0030000d,
    ae64: true,
  },
  {
    vendorId: 0x1ca6,
    productId: 0x300a,
    model: 'Everglide AE64 Pro',
    board: 0x0030000a,
    ae64: true,
  },
];

// Widths in quarter units indexed by sensor column. Zero marks a gap in the wiring.
const widths = [
  [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 8],
  [6, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 6],
  [7, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0, 9],
  [8, 0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  [5, 5, 5, 0, 0, 0, 25, 0, 0, 4, 4, 0, 4, 4, 4],
];

export function width(row: number, col: number) {
  return (widths[row - 1]?.[col] ?? 0) / 4;
}

export function channel(group: HidDeviceGroupInfo) {
  const { vendorId, productId } = group.identity;
  const model = WUQUE_MODELS.find((m) => m.vendorId === vendorId && m.productId === productId);
  const full = (reports: readonly { reportId: number; size: number }[]) =>
    reports.some((r) => r.reportId === 0 && r.size === 64);
  const iface = group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        (model?.ae64 ? c.usagePage === 0xffb0 : PAGES.includes(c.usagePage)) &&
        c.usage === 1 &&
        (i.sizesKnown === false || (full(c.inputReports) && full(c.outputReports))),
    ),
  );
  return model && iface ? { model, iface } : undefined;
}

function capLabel(code: number) {
  if (basic(code)) return capUsageName(7, code);
  const a = action(code);
  if (a.kind === 'special')
    return a.label?.startsWith('Fn') ? 'Fn' : (a.label ?? code.toString(16));
  return code.toString(16);
}

export function matrix(m: WuqueModel, codes: number[]): KeyboardLayout {
  return {
    id: 'wuque-' + m.productId.toString(16),
    name: m.model,
    width: m.ae64 ? 15 : COLS,
    height: m.ae64 ? widths.length : ROWS,
    source: m.ae64 ? 'AE64 sensor positions' : 'Active key matrix',
    keys: codes.flatMap((code, slot) => {
      const row = Math.floor(slot / COLS);
      const col = slot % COLS;
      const w = m.ae64 ? width(row, col) : Number(!!code);
      if (!w) return [];
      const x = m.ae64 ? widths[row - 1]!.slice(0, col).reduce((a, b) => a + b, 0) / 4 : col;
      return [
        {
          id: 'k' + slot,
          slot,
          usage: basic(code) ? code : 0,
          light: null,
          label: capLabel(code),
          x,
          y: m.ae64 ? row - 1 : row,
          w,
          h: 1,
        },
      ];
    }),
  };
}
