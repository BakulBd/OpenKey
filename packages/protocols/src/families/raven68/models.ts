import { ProtocolError, capUsageName } from '@openkey/core';
import type { DeviceIdentity, KeyboardLayout } from '@openkey/core';
import { codeOf, keyUsage, tripleOf } from '../drunkdeer/keys.js';
import type { Raven68Session } from './session.js';
import { HE_SOURCE, heMemory, POSITIONS, ravenMemory, SOURCE } from './constants.js';

/** Firmware name before the build date. The date differs between production runs. */
export const FW_PREFIX = 'HALL_HS_USB_KB,';
export const FN = 0xf0ff01;
export const VENDOR_ID = 0x19f5;

/** Rows of [usage, width]. Usage 0 is the Fn key. */
type Row = [usage: number, width: number][];
const ones = (...usages: number[]): Row => usages.map((usage) => [usage, 1]);
const digits = ones(41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46);
const qwerty = ones(20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48);
const home = ones(4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52);
const letters = ones(29, 27, 6, 25, 5, 17, 16, 54, 55, 56);

/** 68 keys in five rows of 16 units. `side` is the column at the right edge, from the top. */
const rows68 = (...side: [number, number, number, number]): Row[] => [
  [...digits, [42, 2], [side[0], 1]],
  [[43, 1.5], ...qwerty, [49, 1.5], [side[1], 1]],
  [[57, 1.75], ...home, [40, 2.25], [side[2], 1]],
  [[225, 2.25], ...letters, [229, 1.75], [82, 1], [side[3], 1]],
  [[224, 1.25], [227, 1.25], [226, 1.25], [44, 6.25], ...ones(230, 0, 228, 80, 81, 79)],
];
const rows61: Row[] = [
  [...digits, [42, 2]],
  [[43, 1.5], ...qwerty, [49, 1.5]],
  [[57, 1.75], ...home, [40, 2.25]],
  [[225, 2.25], ...letters, [229, 2.75]],
  [
    [224, 1.25],
    [227, 1.25],
    [226, 1.25],
    [44, 6.25],
    [230, 1.25],
    [101, 1.25],
    [228, 1.25],
    [0, 1.25],
  ],
];

/** The maker's driver lists these three. The source project tried the first on a real keyboard. */
export const MODELS = [
  {
    memory: ravenMemory,
    source: SOURCE,
    productId: 0xfe20,
    id: 'raven68',
    name: 'G-COME Raven68 HE',
    rows: rows68(53, 76, 75, 78),
  },
  {
    memory: ravenMemory,
    source: SOURCE,
    productId: 0xfed0,
    id: 'raven61',
    name: 'G-COME Raven61 HE',
    rows: rows61,
  },
  {
    memory: ravenMemory,
    source: SOURCE,
    productId: 0xfeb1,
    id: 'abt68',
    name: 'ABT68',
    rows: rows68(76, 75, 78, 77),
  },
] as const;

const rows30: Row[] = [
  digits.slice(0, 7),
  [[43, 1.5], ...qwerty.slice(0, 5)],
  [[57, 1.75], ...home.slice(0, 5)],
  [[225, 2.25], ...letters.slice(0, 5)],
  [
    [224, 1.25],
    [0, 1.25],
    [226, 1.25],
    [44, 3.5],
  ],
];
const he = { memory: heMemory, source: HE_SOURCE, rows: rows30 };
export const HE30_MODELS = [
  { ...he, productId: 0xfd50, id: 'zuoya-he30', name: 'Zuoya HE30' },
  { ...he, productId: 0xfb27, id: 'epomaker-he30', name: 'EPOMAKER HE30' },
  { ...he, productId: 0xfb4c, id: 'epomaker-he30-fb4c', name: 'EPOMAKER HE30' },
] as const;
export const allModels = [...MODELS, ...HE30_MODELS];
export type RavenModel = (typeof allModels)[number];

export const modelOf = (identity: DeviceIdentity): RavenModel | undefined =>
  identity.vendorId === VENDOR_ID
    ? allModels.find((m) => m.productId === identity.productId)
    : undefined;

/**
 * Reads the firmware name and the factory key table. The table names the matrix place of every key,
 * so the picture is fixed and the places come from the keyboard. Places without a key (the real
 * Raven68 HE has one, for a key that only other boards have) are left alone.
 */
export async function identify(s: Raven68Session, model: RavenModel) {
  const firmware = new TextDecoder().decode(await s.read('firmware')).split('\0')[0]!;
  if (!firmware.startsWith(FW_PREFIX)) throw new ProtocolError('Unknown Raven68 firmware.');
  await s.active();
  const base = await s.read('factory');
  const places = new Map<number, number>();
  for (let slot = 0; slot < POSITIONS; slot++) {
    const t = tripleOf(base, slot);
    if (codeOf(t) === 0xffffff && model.memory === ravenMemory) break;
    const usage = codeOf(t) === FN ? 0 : keyUsage(t);
    if (usage !== null && !places.has(usage)) places.set(usage, slot);
  }
  const layout: KeyboardLayout = {
    id: model.id,
    name: model.name,
    width: Math.max(...model.rows.map((row) => row.reduce((sum, [, w]) => sum + w, 0))),
    height: model.rows.length,
    keys: [],
    source: model.source,
  };
  const usages = new Map<number, number>();
  model.rows.forEach((row, y) => {
    let x = 0;
    for (const [usage, w] of row) {
      const slot = places.get(usage);
      if (slot === undefined) throw new ProtocolError(`Unexpected ${model.name} key table.`);
      usages.set(slot, usage);
      const label = usage ? capUsageName(7, usage) : 'Fn';
      layout.keys.push({ id: String(slot), slot, light: slot, usage, label, x, y, w, h: 1 });
      x += w;
    }
  });
  return { model, firmware, layout, base, usages };
}
