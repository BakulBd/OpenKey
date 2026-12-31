import { modifierBitForUsage } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import { getLayout } from '@openkey/devices';
import { DAREU_COOL68_VID } from './constants.js';
import { identityHex } from './codec.js';

export interface ByTechV3Model {
  brand: string;
  model: string;
  vendorId: number;
  productId: number;
  /** Known 6-byte UUIDs returned by `GET_INFO (82 01)`, lowercase space-separated hex. */
  uuids: readonly string[];
  layoutId: string;
  source: string;
  /** Also offers 125, 250 and 500 Hz. */
  slowRates?: boolean;
  /** Leaves USB for a moment after every change of the polling rate, without answering it. */
  rateRestarts?: boolean;
  /** Has a light strip of its own beside the keys. */
  sideLight?: boolean;
}

const SOURCE = 'Official Dareu magnetic web driver (driver.dareu.com/magnetic, ARM32_HID_68)';

export const BY_TECH_V3_MODELS: readonly ByTechV3Model[] = [
  {
    brand: 'Dareu',
    model: 'COOL 68',
    vendorId: DAREU_COOL68_VID,
    productId: 0x1083,
    uuids: ['11 00 00 00 00 1d', '11 00 00 00 00 5a'],
    layoutId: 'dareu-cool68',
    source: SOURCE,
  },
  {
    brand: 'Dareu',
    model: 'COOL 68 Series',
    vendorId: DAREU_COOL68_VID,
    productId: 0x10e1,
    uuids: ['11 00 00 00 00 5a'],
    layoutId: 'dareu-cool68',
    source: SOURCE,
  },
  {
    brand: 'RK',
    model: 'C60 / C61 HE',
    vendorId: DAREU_COOL68_VID,
    productId: 0x1058,
    uuids: ['11 00 00 00 00 01'],
    layoutId: 'rk-c60',
    source: 'BY Tech v3 web driver (kb_by_v3_wired / ARM32_HID_61)',
  },
  {
    brand: 'RK',
    model: 'C60 / C61 HE (rev2)',
    vendorId: DAREU_COOL68_VID,
    productId: 0x1042,
    uuids: ['11 00 00 00 00 08'],
    layoutId: 'rk-c60',
    source: 'BY Tech v3 web driver (kb_by_v3_wired / ARM32_HID_61)',
  },
  {
    brand: 'RK',
    model: 'C60 / C61 HE (PixArt USB)',
    vendorId: 0x093a,
    productId: 0x522c,
    uuids: ['11 00 00 00 00 01'],
    layoutId: 'rk-c60',
    source: 'BY Tech v3 web driver (kb_by_v3_wired / ARM32_HID_61)',
  },
  {
    brand: 'AULA',
    model: 'HERO 68 HE',
    vendorId: DAREU_COOL68_VID,
    productId: 0x103e,
    uuids: ['12 00 00 00 00 10'],
    layoutId: 'dareu-cool68',
    source: 'OpenMouse’s AULA HERO 68 notes and the AULA HERO web configurator’s key table',
    slowRates: true,
    rateRestarts: true,
    sideLight: true,
  },
];

export function modelByUsbId(vendorId: number, productId: number): ByTechV3Model | undefined {
  return BY_TECH_V3_MODELS.find((m) => m.vendorId === vendorId && m.productId === productId);
}

export function modelFor(
  uuid: Uint8Array,
  vendorId: number,
  productId: number,
): ByTechV3Model | undefined {
  const hex = identityHex(uuid);
  return (
    BY_TECH_V3_MODELS.find(
      (m) => m.vendorId === vendorId && m.productId === productId && m.uuids.includes(hex),
    ) ??
    BY_TECH_V3_MODELS.find((m) => m.uuids.includes(hex)) ??
    modelByUsbId(vendorId, productId)
  );
}

/** Factory 32-bit keycodes per slot (0..N-1) derived from a layout's default HID usages. */
export function factoryCodesForLayout(layout: KeyboardLayout): Map<number, number> {
  const map = new Map<number, number>();
  for (const k of layout.keys) {
    if (k.slot < 0) continue;
    if (k.label === 'Fn') {
      map.set(k.slot, 0x0d000000);
      continue;
    }
    if (k.usage === null) continue;
    const mod = modifierBitForUsage(k.usage);
    map.set(k.slot, mod !== undefined ? (mod << 16) >>> 0 : k.usage & 0xff);
  }
  return map;
}

/** Firmware position ID (`k.light`) for each layout slot, and its reverse map. */
export function layoutPositionMaps(layout: KeyboardLayout): {
  slotToPos: Map<number, number>;
  posToSlot: Map<number, number>;
  positions: number[];
} {
  const slotToPos = new Map<number, number>();
  const posToSlot = new Map<number, number>();
  const positions: number[] = [];
  for (const k of layout.keys) {
    if (k.slot < 0 || k.light === null) continue;
    slotToPos.set(k.slot, k.light);
    posToSlot.set(k.light, k.slot);
    positions.push(k.light);
  }
  return { slotToPos, posToSlot, positions };
}

export function cool68Layout(): KeyboardLayout {
  return getLayout('dareu-cool68');
}

export function layoutForModel(model: ByTechV3Model | null): KeyboardLayout {
  return getLayout(model?.layoutId ?? 'dareu-cool68');
}
