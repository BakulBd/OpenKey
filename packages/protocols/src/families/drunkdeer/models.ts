import type { KeyBrand } from './keys.js';

/** Firmware numbers are read as they are printed, so 102 comes before 113. */
export interface DrunkDeerModel {
  brand: KeyBrand;
  vendorId: number;
  productId: number;
  model: string;
  /** Name of the key drawing. */
  drawing: string;
  /** Layer of the factory table that holds the Windows key map the drawing is matched with. */
  matrixLayer: number;
  /** Lights that take one colour, and where their block starts in the settings. */
  zones?: { id: string; name: string; at: number }[];
  /** Up to this firmware the active profile comes 8 bytes later and switch entries carry no mark. */
  oldUntil?: number;
  /** `block`: sleep times have bytes of their own; `none`: no sleep setting. */
  sleep?: 'block' | 'none';
  /** The sleep time can be set from this firmware on. */
  sleepFrom?: number;
  /** From this firmware on the keyboard repeats a macro as often as the key says. */
  repeatFrom?: number;
  /** Where an owner confirmed key changes and lighting on this model. */
  ownerTest?: string;
}

/** Owner test of the A75 Pro, OpenKey issue #25 (2026-12-28). */
export const A75_PRO_OWNER_TEST =
  'fixtures/verification/drunkdeer-a75-pro-owner-test-issue25-hw.json';

const DRUNKDEER = 'DrunkDeer' as const;
const NUPHY = 'NuPhy' as const;
export const VENDOR = 0x19f5;

const LOGO = { id: 'logo', name: 'Logo', at: 24 };
const SIDE = { id: 'side', name: 'Side lights', at: 32 };
const NUPHY_SIDE = { id: 'side', name: 'Side lights', at: 24 };
const NUPHY_STRIP = { id: 'strip', name: 'Light strip', at: 35 };

const dd = (
  productId: number,
  model: string,
  drawing: string,
  more: Partial<DrunkDeerModel> = {},
) =>
  ({
    brand: DRUNKDEER,
    vendorId: VENDOR,
    productId,
    model,
    drawing,
    matrixLayer: 0,
    sleep: 'none',
    ...more,
  }) satisfies DrunkDeerModel;
const np = (
  productId: number,
  model: string,
  drawing: string,
  more: Partial<DrunkDeerModel> = {},
) =>
  ({
    brand: NUPHY,
    vendorId: VENDOR,
    productId,
    model,
    drawing,
    matrixLayer: 4,
    ...more,
  }) satisfies DrunkDeerModel;

/**
 * Keyboards with magnetic switches that speak this protocol: DrunkDeer's 19F5 series and NuPhy's HE
 * series run the same firmware family (both makers' web apps list these numbers).
 *
 * The keyboards show up under other numbers while they wait for new firmware (DrunkDeer AF12, AF16,
 * AF26, AF3A, AF3C, AF49). Those are left out on purpose: nothing may be sent to them.
 */
export const DRUNKDEER_MODELS: readonly DrunkDeerModel[] = [
  dd(0xfb3e, 'A75 Ultra', 'a75'),
  dd(0xfb5e, 'A75 Master', 'a75-master'),
  dd(0xfb5c, 'A75 Pro', 'a75', { ownerTest: A75_PRO_OWNER_TEST }),
  dd(0xfb63, 'A75 Pro (second version)', 'a75'),
  dd(0xfb7b, 'A75 Air', 'a75-air', { zones: [LOGO, SIDE] }),
  dd(0xfb50, 'X60 Future', 'x60-future', { zones: [LOGO, SIDE] }),
  dd(0xfb42, 'X60 HE', 'x60-he'),
  np(0xfee0, 'Air60 HE', 'Air60HE', {
    zones: [NUPHY_SIDE],
    oldUntil: 109,
    sleepFrom: 113,
    repeatFrom: 115,
  }),
  np(0x6120, 'Air75 HE', 'Air75HE', { zones: [NUPHY_SIDE], sleepFrom: 105, repeatFrom: 108 }),
  np(0xfe70, 'Field75 HE', 'Field75HE', {
    zones: [NUPHY_SIDE],
    oldUntil: 205,
    sleepFrom: 206,
    repeatFrom: 208,
  }),
  np(0x6132, 'Field75 HE V2', 'Field75HEV2', { zones: [NUPHY_SIDE], repeatFrom: 0 }),
  np(0x6112, 'Halo65 HE', 'Halo65HE', {
    matrixLayer: 0,
    zones: [NUPHY_SIDE, NUPHY_STRIP],
    oldUntil: 113,
    sleepFrom: 115,
    repeatFrom: 117,
  }),
  np(0x6113, 'Halo65 HE Pro', 'Halo65HE', { repeatFrom: 0 }),
  np(0x6130, 'BH65 HE', 'BH65HE', { zones: [NUPHY_STRIP, NUPHY_SIDE], repeatFrom: 104 }),
  np(0x6100, 'Gem80 HE', 'Gem80HE', { zones: [NUPHY_SIDE] }),
  np(0xa011, 'WH80', 'WH80', {
    matrixLayer: 0,
    zones: [{ ...NUPHY_SIDE, name: 'Front light' }],
    sleep: 'block',
    repeatFrom: 0,
  }),
  np(0x6131, 'Type 2nd', 'Type2nd', { sleep: 'none', repeatFrom: 0 }),
];

export const drunkDeerModel = (vendorId: number, productId: number): DrunkDeerModel | undefined =>
  DRUNKDEER_MODELS.find((m) => m.vendorId === vendorId && m.productId === productId);

/** Numbers of the same keyboards while they wait for new firmware. */
export const UPDATE_MODE_IDS: readonly number[] = [0xaf12, 0xaf16, 0xaf26, 0xaf3a, 0xaf3c, 0xaf49];
export const isUpdateMode = (vendorId: number, productId: number): boolean =>
  vendorId === VENDOR && UPDATE_MODE_IDS.includes(productId);
