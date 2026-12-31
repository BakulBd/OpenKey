import { capUsageName } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import { COLS, MAIN_AREA, PAGES, REPORT_BYTES, SIDE_AREA, SIDE_MODES } from './constants.js';
import { XSYD_IDS } from './ids.js';
import { decodeEntry, isKey } from './keys.js';

/** Keyboards whose name is known from an owner; the others show the name they give over USB. */
const NAMED: readonly { vendorId: number; productId: number; name: string }[] = [
  { vendorId: 0x1ca6, productId: 0x5407, name: 'AJAZZ AK680 V3' },
];
export const AK680_V3 = NAMED[0]!;

export const isXsyd = ({ vendorId, productId }: HidDeviceGroupInfo['identity']): boolean =>
  !!XSYD_IDS.get(vendorId)?.includes(productId);

export function modelName(id: HidDeviceGroupInfo['identity']): string {
  const known = NAMED.find((m) => m.vendorId === id.vendorId && m.productId === id.productId);
  return known?.name ?? (id.productName?.trim() || 'Keyboard with magnetic switches');
}

/**
 * Whether `r`, the answer to `LIGHT_AREAS`, describes the side light OpenKey knows: how many areas,
 * then number, effects, rows and columns of each. Only the AK680 V3 is known to have it (issue #32).
 */
export function hasSideLight(
  { vendorId, productId }: HidDeviceGroupInfo['identity'],
  r: Uint8Array,
): boolean {
  if (vendorId !== AK680_V3.vendorId || productId !== AK680_V3.productId) return false;
  const [count, main, modes, rows, cols, side, sideModes, sideRows, sideCols] = r.subarray(3, 12);
  return (
    count === 2 &&
    main === MAIN_AREA &&
    side === SIDE_AREA &&
    sideModes === SIDE_MODES &&
    // 0 and 255 are what empty memory reads as.
    [modes, rows, cols, sideRows, sideCols].every((n) => n! > 0 && n! < 0xff)
  );
}

export function findXsydChannel(group: HidDeviceGroupInfo) {
  if (!isXsyd(group.identity)) return undefined;
  const full = (reports: readonly { reportId: number; size: number }[]) =>
    reports.some((r) => r.reportId === 0 && r.size === REPORT_BYTES);
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        PAGES.includes(c.usagePage) &&
        c.usage === 1 &&
        (i.sizesKnown === false || (full(c.inputReports) && full(c.outputReports))),
    ),
  );
}

/** Where a key is drawn, as the keyboard says it: place in quarters of a key and a number for size. */
export interface Shape {
  row: number;
  col: number;
  size: number;
}
export const shapeOf = (word: number): Shape => ({
  row: (word >> 11) / 4,
  col: ((word >> 4) & 0x7f) / 4,
  size: word & 15,
});
export const Size = { NONE: 0, SPACE: 9, TALL: 10, ISO_ENTER: 11, KNOB: 12 } as const;
/** Widths by size number; numbers from 12 on are knobs and screens. */
const WIDTHS = [0, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 6.25, 1, 1.25];
const SPACE = 0x2c;

const caption = (code: number): string => {
  if (isKey(code)) return capUsageName(0x07, code);
  const a = decodeEntry({ code });
  if (a.kind !== 'special') return '';
  return /^Fn/.test(a.label ?? '') ? 'Fn' : (a.label ?? '');
};

/**
 * The keyboard as it describes itself. `codes` are the factory keys of the normal layer. Without
 * shapes the keys are drawn in the grid of the matrix.
 */
export function xsydLayout(
  id: string,
  name: string,
  shapes: readonly Shape[] | null,
  codes: readonly number[],
): KeyboardLayout {
  const extras: NonNullable<KeyboardLayout['extras']> = [];
  const keys: PhysicalKey[] = [];
  codes.forEach((code, slot) => {
    const grid = { row: Math.floor(slot / COLS), col: slot % COLS, size: code ? 1 : 0 };
    const { row, col, size } = shapes?.[slot] ?? grid;
    if (size >= Size.KNOB) {
      const wide = size === Size.KNOB ? 1 : 2;
      const kind = size === Size.KNOB ? 'knob' : 'screen';
      extras.push({ id: `${kind}${slot}`, kind, x: col, y: row, w: wide, h: 1 });
      return;
    }
    // A Space with three lights has no size of its own.
    const bare = size === Size.NONE && code === SPACE;
    const w = bare ? 5 : WIDTHS[size]!;
    if (!w) return;
    keys.push({
      id: `k${slot}`,
      slot,
      light: slot,
      usage: isKey(code) ? code : 0,
      label: caption(code),
      x: size === Size.ISO_ENTER ? col + 0.25 : col,
      y: row,
      w,
      h: size === Size.TALL || size === Size.ISO_ENTER ? 2 : 1,
    });
  });
  const all = [...keys, ...extras];
  const left = Math.min(...all.map((k) => k.x));
  // A row of the matrix without keys still counts in the places below it.
  const rows = [...new Set(all.map((k) => Math.floor(k.y)))].sort((a, b) => a - b);
  let spare = rows[0] ?? 0;
  const lift = new Map(
    rows.map((row, i) => {
      if (i && row - rows[i - 1]! > 1) spare += row - rows[i - 1]! - 1;
      return [row, spare];
    }),
  );
  for (const k of all) {
    k.x -= left;
    k.y -= lift.get(Math.floor(k.y))!;
  }
  return {
    id,
    name,
    width: Math.max(...all.map((k) => k.x + k.w)),
    height: Math.max(...all.map((k) => k.y + k.h)),
    keys,
    ...(extras.length ? { extras } : {}),
    source: shapes ? 'Read from the keyboard' : 'Key matrix read from the keyboard',
  };
}
