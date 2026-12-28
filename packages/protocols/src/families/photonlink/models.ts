import { ansiKeys } from '@openkey/devices';
import type { KeyboardLayout } from '@openkey/core';

export interface PhotonLinkModel {
  vendorId: number;
  productId: number;
  brand: string;
  model: string;
  rows: number;
  cols: number;
  /**
   * HID usages from the factory by row and column, as the maker's app lists them; 0 = no key there,
   * 257 = Fn. The Mac side is a list of its own in the keyboard.
   */
  matrix: { win: readonly (readonly number[])[]; mac: readonly (readonly number[])[] };
  /** Columns beside Space that have a light and no key. */
  spaceLights: readonly number[];
}

/** The app's number for Fn. */
export const FN = 257;

const TOP_ROWS = [
  [41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42],
  [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49],
  [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 0, 40],
  [225, 0, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 0, 229],
];

export const WIN60_SE: PhotonLinkModel = {
  vendorId: 0x38a6,
  productId: 0x291a,
  brand: 'AULA',
  model: 'WIN 60 SE',
  rows: 5,
  cols: 14,
  matrix: {
    win: [...TOP_ROWS, [224, 227, 226, 0, 0, 0, 44, 0, 0, 0, 230, 101, 228, FN]],
    mac: [...TOP_ROWS, [224, 226, 227, 0, 0, 0, 44, 0, 0, 0, 230, 101, 228, FN]],
  },
  spaceLights: [3, 4, 5, 7, 8, 9],
};

/**
 * WIN60 V2 (38A6:291B) and WIN60 V2 SE (38A6:2920) speak the same protocol, but the maker's app does
 * not say what their keys do from the factory. They are left out until an owner's report shows it.
 */
export const PHOTONLINK_MODELS: readonly PhotonLinkModel[] = [WIN60_SE];

export const photonLinkModel = (vendorId: number, productId: number): PhotonLinkModel | undefined =>
  PHOTONLINK_MODELS.find((m) => m.vendorId === vendorId && m.productId === productId);

/** OpenKey's number of a key: its place in the matrix, counted row by row. */
export const slotOf = (m: PhotonLinkModel, row: number, col: number): number => row * m.cols + col;
export const placeOf = (m: PhotonLinkModel, slot: number): [row: number, col: number] => [
  Math.floor(slot / m.cols),
  slot % m.cols,
];

export function photonLinkLayout(m: PhotonLinkModel): KeyboardLayout {
  const factory = m.matrix.win.flat();
  const keys = ansiKeys('60', 'fn').map(({ name, label, usage, x, y, w = 1, h = 1 }) => {
    const slot = factory.indexOf(usage || FN);
    return { id: name, label, usage, slot, light: slot < 0 ? null : slot, x, y, w, h };
  });
  return {
    id: `${m.brand}-${m.model}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: `${m.brand} ${m.model}`,
    width: 15,
    height: 5,
    keys,
    source: 'AULA’s own web driver (hub.aulacn.com): key places; standard 60% ANSI geometry',
  };
}
