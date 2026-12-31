import ajazzWeb from './ajazz-web.json' with { type: 'json' };
import makerApp from './maker-app.json' with { type: 'json' };
import { ENDORFY_BOARDS } from './endorfy-boards.js';
import { SONIX_BOARDS } from './sonix-boards.js';
import { VIA_PROFILES } from './via-profiles.js';
export { VIA_PROFILES, viaProfileFor, type ViaProfile } from './via-profiles.js';

/**
 * Every keyboard identity found in official software or credible public research, used to name a
 * device and to build the compatibility center. Detection never relies on this table to pick a
 * protocol; descriptors and the device's own answers do that.
 *
 * `status` is OpenKey's own verification state, never the vendor's claim:
 * - verified: reads and writes verified on hardware by OpenKey.
 * - experimental: an OpenKey adapter exists and part of it is verified on hardware.
 * - community: an adapter exists, built from official or community sources, untested by OpenKey.
 * - research: identified only; protocol research needed.
 * - unsupported: evidence shows configuration is not possible on this link.
 */
export type CatalogStatus = 'verified' | 'experimental' | 'community' | 'research' | 'unsupported';

/** Physical hardware facts (true = present; undefined = not established). */
export interface CatalogHardware {
  rgb?: boolean;
  perKeyRgb?: boolean;
  tft?: boolean;
  encoder?: boolean;
  hallEffect?: boolean;
}

export interface CatalogEntry {
  brand: string;
  vendorId: number;
  productId: number;
  /** USB product string when the PID is shared between models. */
  productName?: string;
  model: string;
  link: 'usb' | '2.4ghz' | 'bluetooth';
  mcu: string;
  family: string;
  status: CatalogStatus;
  hardware: CatalogHardware;
  /** Device definition in devices/*.json, when one exists. */
  definition?: string;
  evidence: string;
}

/**
 * Dareu keyboards using the TG / HS 64-byte feature-report protocol (`VID 0x260D`),
 * from Dareu's official All-in-One WEB driver (`dr.dareu.com/products/<PID>/<PID>.json`).
 * Columns: [productId, model, hallEffect, fwType (0 = TG, 1 = HS report 10, 6 = TG RT)].
 */
const DAREU_TG: readonly [number, string, boolean, 0 | 1 | 6][] = [
  [0x0101, 'EK75', false, 0],
  [0x0103, 'CK87 MAX', true, 6],
  [0x0105, 'EK87RT WP', true, 6],
  [0x0106, 'EK108 RT', true, 6],
  [0x0107, 'EK75 RT', true, 6],
  [0x0113, 'VICTOR HE', true, 6],
  [0x0115, 'EK75 RT', true, 6],
  [0x0117, 'COOL 60 / EK60 HE', true, 6],
  [0x0119, 'COOL 60 / EK60 HE', true, 6],
  [0x0123, 'COOL 60 / EK60 HE', true, 6],
  [0x0124, 'CK75 PRO', true, 6],
  [0x0126, 'Yingren 68 HE', true, 6],
  [0x0127, 'COOL 60 / EK60 HE', true, 6],
  [0x0129, 'CK75', true, 6],
  [0x0131, 'EK75 RT', true, 6],
  [0x0132, 'EK75 RT', true, 6],
  [0x0136, 'A98 RT', true, 6],
  [0x0139, 'CK100', true, 6],
  [0x0140, 'CK98 MAX', true, 6],
  [0x0150, 'EK81 MAX', false, 0],
  [0x0152, 'CK75 PRO', true, 6],
  [0x0161, 'COOL 98', false, 0],
  [0x0163, 'DK108 PRO', false, 0],
  [0x0164, 'CK100', true, 6],
  [0x0165, 'CK98 MAX', true, 6],
  [0x0166, 'CK98 Ultra', true, 6],
  [0x0167, 'DK87 PRO', false, 0],
  [0x0169, 'CK87 MAX', true, 6],
  [0x0170, 'EK815 MAX', false, 0],
  [0x0174, 'CK75 PRO', true, 6],
  [0x0175, 'A68', true, 6],
  [0x0178, 'FK98', false, 0],
  [0x0179, 'EK108 RT', true, 6],
  [0x0180, 'EK87RT WP', true, 6],
  [0x0187, 'CK75 PRO', true, 6],
  [0x0188, 'Lieguang 75', true, 6],
  [0x0191, 'COOL 98 HE', true, 6],
  [0x0192, 'CK75 PRO', true, 6],
  [0x0193, 'CK75', true, 6],
  [0x0194, 'CK98 Ultra', true, 6],
  [0x0195, 'CK98 Ultra', true, 6],
  [0x0196, 'CK98 Ultra', true, 6],
  [0x0198, 'COOL 60 / EK60 HE', true, 6],
  [0x0199, 'COOL 60 / EK60 HE', true, 6],
  [0x0201, 'CK75', true, 6],
  [0x0202, 'FLEX 75', false, 0],
  [0x0205, 'CK100', true, 6],
  [0x0206, 'A104 PRO 8K V2', false, 0],
  [0x0208, 'CK98 MAX', true, 6],
  [0x0209, 'CK98 Ultra', true, 6],
  [0x0210, 'FLEX 87', false, 1],
  [0x0214, 'COOL 60 / EK60 HE', true, 6],
  [0x0216, 'CK98 Ultra', true, 6],
  [0x0223, 'CK75', true, 6],
  [0x0224, 'CK100', true, 6],
  [0x0229, 'COOL 60 / EK60 HE', true, 6],
  [0x0230, 'CK75', true, 6],
  [0x0232, 'CK75', true, 6],
  [0x0233, 'Flex 98', false, 1],
  [0x0234, 'FLEX 75 HE', true, 6],
  [0x0236, 'Yingren 75 HE', true, 6],
  [0x0237, 'EK87RT WP', true, 6],
  [0x0238, 'EK108 RT', true, 6],
  [0x0239, 'Lieguang 75', true, 6],
  [0x0241, 'CK87 MAX', true, 6],
  [0x0244, 'Bingren 75 HE', true, 6],
  [0x0246, 'Fengren 75 HE', true, 6],
  [0x0249, 'CK75', true, 6],
  [0x0252, 'CK108 HE', true, 6],
  [0x0253, 'CK87 MAX', true, 6],
  [0x0261, 'FLEX 75 HE', true, 6],
];

const CORSAIR_CUE: readonly [number, string][] = [
  [0x1b13, 'K70 RGB'],
  [0x1b33, 'K70 LUX RGB'],
  [0x1b36, 'K70 LUX'],
  [0x1b38, 'K70 RGB Rapidfire'],
  [0x1b49, 'K70 RGB MK.2'],
  [0x1b6b, 'K70 RGB MK.2 SE'],
  [0x1b55, 'K70 RGB MK.2 Low Profile'],
  [0x1bc6, 'K70 RGB PRO Optomechanical'],
  [0x1b11, 'K95 RGB'],
  [0x1b2d, 'K95 RGB Platinum'],
  [0x1b82, 'K95 RGB Platinum SE'],
  [0x1b17, 'K65 RGB'],
  [0x1b37, 'K65 LUX RGB'],
  [0x1b39, 'K65 RGB Rapidfire'],
  [0x1b4f, 'K68 RGB'],
  [0x1b3f, 'K68 Red'],
  [0x1ba5, 'K68 Red Shadow'],
  [0x1b20, 'Strafe RGB'],
  [0x1b44, 'Strafe Red'],
  [0x1b48, 'Strafe RGB MK.2'],
  [0x1b3d, 'K55 RGB'],
];

const CORSAIR_BRAGI: readonly [number, string][] = [
  [0x1b7c, 'K100 RGB Optical'],
  [0x1bc5, 'K100 RGB Optical V2'],
  [0x1b7d, 'K100 MX Red'],
  [0x1bc4, 'K70 RGB PRO'],
  [0x1bb3, 'K70 RGB PRO V2'],
  [0x1bd4, 'K70 PRO OPX White'],
  [0x1bfd, 'K70 Core RGB'],
  [0x2b01, 'K70 Core RGB TKL'],
  [0x1b73, 'K70 RGB TKL'],
  [0x1bb9, 'K70 RGB TKL Champion Series'],
  [0x1bb6, 'K70 PRO MINI WIRELESS Black'],
  [0x1bd3, 'K70 PRO MINI WIRELESS White'],
  [0x1b89, 'K95 RGB Platinum XT'],
  [0x1baf, 'K65 RGB Mini'],
  [0x1ba0, 'K60 RGB PRO'],
  [0x1b8d, 'K60 RGB PRO SE'],
  [0x1bad, 'K60 RGB PRO Low Profile'],
  [0x1bc7, 'K60 RGB PRO TKL Black'],
  [0x1bed, 'K60 RGB PRO TKL White'],
  [0x1ba4, 'K55 RGB PRO'],
  [0x1b6e, 'K57 RGB (Wired)'],
];

const ASUS_ROG: readonly [number, string, 'usb' | '2.4ghz', boolean][] = [
  [0x1a83, 'ROG Azoth (USB)', 'usb', true],
  [0x1a85, 'ROG Azoth (2.4 GHz)', '2.4ghz', true],
  [0x193c, 'ROG Falchion (Wired)', 'usb', true],
  [0x193e, 'ROG Falchion (Wireless)', '2.4ghz', true],
  [0x18f8, 'ROG Strix Scope', 'usb', true],
  [0x190c, 'ROG Strix Scope TKL', 'usb', true],
  [0x1954, 'ROG Strix Scope TKL PNK LTD', 'usb', true],
  [0x19d0, 'ROG Strix Scope NX TKL Moonlight White', 'usb', true],
  [0x1951, 'ROG Strix Scope RX', 'usb', true],
  [0x1b12, 'ROG Strix Scope RX EVA-02', 'usb', true],
  [0x1a05, 'ROG Strix Scope RX TKL Deluxe', 'usb', true],
  [0x19f6, 'ROG Strix Scope NX Wireless Deluxe (USB)', 'usb', true],
  [0x19f8, 'ROG Strix Scope NX Wireless Deluxe (2.4 GHz)', '2.4ghz', true],
  [0x1ab3, 'ROG Strix Scope II', 'usb', true],
  [0x1ab5, 'ROG Strix Scope II RX', 'usb', true],
  [0x1aae, 'ROG Strix Scope II 96 Wireless', 'usb', true],
  [0x1b78, 'ROG Strix Scope II 96 RX Wireless', 'usb', true],
  [0x1875, 'ROG Strix Flare', 'usb', true],
  [0x18cf, 'ROG Strix Flare PNK LTD', 'usb', true],
  [0x18af, 'ROG Strix Flare CoD BO4', 'usb', true],
  [0x19fe, 'ROG Strix Flare II', 'usb', true],
  [0x19fc, 'ROG Strix Flare II Animate', 'usb', true],
  [0x184d, 'ROG Claymore', 'usb', true],
  [0x1945, 'TUF Gaming K1', 'usb', false],
  [0x194b, 'TUF Gaming K3', 'usb', true],
  [0x1b30, 'TUF Gaming K3 Gen II', 'usb', true],
  [0x1c5e, 'TUF Gaming K3 Gen II Miku Edition', 'usb', true],
  [0x1899, 'TUF Gaming K5', 'usb', false],
  [0x18aa, 'TUF Gaming K7', 'usb', true],
];

/**
 * DrunkDeer's 19F5 series. While they wait for new firmware these keyboards have other numbers (AF12,
 * AF16, AF26, AF3A, AF3C, AF49): those are left out, because nothing may be sent to them.
 */
const DRUNKDEER: readonly [number, string][] = [
  [0xfb3e, 'A75 Ultra'],
  [0xfb5e, 'A75 Master'],
  [0xfb5c, 'A75 Pro'],
  [0xfb63, 'A75 Pro (second version)'],
  [0xfb7b, 'A75 Air'],
  [0xfb50, 'X60 Future'],
  [0xfb42, 'X60 HE'],
];

/** DrunkDeer's first keyboards. Models share numbers; the keyboard's own answer tells them apart. */
const DRUNKDEER_CLASSIC: readonly [number, number, string][] = [
  [0x352d, 0x2382, 'A75'],
  [0x352d, 0x2383, 'A75 / A75 ISO'],
  [0x352d, 0x2384, 'G65'],
  [0x352d, 0x2386, 'G60'],
  [0x352d, 0x2387, 'A75 Pro (first series)'],
  [0x352d, 0x238f, 'G75'],
  [0x352d, 0x2390, 'A75 Ultra (first series)'],
  [0x352d, 0x2391, 'G60 / G65'],
  [0x352d, 0x2394, 'A75 / G75 series'],
  [0x352d, 0x23b3, 'A75 / G75 series (23B3)'],
  [0x352d, 0x23b4, 'A75 / G75 series (23B4)'],
  [0x352d, 0x23b5, 'A75 / G75 series (23B5)'],
  [0x352d, 0x23b6, 'A75 / G75 series (23B6)'],
  [0x1a81, 0x2094, 'first series'],
];

/** NuPhy keyboards with magnetic switches: the same firmware family as DrunkDeer's 19F5 series. */
const NUPHY_HE: readonly [number, string][] = [
  [0xfe70, 'Field75 HE'],
  [0x6132, 'Field75 HE V2'],
  [0xfee0, 'Air60 HE'],
  [0x6120, 'Air75 HE'],
  [0x6112, 'Halo65 HE'],
  [0x6113, 'Halo65 HE Pro'],
  [0x6100, 'Gem80 HE'],
  [0x6130, 'BH65 HE'],
  [0xa011, 'WH80'],
  [0x6131, 'Type 2nd'],
];

/** NuPhy keyboards with ordinary switches that NuPhy's web app sets up without VIA. */
const NUPHY_U1: readonly [number, string][] = [
  [0x1026, 'Kick75'],
  [0x1027, 'Kick75 (high profile)'],
  [0x1028, 'Air75 V3'],
  [0x102a, 'Air75 V3 ISO'],
  [0x1029, 'Air75 V3 JIS'],
  [0x102b, 'Air65 V3'],
  [0x1040, 'Air65 V3 ISO'],
  [0x1042, 'Air65 V3 JIS'],
  [0x102d, 'Air100 V3'],
  [0x1039, 'Air100 V3 ISO'],
  [0x103f, 'Air100 V3 JIS'],
  [0x102f, 'Halo65 Lite'],
  [0x102c, 'Halo75 Lite'],
  [0x102e, 'Halo96 Lite'],
  [0x1043, 'Halo75 V2 ISO'],
  [0x1044, 'Halo96 V2 ISO'],
  [0x1030, 'Node75'],
  [0x1031, 'Node75 (high profile)'],
  [0x1034, 'Node75 ISO'],
  [0x1035, 'Node75 ISO (high profile)'],
  [0x1032, 'Node75 JIS'],
  [0x1033, 'Node75 JIS (high profile)'],
  [0x1037, 'Node100'],
  [0x1036, 'Node100 (high profile)'],
  [0x103b, 'Node100 ISO'],
  [0x1038, 'Node100 ISO (high profile)'],
  [0x103c, 'Node100 JIS'],
  [0x103a, 'Node100 JIS (high profile)'],
];

/**
 * Keyboards with one lighting adapter each, from OpenRGB (GPL-2.0, facts only):
 * [brand, vendor, product, model, adapter, controller, zones only].
 */
const LIGHTING_BOARDS: readonly [string, number, number, string, string, string, boolean?][] = [
  ['SteelSeries', 0x1038, 0x161a, 'Apex 3', 'steelseries-apex3', 'SteelSeriesController', true],
  [
    'SteelSeries',
    0x1038,
    0x1622,
    'Apex 3 TKL',
    'steelseries-apex3-tkl',
    'SteelSeriesController',
    true,
  ],
  [
    'SteelSeries',
    0x1038,
    0x1202,
    'Apex OG / Fnatic',
    'steelseries-apex-og',
    'SteelSeriesController',
    true,
  ],
  ['SteelSeries', 0x1038, 0x1206, 'Apex 350', 'steelseries-apex-og', 'SteelSeriesController', true],
  ['SteelSeries', 0x1038, 0x0616, 'Apex M750', 'steelseries-m750', 'SteelSeriesController'],
  ['HyperX', 0x0951, 0x16be, 'Alloy Elite RGB', 'hyperx-elite-rgb', 'HyperXAlloyEliteController'],
  ['MSI', 0x0db0, 0x0b30, 'Vigor GK30', 'msi-gk30', 'MSIVigorController', true],
  ['Corsair', 0x1b1c, 0x1ba1, 'K55 RGB PRO XT', 'corsair-k55-xt', 'CorsairK55RGBPROXTController'],
  ['AOC', 0x3938, 0x1178, 'GK500', 'aoc-gk500', 'AOCKeyboardController'],
  ['AOC', 0x3938, 0x1229, 'GK500 (1229)', 'aoc-gk500', 'AOCKeyboardController'],
  ['Cougar', 0x060b, 0x7010, '700K EVO', 'cougar-700k', 'CougarKeyboardController'],
  ['Cooler Master', 0x2516, 0x016f, 'MK721', 'cooler-master-v3', 'CoolerMasterController'],
  [
    'Cooler Master',
    0x2516,
    0x01c3,
    'MK721 (receiver)',
    'cooler-master-v3',
    'CoolerMasterController',
  ],
  ['Cooler Master', 0x2516, 0x016d, 'CK721', 'cooler-master-v3', 'CoolerMasterController'],
  [
    'Cooler Master',
    0x2516,
    0x0183,
    'CK721 (receiver)',
    'cooler-master-v3',
    'CoolerMasterController',
  ],
  ['Cooler Master', 0x2516, 0x01ee, 'CK721 LINE', 'cooler-master-v3', 'CoolerMasterController'],
  [
    'Cooler Master',
    0x2516,
    0x01f2,
    'CK721 LINE (receiver)',
    'cooler-master-v3',
    'CoolerMasterController',
  ],
  ['Cooler Master', 0x2516, 0x014f, 'CK351', 'cooler-master-v3', 'CoolerMasterController'],
  ['Das Keyboard', 0x24f0, 0x2037, '4Q RGB', 'das-keyboard-rgb', 'DasKeyboardController'],
  ['Das Keyboard', 0x24f0, 0x2020, '5Q RGB', 'das-keyboard-rgb', 'DasKeyboardController'],
  ['Das Keyboard', 0x24f0, 0x209a, '5QS RGB', 'das-keyboard-rgb', 'DasKeyboardController'],
  ['Red Square', 0x1a2c, 0x1511, 'Keyrox TKL', 'red-square-keyrox', 'RedSquareKeyroxController'],
  ['Red Square', 0x1a2c, 0x2511, 'Keyrox TKL V2', 'red-square-keyrox', 'RedSquareKeyroxController'],
  ['EVGA', 0x3842, 0x2608, 'Z15', 'evga-z', 'EVGAKeyboardController'],
  ['EVGA', 0x3842, 0x260e, 'Z15 ISO', 'evga-z', 'EVGAKeyboardController'],
  ['EVGA', 0x3842, 0x260a, 'Z20', 'evga-z', 'EVGAKeyboardController'],
  ['EVGA', 0x3842, 0x2610, 'Z20 UK', 'evga-z', 'EVGAKeyboardController'],
  ['Lenovo', 0x17ef, 0x60d5, 'Legion K500', 'lenovo-k500', 'LenovoK500Controller'],
  ['Lenovo', 0x17ef, 0x619a, 'Legion K510 Mini Pro', 'lenovo-k510', 'LenovoK510Controller', true],
  ['Skyloong', 0x1ea7, 0x0907, 'GK104 Pro', 'skyloong-gk104', 'SkyloongController'],
  ['ASUS', 0x0b05, 0x1835, 'Sagaris GK1100', 'asus-sagaris', 'AsusSagarisKeyboardController', true],
  ['GaiZhongGai', 0x3061, 0x4700, '68+4 PRO', 'gaizhonggai', 'GaiZhongGaiController'],
  ['GaiZhongGai', 0x3061, 0x4701, '42 PRO', 'gaizhonggai', 'GaiZhongGaiController'],
  ['GaiZhongGai', 0x3061, 0x4770, '17+4+Touch PRO keypad', 'gaizhonggai', 'GaiZhongGaiController'],
  ['GaiZhongGai', 0x3061, 0x4771, '17 PRO keypad', 'gaizhonggai', 'GaiZhongGaiController'],
  ['GaiZhongGai', 0x3061, 0x4772, '20 PRO keypad', 'gaizhonggai', 'GaiZhongGaiController'],
];

/**
 * Popular MonsGeek, Akko, Attack Shark, AJAZZ, Epomaker and RoyalAxe keyboards using
 * the ROYUAN (RongYuan) WebHID protocol (mostly `0x3151` & `0x0461`), from the official
 * MonsGeek / Akko web driver (`web.monsgeek.com`) and ROYUAN's own (`iotdriver.qmk.top`), facts only.
 * Columns: [vendorId, productId, brand, model, hallEffect].
 */
const ROYUAN_WEB_BOARDS: readonly [number, number, string, string, boolean][] = [
  [0x3151, 0x502f, 'MonsGeek', 'FUN60 PRO / GP75 HE / Epomaker Cypher 81 / AJAZZ AK680 MAX', true],
  [0x3151, 0x5030, 'MonsGeek', 'M1 V5 TMR / FUN75 / Attack Shark X68 Ultra', true],
  [0x3151, 0x502d, 'Attack Shark', 'X68 MAX / X68 HE / AJAZZ AK980 MAX / FUN75', true],
  [0x3151, 0x5026, 'Attack Shark', 'X68 Pro HE (2.4 GHz)', true],
  [0x3151, 0x502e, 'AJAZZ', 'AK680 MAX (ROYUAN Hall-effect)', true],
  [0x3151, 0x5029, 'ROYUAN', 'HE68 Lite / K268 (Hall-effect)', true],
  [0x3151, 0x502c, 'MageGee', 'MK-Box / GP87 HE / FL750 / AK680 MAX', true],
  [0x3151, 0x4003, 'MonsGeek', 'M1 / Akko 5075B Plus / 3098 / 5108B Plus / MOD007 / TOP75', false],
  [0x3151, 0x4010, 'Akko', 'B75 / MonsGeek Hall-effect Series', true],
  [0x3151, 0x4035, 'KiiBOOM', 'AGK75 / Hall-effect Series', true],
  [0x3151, 0x4007, 'RoyalAxe', 'R87 / R108 / D98', false],
  [0x3151, 0x4018, 'ROYUAN', 'K75 RGB / K84', false],
  [0x3151, 0x4022, 'ROYUAN', 'COLA98 / V82', false],
  [0x3151, 0x5002, 'ROYUAN', 'Y87 / Y98', false],
  [0x3151, 0x5025, 'ROYUAN', 'G98 Pro / V99', false],
  [0x3151, 0x5021, 'ROYUAN', 'YC3123 Magnetic HE', true],
  [0x0461, 0x4003, 'Akko', '5075S / 3068B Plus / 5087B Plus / 5108B Plus / MOD007', false],
  [0x3151, 0x4017, 'AJAZZ', 'AK600 Max / AK600 Min', false],
  [0x0461, 0x4002, 'AJAZZ', 'AC081', false],
  // Only in ROYUAN's own app; it lists several hundred more models on the identities above.
  [0x3121, 0x502d, 'Mechlands', 'M75 (magnetic)', true],
  [0x374a, 0xa222, 'Valkyrie', 'MAG75 Max', true],
  [0x374a, 0xa204, 'Valkyrie', 'VK99 Gaming', true],
  [0x374a, 0xa219, 'Valkyrie', 'VK99 Gaming (second version)', true],
  [0x3151, 0x401e, 'ROYUAN', 'FD98T', false],
  [0xb310, 0x3794, 'ROYUAN', 'K263', false],
  [0x3151, 0x401b, 'ROYUAN', 'MK-791 Pro', false],
  [0x3151, 0x402f, 'ROYUAN', 'MONO 8888', false],
  [0x331a, 0x5023, 'ROYUAN', 'SG8960', true],
];

/** Cherry RGB & backlit keyboards (VID 0x046A, OpenRGB CherryKeyboardController, facts only). */
const CHERRY: readonly [number, string, boolean][] = [
  [0x0077, 'MX Board 3.0S FL NBL', false],
  [0x0079, 'MX Board 3.0S FL RGB', true],
  [0x0083, 'MX Board 3.0S FL RGB (Korean)', true],
  [0x00ab, 'MX 1.0 FL Backlit', false],
  [0x00ac, 'MX Board 1.0 TKL RGB', true],
  [0x00b7, 'MX Board 8.0 TKL RGB', true],
  [0x00bb, 'MX Board 10.0 FL RGB', true],
  [0x00c3, 'G80-3000 TKL NBL', false],
  [0x01a6, 'MX Board 2.0S FL RGB (EU ISO)', true],
  [0x00c4, 'MX Board 2.0S FL RGB (US)', true],
  [0x00ce, 'MX Board 2.0S FL NBL', false],
  [0x00c5, 'G80-3000 TKL RGB', true],
  [0x00c7, 'MV Board 3.0 FL RGB', true],
  [0x00c9, 'CCF MX 8.0 TKL Backlit', false],
  [0x00ca, 'CCF MX 1.0 TKL Backlit', false],
  [0x00cb, 'CCF MX 1.0 TKL NBL', false],
  [0x00cd, 'G80-3000 TKL NBL (Korean)', false],
  [0x00d2, 'MX 1.0 FL NBL', false],
  [0x00d3, 'MX 1.0 FL RGB', true],
  [0x00dd, 'G80-3000N TKL RGB (EU ISO)', true],
  [0x00e0, 'G80-3000N TKL RGB (US)', true],
  [0x00de, 'G80-3000N FL RGB (EU ISO)', true],
  [0x00e1, 'G80-3000N FL RGB (US)', true],
  [0x00df, 'MX Board 10.0N FL RGB (EU ISO)', true],
  [0x00e2, 'MX Board 10.0N FL RGB (US)', true],
];

/** Roccat & Turtle Beach Vulcan / Pyro / Magma keyboards (OpenRGB RoccatVulcanKeyboardController, facts only). */
const ROCCAT_VULCAN: readonly [number, number, string, string, boolean][] = [
  [0x1e7d, 0x307a, 'Roccat', 'Vulcan 100 AIMO', true],
  [0x1e7d, 0x3098, 'Roccat', 'Vulcan 120 / 121 / 122 AIMO', true],
  [0x1e7d, 0x2fee, 'Roccat', 'Vulcan TKL', true],
  [0x1e7d, 0x30f7, 'Roccat', 'Vulcan Pro', true],
  [0x1e7d, 0x311a, 'Roccat', 'Vulcan TKL Pro', true],
  [0x1e7d, 0x2f4e, 'Roccat', 'Vulcan II', true],
  [0x1e7d, 0x2f09, 'Roccat', 'Vulcan II Mini', true],
  [0x1e7d, 0x2ee2, 'Roccat', 'Vulcan II Max', true],
  [0x1e7d, 0x314c, 'Roccat', 'Pyro', true],
  [0x1e7d, 0x3124, 'Roccat', 'Magma', false],
  [0x1e7d, 0x69a0, 'Roccat', 'Magma Mini', false],
  [0x10f5, 0x501b, 'Turtle Beach', 'Vulcan II', true],
  [0x10f5, 0x5023, 'Turtle Beach', 'Vulcan II TKL', true],
  [0x10f5, 0x5001, 'Turtle Beach', 'Vulcan II TKL Pro', true],
];

/** Fnatic Streak series keyboards (VID 0x2F0E, OpenRGB FnaticStreakController, facts only). */
const FNATIC_STREAK: readonly [number, string, boolean][] = [
  [0x0101, 'Streak', true],
  [0x0102, 'miniSTREAK', true],
  [0x0105, 'Streak65', false],
];

/** Mountain Everest keyboards (VID 0x3282, OpenRGB MountainKeyboardController, facts only). */
const MOUNTAIN_EVEREST: readonly [number, string][] = [
  [0x0001, 'Everest Core / Max'],
  [0x0005, 'Everest 60 (ANSI)'],
  [0x0006, 'Everest 60 (ISO)'],
];

const AK820_TFT: CatalogHardware = { rgb: true, perKeyRgb: true, tft: true, encoder: true };

/** Razer keyboards and keypads with a standard or extended Chroma command set (OpenRGB's table). */
const RAZER: readonly [number, string, 'usb' | '2.4ghz'][] = [
  [0x0241, 'BlackWidow 2019', 'usb'],
  [0x0203, 'BlackWidow Chroma', 'usb'],
  [0x0211, 'BlackWidow Chroma Overwatch', 'usb'],
  [0x0209, 'BlackWidow Chroma Tournament Edition', 'usb'],
  [0x0221, 'BlackWidow Chroma V2', 'usb'],
  [0x0228, 'BlackWidow Elite', 'usb'],
  [0x024e, 'BlackWidow V3', 'usb'],
  [0x025a, 'BlackWidow V3 Pro (Wired)', 'usb'],
  [0x025c, 'BlackWidow V3 Pro (Wireless)', '2.4ghz'],
  [0x0a24, 'BlackWidow V3 TKL', 'usb'],
  [0x0258, 'BlackWidow V3 Mini (Wired)', 'usb'],
  [0x0271, 'BlackWidow V3 Mini (Wireless)', '2.4ghz'],
  [0x0287, 'BlackWidow V4', 'usb'],
  [0x028d, 'BlackWidow V4 Pro', 'usb'],
  [0x02b3, 'BlackWidow V4 Pro 75% (Wired)', 'usb'],
  [0x02b4, 'BlackWidow V4 Pro 75% (Wireless)', '2.4ghz'],
  [0x02a5, 'BlackWidow V4 75% (Wired)', 'usb'],
  [0x0293, 'BlackWidow V4 X', 'usb'],
  [0x02d7, 'BlackWidow V4 TKL (Wired)', 'usb'],
  [0x02d5, 'BlackWidow V4 TKL (Wireless)', '2.4ghz'],
  [0x02d4, 'BlackWidow V4 Low Profile TKL (Wired)', 'usb'],
  [0x02d2, 'BlackWidow V4 Low Profile TKL (Wireless)', '2.4ghz'],
  [0x0216, 'BlackWidow X Chroma', 'usb'],
  [0x021a, 'BlackWidow X Chroma Tournament Edition', 'usb'],
  [0x022a, 'Cynosa Chroma', 'usb'],
  [0x025e, 'Cynosa v2', 'usb'],
  [0x023f, 'Cynosa Lite', 'usb'],
  [0x021e, 'Ornata Chroma', 'usb'],
  [0x025d, 'Ornata Chroma V2', 'usb'],
  [0x028f, 'Ornata V3', 'usb'],
  [0x02a1, 'Ornata V3 rev2', 'usb'],
  [0x02a3, 'Ornata V3 TKL', 'usb'],
  [0x0294, 'Ornata V3 X', 'usb'],
  [0x02a2, 'Ornata V3 X Rev2', 'usb'],
  [0x0295, 'Deathstalker V2', 'usb'],
  [0x0298, 'DeathStalker V2 Pro TKL (Wired)', 'usb'],
  [0x0296, 'DeathStalker V2 Pro TKL (Wireless)', '2.4ghz'],
  [0x0290, 'DeathStalker V2 Pro (Wireless)', '2.4ghz'],
  [0x0292, 'DeathStalker V2 Pro (Wired)', 'usb'],
  [0x0227, 'Huntsman', 'usb'],
  [0x0226, 'Huntsman Elite', 'usb'],
  [0x0266, 'Huntsman V2 Analog', 'usb'],
  [0x0257, 'Huntsman Mini', 'usb'],
  [0x0282, 'Huntsman Mini Analog', 'usb'],
  [0x0243, 'Huntsman Tournament Edition', 'usb'],
  [0x026b, 'Huntsman V2 TKL', 'usb'],
  [0x026c, 'Huntsman V2', 'usb'],
  [0x02a6, 'Huntsman V3 Pro', 'usb'],
  [0x02a7, 'Huntsman V3 Pro TKL White', 'usb'],
  [0x02d0, 'Huntsman V3 Pro TKL 8KHz', 'usb'],
  [0x02e4, 'Huntsman V3 HE Magnetic Mini', 'usb'],
  [0x0244, 'Tartarus Pro', 'usb'],
  [0x022b, 'Tartarus V2', 'usb'],
  [0x02b0, 'Huntsman V3 Pro Mini', 'usb'],
  [0x02cf, 'Huntsman V3 Pro 8KHz', 'usb'],
  [0x02ea, 'Huntsman V3 HE Magnetic Tenkeyless 8KHz', 'usb'],
  [0x02b9, 'BlackWidow V4 Mini HyperSpeed (Wired)', 'usb'],
  [0x02ba, 'BlackWidow V4 Mini HyperSpeed (Wireless)', '2.4ghz'],
  [0x02cd, 'Joro', 'usb'],
  [0x0269, 'Huntsman Mini (JP)', 'usb'],
  [0x0235, 'BlackWidow Lite', 'usb'],
  [0x0237, 'BlackWidow Essential', 'usb'],
  [0x021f, 'Ornata', 'usb'],
  [0x022c, 'Cynosa Chroma Pro', 'usb'],
  [0x0204, 'DeathStalker Chroma', 'usb'],
  [0x02e3, 'Reclusa X Mini 65%', 'usb'],
  [0x0214, 'BlackWidow Ultimate 2016', 'usb'],
  [0x0217, 'BlackWidow X Ultimate', 'usb'],
];

/** Wooting boards of the RGB SDK (base product ids; v2 boards also use base + 1 and + 2). */
const WOOTING: readonly [number, number, string][] = [
  [0x03eb, 0xff01, 'One'],
  [0x03eb, 0xff02, 'Two'],
  [0x31e3, 0x1100, 'One'],
  [0x31e3, 0x1200, 'Two'],
  [0x31e3, 0x1210, 'Two Lekker Edition'],
  [0x31e3, 0x1220, 'Two HE'],
  [0x31e3, 0x1230, 'Two HE (ARM)'],
  [0x31e3, 0x1300, '60HE'],
  [0x31e3, 0x1310, '60HE (ARM)'],
  [0x31e3, 0x1320, '60HE+'],
  [0x31e3, 0x1340, '60HE V2'],
  [0x31e3, 0x1400, '80HE'],
  [0x31e3, 0x1510, 'UwU RGB'],
];

/** USB identities OpenRGB detects as EVision keyboards. */
const EVISION: readonly [number, number][] = [
  [0x0c45, 0x5004],
  [0x0c45, 0x5104],
  [0x0c45, 0x5204],
  [0x0c45, 0x652f],
  [0x0c45, 0x7672],
  [0x0c45, 0x7698],
  [0x0c45, 0x8513],
  [0x0c45, 0x8520],
  [0x320f, 0x5000],
  [0x320f, 0x502a],
  // 320F:505B is the AJAZZ AK820 wired RGB (its own entry below).
  [0x320f, 0x5064],
  [0x320f, 0x5078],
  [0x320f, 0x5084],
];

/** Second-generation EVision firmware: [brand, vendor, product, model]. */
const EVISION_V2: readonly [string, number, number, string][] = [
  ['KeebMonkey', 0x320f, 0x50f6, 'WK870'],
  ['BYGG', 0x320f, 0x5041, 'CSB-ICL01'],
];

/** Cooler Master keyboards (vendor 2516): [product, model]. */
const COOLER_MASTER = [
  [0x0047, 'MasterKeys Pro L White'],
  [0x003b, 'MasterKeys Pro L RGB'],
  [0x003c, 'MasterKeys Pro S RGB'],
  [0x0069, 'MK850'],
  [0x0067, 'MK750'],
  [0x008f, 'MK730'],
  [0x0157, 'SK620'],
  [0x0159, 'SK620'],
  [0x0149, 'SK622'],
  [0x014b, 'SK622'],
  [0x0089, 'SK630'],
  [0x008d, 'SK650'],
  [0x015d, 'SK652'],
  [0x01ab, 'SK653'],
  [0x009f, 'CK530'],
  [0x0147, 'CK530 V2'],
  [0x0145, 'CK550 V2'],
  [0x007f, 'CK550 V1 / CK552'],
] as const;

/** HyperX keyboards: [vendor, product, model, family, OpenRGB controller]. HP owns the brand now. */
const HYPERX = [
  [0x0951, 0x16e5, 'Alloy Origins', 'hyperx-alloy-origins', 'HyperXAlloyOriginsController'],
  [0x03f0, 0x0591, 'Alloy Origins (HP)', 'hyperx-alloy-origins', 'HyperXAlloyOriginsController'],
  [0x0951, 0x1711, 'Alloy Elite 2', 'hyperx-alloy-elite-2', 'HyperXAlloyElite2Controller'],
  [0x03f0, 0x058f, 'Alloy Elite 2 (HP)', 'hyperx-alloy-elite-2', 'HyperXAlloyElite2Controller'],
  [
    0x0951,
    0x1734,
    'Alloy Origins 60',
    'hyperx-alloy-origins-60',
    'HyperXAlloyOrigins60and65Controller',
  ],
  [
    0x03f0,
    0x0c8e,
    'Alloy Origins 60 (HP)',
    'hyperx-alloy-origins-60',
    'HyperXAlloyOrigins60and65Controller',
  ],
  [
    0x03f0,
    0x038f,
    'Alloy Origins 65 (HP)',
    'hyperx-alloy-origins-60',
    'HyperXAlloyOrigins60and65Controller',
  ],
  [0x03f0, 0x0cc2, 'Origins 2 65', 'hyperx-origins-2-65', 'HyperXAlloyOrigins2Controller'],
  [0x0951, 0x16dc, 'Alloy FPS RGB', 'hyperx-alloy-fps', 'HyperXAlloyFPSController'],
  [
    0x0951,
    0x16e6,
    'Alloy Origins Core',
    'hyperx-alloy-origins-core',
    'HyperXAlloyOriginsCoreController',
  ],
  [
    0x03f0,
    0x098f,
    'Alloy Origins Core (HP)',
    'hyperx-alloy-origins-core',
    'HyperXAlloyOriginsCoreController',
  ],
] as const;

const STEELSERIES: readonly [number, string, 'usb' | '2.4ghz'][] = [
  [0x161c, 'Apex 5', 'usb'],
  [0x1612, 'Apex 7', 'usb'],
  [0x1618, 'Apex 7 TKL', 'usb'],
  [0x1634, 'Apex 9 TKL', 'usb'],
  [0x1620, 'Apex 9 Mini', 'usb'],
  [0x1610, 'Apex Pro', 'usb'],
  [0x1614, 'Apex Pro TKL', 'usb'],
  [0x1628, 'Apex Pro TKL (2023)', 'usb'],
  [0x1630, 'Apex Pro TKL (2023) wireless', '2.4ghz'],
  [0x1632, 'Apex Pro TKL (2023) wireless', '2.4ghz'],
  [0x1642, 'Apex Pro TKL Gen 3', 'usb'],
  [0x1644, 'Apex Pro TKL Gen 3 wireless', '2.4ghz'],
  [0x1646, 'Apex Pro TKL Gen 3 wireless', '2.4ghz'],
  [0x1640, 'Apex Pro 3', 'usb'],
];

/** Logitech keyboards with HID++ per-key lighting (OpenRGB / Solaar). */
const LOGITECH: readonly [number, string, 'usb' | '2.4ghz'][] = [
  [0xc33e, 'G915 (cable)', 'usb'],
  [0xc541, 'G915 Lightspeed receiver', '2.4ghz'],
  [0xc343, 'G915 TKL (cable)', 'usb'],
  [0xc545, 'G915 TKL Lightspeed receiver', '2.4ghz'],
  [0xc547, 'G915 / G915 TKL Lightspeed receiver', '2.4ghz'],
  [0xc33f, 'G815', 'usb'],
  [0xc232, 'G813', 'usb'],
];

/**
 * RK boards RK's own web driver (drive.rkgaming.com) drives with the BY Tech protocol over USB, with
 * a protocol module confirming the matrix and colour table OpenKey writes (`pnpm rk-web`).
 */
const RK_WEB_BOARDS: readonly [number, string][] = [
  [0x0187, 'N80'],
  [0x0193, 'S85'],
  [0x01af, 'S98'],
  [0x01b8, 'N99'],
  [0x01cb, 'R87PRO RF'],
  [0x01e5, 'L75'],
  [0x01f5, 'M87 JP'],
  [0x01f7, 'R65 JP'],
  [0x01fc, 'R75 JP'],
  [0x01fd, 'M65'],
  [0x0207, 'X87'],
  [0x020c, 'R98PRO'],
  [0x020f, 'A70'],
  [0x0211, 'M100'],
  [0x0216, 'A72'],
  [0x021e, 'S98 POR'],
  [0x022c, 'M65 FR'],
  [0x022f, 'S98 JP'],
  [0x0240, 'S98 KR'],
  [0x0249, 'L75 RU'],
  [0x025a, 'S104'],
  [0x0265, 'S85 ES'],
  [0x0266, 'M100 FR'],
  [0x0276, 'M87 DE'],
  [0x027c, 'R98PRO ES'],
  [0x0298, 'R108PRO'],
  [0x02b0, 'R98PRO RU'],
  [0x02b8, 'R98PRO V2'],
  [0x02ba, 'N99 ES'],
  [0x02c3, 'M75 PT'],
  [0x02d1, 'S104 US1'],
];

/** One USB identity of AJAZZ's own web driver (ajazz.driveall.cn), written by `pnpm ajazz-web`. */
export interface AjazzWebRow {
  vendorId: number;
  productId: number;
  productName: string;
  /** Every model the web driver opens under this identity. */
  models: string[];
  receiver?: boolean;
  hardware: CatalogHardware;
}

export const AJAZZ_WEB: readonly AjazzWebRow[] = ajazzWeb;

/**
 * One USB identity of the app that many keyboard makers ship under their own name (AULA's "F99 MAX"
 * driver and others), written by `pnpm maker-app`. AJAZZ's web driver speaks the same protocol.
 */
export interface MakerAppRow extends AjazzWebRow {
  /** Empty where neither the app nor the product name says who makes it. */
  brand: string;
  /** Number of keys, for boards with nothing but a general name. */
  keys: number;
}

export const MAKER_APP: readonly MakerAppRow[] = makerApp;

/** Brand of the keyboards the makers' apps list without saying who sells them. */
export const OTHER_MAKERS = 'Other makers';

/** Identities with an entry of their own below, because the AJAZZ Windows driver opens them too. */
const AJAZZ_CURATED = new Set(['8009/AK820', '800a/AK820']);

/**
 * Boards that other projects reached under more product names than the web driver lists, with what
 * they add to the evidence. Their entries carry no product name, so any name finds them.
 */
const AJAZZ_ANY_NAME: Record<string, string> = {
  '80b1/AK820MAX': 'baloghd/ak820max-rgb: lighting on the keyboard',
  '80b2/AJAZZ AK680 MAX':
    'somenever/not-ajazz-ak680-max-webhid (GPL-3.0, facts only): framing and device info',
  ...Object.fromEntries(
    ['80bc', '80c1', '80c2'].map((id) => [
      `${id}/AJAZZ AK680 V2`,
      '10ishk/ak680-studio (Apache-2.0): device info and lighting packets on the keyboard',
    ]),
  ),
};

/** "AJAZZ AK820 (2.4 GHz receiver)" and its siblings on one receiver identity, as one model name. */
function receiverName(models: readonly string[]): string {
  const names = models.map((m) => m.replace(/^AJAZZ /, '').replace(/ ?\(.*/, ''));
  if (names.length === 1) return `${names[0]} (2.4 GHz receiver)`;
  const known = [...new Set(names)].filter((n) => n !== 'keyboard');
  const list = known.length > 3 ? [...known.slice(0, 3), 'others'] : known;
  return list.length ? `2.4 GHz receiver (${list.join(', ')})` : '2.4 GHz receiver';
}

function ajazzWebEntry(row: AjazzWebRow): CatalogEntry | null {
  const { vendorId, productId, productName, models, receiver, hardware } = row;
  const id = `${productId.toString(16)}/${productName}`;
  if (AJAZZ_CURATED.has(id)) return null;
  const more = AJAZZ_ANY_NAME[id];
  const model = receiver ? receiverName(models) : models[0]!.replace(/^AJAZZ /, '');
  return {
    brand: 'AJAZZ',
    vendorId,
    productId,
    ...(more ? {} : { productName }),
    model: model.charAt(0).toUpperCase() + model.slice(1),
    link: receiver ? '2.4ghz' : 'usb',
    mcu: 'Sonix web-driver firmware',
    family: 'sonix-aa55',
    status: 'community',
    hardware,
    evidence: `AJAZZ’s own web driver (ajazz.driveall.cn): board configuration, key rows and key numbers${more ? `; ${more}` : '; matched by USB ID and product name'}`,
  };
}

const MAKER_EVIDENCE =
  'The app AULA, Epomaker, LEOBOG and other makers ship: board configuration, key numbers and drawing; matched by USB ID and product name';

function makerAppEntry(row: MakerAppRow): CatalogEntry {
  const { vendorId, productId, productName, brand, models, receiver, keys, hardware } = row;
  const bare = models.map((m) => (brand ? m.replace(`${brand} `, '') : m));
  const model = receiver
    ? receiverName(bare)
    : (bare[0] ?? `${productName} (${keys} keys)`.replace(/^\w/, (c) => c.toUpperCase()));
  return {
    brand: brand || OTHER_MAKERS,
    vendorId,
    productId,
    productName,
    model,
    link: receiver ? '2.4ghz' : 'usb',
    mcu: 'Sonix web-driver firmware',
    family: 'sonix-aa55',
    status: 'community',
    hardware,
    evidence: MAKER_EVIDENCE,
  };
}

/** Kaleidoscope keyboards in application mode, configured over USB serial (Focus). */
const KALEIDOSCOPE: readonly [number, number, string, string, string][] = [
  [0x1209, 0x2301, 'Keyboardio', 'Model 01', 'ATmega32U4'],
  [0x3496, 0x0006, 'Keyboardio', 'Model 100', 'GD32F303'],
  [0x1209, 0x2303, 'Keyboardio', 'Atreus', 'ATmega32U4'],
  [0x1209, 0x2201, 'Dygma', 'Raise', 'SAMD21'],
  [0x35ef, 0x0021, 'Dygma', 'Raise 2', 'RP2040'],
  [0x35ef, 0x0010, 'Dygma', 'Defy (wired)', 'RP2040'],
  [0x35ef, 0x0012, 'Dygma', 'Defy (wireless)', 'RP2040 / nRF52833'],
];

const ENTRIES: readonly CatalogEntry[] = [
  ...KALEIDOSCOPE.map(([vendorId, productId, brand, model, mcu]): CatalogEntry => ({
    brand,
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu,
    family: 'kaleidoscope-focus',
    status: 'community',
    hardware: model === 'Atreus' ? {} : { rgb: true, perKeyRgb: true },
    evidence: 'Kaleidoscope firmware and Bazecor board definitions (GPL-3.0; facts only)',
  })),
  ...VIA_PROFILES.map((p): CatalogEntry => ({
    brand: p.brand,
    vendorId: p.vendorId,
    productId: p.productId,
    model: p.model,
    link: 'usb',
    mcu: p.hallEffect ? 'STM32F401' : 'QMK',
    family: 'qmk-via',
    status: 'community',
    hardware: {
      rgb: true,
      encoder: p.encoderSlot !== null,
      ...(p.hallEffect ? { hallEffect: true } : {}),
    },
    evidence: 'Manufacturer QMK matrix, factory keymap and VIA definition (tools/via-profiles).',
  })),
  {
    brand: 'AJAZZ',
    vendorId: 0x0c45,
    productId: 0x8009,
    productName: 'AK820 MAX',
    model: 'AK820 MAX / MAX PLUS (TFT)',
    link: 'usb',
    mcu: 'Sonix',
    family: 'sonix-feature',
    status: 'verified',
    hardware: AK820_TFT,
    definition: 'ak820-max-plus',
    evidence:
      'Official driver V1.0.0.5; detection, reads and all configuration writes except live preview verified on hardware (fw 1.07, USB)',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x0c45,
    productId: 0x800a,
    productName: 'AK820 MAX',
    model: 'AK820 MAX / MAX PLUS (TFT)',
    link: 'usb',
    mcu: 'Sonix',
    family: 'sonix-feature',
    status: 'community',
    hardware: AK820_TFT,
    definition: 'ak820-max-plus',
    evidence: 'Official driver V1.0.0.5 config.xml; PID not seen on hardware',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x0c45,
    productId: 0x8009,
    productName: 'AK820',
    model: 'AK820 Pro (TFT)',
    link: 'usb',
    mcu: 'Sonix',
    family: 'sonix-feature or sonix-aa55',
    status: 'community',
    hardware: AK820_TFT,
    definition: 'ak820-pro',
    evidence:
      'Official AK820 PRO driver V1.0.0.5; online driver config 3141-32777-AK820; two firmware generations',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x0c45,
    productId: 0x800a,
    productName: 'AK820',
    model: 'AK820 Pro (TFT)',
    link: 'usb',
    mcu: 'Sonix',
    family: 'sonix-feature',
    status: 'community',
    hardware: AK820_TFT,
    definition: 'ak820-pro',
    evidence: 'Official AK820 PRO driver V1.0.0.5',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x0c45,
    productId: 0xfdfd,
    model: 'AK820 Pro / MAX 2.4 GHz receiver',
    link: '2.4ghz',
    mcu: 'Sonix',
    family: 'sonix-dongle',
    status: 'experimental',
    hardware: { rgb: true },
    definition: 'ak820-dongle',
    evidence: 'Official driver config.xml; afonsusousa/mrworldwide',
  },
  // 05AC:024F (Apple's vendor ID) is a generic 2.4 GHz receiver identity used by several brands,
  // so the product string tells the receivers apart and an unknown string names no model.
  {
    brand: 'AJAZZ',
    vendorId: 0x05ac,
    productId: 0x024f,
    productName: 'AJAZZ AK820 MAX 2.4G',
    model: 'AK820 MAX 2.4 GHz receiver',
    link: '2.4ghz',
    mcu: 'Sonix',
    family: 'sonix-dongle',
    status: 'experimental',
    hardware: { rgb: true },
    definition: 'ak820-dongle',
    evidence: 'Official AK820 MAX driver config.xml; product string seen on hardware (Linux)',
  },
  {
    brand: 'AULA',
    vendorId: 0x05ac,
    productId: 0x024f,
    productName: 'AULA-NOVA75-2',
    model: 'NOVA75 2.4 GHz receiver',
    link: '2.4ghz',
    mcu: 'Sonix',
    family: 'sonix-dongle',
    status: 'experimental',
    hardware: { rgb: true },
    definition: 'aula-nova75',
    evidence:
      'Official AULA NOVA75 driver Beta 1.0.0.2 config.xml lists 05AC:024F (MI_03) for 2.4 GHz, and rgb-keyboard.xml enables lighting without the screen there; packets from the official AK820 driver and VitalyArt/Aula-F75-Max-Driver (MIT). A user report from macOS showed no vendor endpoint, which macOS can hide from the browser',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x05ac,
    productId: 0x024f,
    productName: 'AK650',
    model: 'AK650 / AK650 Pro (128×128 screen, knob)',
    link: 'usb',
    mcu: 'Sonix',
    family: 'sonix-feature',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, tft: true, encoder: true },
    definition: 'ajazz-ak650',
    evidence:
      'Official AK650 driver V1.0: config.xml (05AC:024F "AK650"), key table and the command set of the AK820 MAX program; lighting, clock and screen tested on the keyboard by Wint3rNight/ak650-linux (facts only)',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x05ac,
    productId: 0x024f,
    productName: 'Gaming Keyboard',
    model: 'AK832 Pro (160×96 screen; the name is shared, so confirm the model)',
    link: 'usb',
    mcu: 'Sonix',
    family: 'sonix-feature',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, tft: true },
    definition: 'ajazz-ak832-pro',
    evidence:
      'Official AK832 Pro driver of 2023-05: device.xml (05AC:024F "Gaming Keyboard"), key table and packets; lighting, settings, clock and screen tested on the keyboard by leonardofundora’s app (MIT)',
  },
  {
    brand: 'Generic',
    vendorId: 0x05ac,
    productId: 0x024f,
    model: '2.4 GHz receiver (identity shared by several brands)',
    link: '2.4ghz',
    mcu: 'unknown',
    family: 'unknown',
    status: 'research',
    hardware: {},
    evidence:
      'Used by AJAZZ and AULA receivers among others, and by the AJAZZ AK832 Pro on the cable; the product string and the interfaces decide which one it is',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x0c45,
    productId: 0xfefe,
    model: 'AK820 Pro / MAX (Bluetooth)',
    link: 'bluetooth',
    mcu: 'Sonix + CH582F',
    family: 'none',
    status: 'unsupported',
    hardware: AK820_TFT,
    evidence: 'Official driver: settings not supported over Bluetooth',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x258a,
    productId: 0x010c,
    model: 'AK820 MAX PLUS "BY edition" (SinoWealth)',
    link: 'usb',
    mcu: 'BY Tech (SinoWealth)',
    family: 'by-tech',
    status: 'community',
    hardware: { rgb: true },
    evidence: 'Official driver "AK820 MAX PLUS BY version V2.0" Dev/kb/*/KB.ini',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x3554,
    productId: 0xfa09,
    model: 'AK820 MAX PLUS "BY edition" receiver (SinoWealth)',
    link: '2.4ghz',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: {},
    evidence: 'Official driver "AK820 MAX PLUS BY version V2.0"',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x3151,
    productId: 0x4011,
    model: 'AK820 MAX magnetic tri-mode screen (YiChip) receiver',
    link: '2.4ghz',
    mcu: 'YiChip YC3121',
    family: 'royuan',
    status: 'research',
    hardware: {},
    evidence:
      'Official driver "AK820 MAX magnetic screen V2.1.77" device table; ROYUAN family per Sharkfin',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x3151,
    productId: 0x4015,
    model: 'AK820 MAX magnetic tri-mode screen (YiChip)',
    link: 'usb',
    mcu: 'YiChip YC3121',
    family: 'royuan',
    status: 'community',
    hardware: { rgb: true, tft: true, hallEffect: true },
    evidence:
      'Official driver "AK820 MAX magnetic screen V2.1.77" device table; ROYUAN family per Sharkfin',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x1a2c,
    productId: 0x9605,
    model: 'AK820 (wired, single colour)',
    link: 'usb',
    mcu: 'SEMICO',
    family: 'semico-lighting',
    status: 'community',
    hardware: { rgb: false },
    evidence:
      'garrythedude/AK820 (MIT): lighting captured and tested on the keyboard (firmware 1.16); official driver "AK820 wired white/blue light V1.0" config.xml',
  },
  ...(
    [
      ['AJAZZ', 0x7701, 'AK832 (white backlight, cable)', 'AK832 tri-mode white V1.1'],
      ['AULA', 0x9407, 'F75 (wired, single colour)', 'F75 Wired 1.0.3.4'],
      ['AJAZZ', 0x980a, 'AK870 (wired, mixed colours)', 'AK870 single-mode mixed light V1.0'],
    ] as const
  ).map(([brand, productId, model, driver]): CatalogEntry => ({
    brand,
    vendorId: 0x1a2c,
    productId,
    model,
    link: 'usb',
    mcu: 'SEMICO',
    family: 'semico-lighting',
    status: 'community',
    hardware: { rgb: false },
    evidence: `Official driver "${driver}": USB ID and modes from its config, lighting packet from the program`,
  })),
  {
    brand: 'AJAZZ',
    vendorId: 0x1a2c,
    productId: 0x8fff,
    model: 'AK820 Max Plus (CRS receiver)',
    link: '2.4ghz',
    mcu: 'CRS',
    family: 'crs-aa55cc33',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    definition: 'ak820-max-crs',
    evidence: 'armoredvortex/ajazz-ak820-max-plus',
  },
  {
    brand: 'Attack Shark',
    vendorId: 0x1a2c,
    productId: 0x8fff,
    model: 'X98 (shared receiver, battery only)',
    link: '2.4ghz',
    mcu: 'CRS',
    family: 'crs-aa55cc33',
    status: 'community',
    hardware: {},
    evidence: 'BatteryHub semico.cpp, X98 receiver tested by the source',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x1a2c,
    productId: 0xa036,
    model: 'AK820 Max Plus (CRS)',
    link: 'usb',
    mcu: 'CRS',
    family: 'crs-aa55cc33',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    definition: 'ak820-max-crs',
    evidence: 'arafatamim/OpenRGBAK820Plugin',
  },
  {
    brand: 'AULA',
    vendorId: 0x258a,
    productId: 0x010c,
    model: 'F75 / F87 / F99 / F108 / H108 (wired; the model code tells them apart)',
    link: 'usb',
    mcu: 'BY Tech (SinoWealth)',
    family: 'by-tech',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence:
      'leisiji/AulaSofwareLinux (MIT, verified on an F75); Roserrosie/f87pro-web-driver (MIT, WebHID verified on 258A:010C); Issue #19 macOS AULA F99 descriptor; shares VID:PID with the AJAZZ "BY edition"',
  },
  {
    brand: 'RK',
    vendorId: 0x258a,
    productId: 0x015e,
    model: 'R75 RGB (wired)',
    link: 'usb',
    mcu: 'BY Tech (SinoWealth)',
    family: 'by-tech',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, encoder: true },
    evidence:
      'RK driver configuration Dev/015E/KB.ini ("R75RGB wired", Psd, Fw=1, key table, LedOpt); report descriptor with the BY Tech command report (6 × 519 B), seen on the owner’s keyboard',
  },
  {
    brand: 'AULA',
    vendorId: 0x3554,
    productId: 0xfa09,
    model: 'F75 / F87 / F99 2.4 GHz receiver',
    link: '2.4ghz',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: { rgb: true },
    evidence:
      'cloudglides/aula-f75-linux-drivers; bakiakyol/aula-f75-hub (MIT); whiskey00/lumen75 (MIT); shares VID:PID with the AJAZZ "BY edition" receiver',
  },
  {
    brand: 'AULA',
    vendorId: 0x3554,
    productId: 0xfa07,
    productName: 'AULA-F99 5.0',
    model: 'F99 (Bluetooth 5.0)',
    link: 'bluetooth',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: { rgb: true },
    evidence:
      'User diagnostic openkey-diagnostics-3554-FA07.json (issue #18, FF02:0002 report 0x13 19 B); bakiakyol/aula-f75-hub (MIT) and whiskey00/lumen75 (MIT) CDev3632 ACK-verified wireless protocol',
  },
  {
    brand: 'AULA',
    vendorId: 0x3554,
    productId: 0xfa07,
    productName: 'AULA-F99Pro 5.0',
    model: 'F99 Pro (Bluetooth 5.0)',
    link: 'bluetooth',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: { rgb: true, encoder: true },
    evidence:
      'bakiakyol/aula-f75-hub (MIT) and whiskey00/lumen75 (MIT) CDev3632 Bluetooth 5.0 protocol (3554:FA07)',
  },
  {
    brand: 'AULA',
    vendorId: 0x3554,
    productId: 0xfa07,
    productName: 'AULA-F75 5.0',
    model: 'F75 (Bluetooth 5.0)',
    link: 'bluetooth',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: { rgb: true, encoder: true },
    evidence:
      'bakiakyol/aula-f75-hub (MIT) and whiskey00/lumen75 (MIT): verified CDev3632 report 0x13 channel over Bluetooth LE (3554:FA07)',
  },
  {
    brand: 'AULA',
    vendorId: 0x3554,
    productId: 0xfa07,
    productName: 'AULA-F87 5.0',
    model: 'F87 (Bluetooth 5.0)',
    link: 'bluetooth',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: { rgb: true },
    evidence:
      'bakiakyol/aula-f75-hub (MIT) and whiskey00/lumen75 (MIT) CDev3632 Bluetooth 5.0 protocol (3554:FA07)',
  },
  {
    brand: 'AULA',
    vendorId: 0x3554,
    productId: 0xfa07,
    model: 'F75 / F87 / F99 Bluetooth 5.0 (LE)',
    link: 'bluetooth',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: { rgb: true },
    evidence:
      'bakiakyol/aula-f75-hub (MIT), whiskey00/lumen75 (MIT) and issue #18 (AULA-F99 5.0): CDev3632 report 0x13 channel over Bluetooth LE',
  },
  {
    brand: 'AULA',
    vendorId: 0x3554,
    productId: 0xfa08,
    model: 'F75 / F87 / F99 Bluetooth 3.0',
    link: 'bluetooth',
    mcu: 'BY Tech (SinoWealth)',
    family: 'aula-receiver',
    status: 'community',
    hardware: { rgb: true },
    evidence:
      'whiskey00/lumen75 (MIT): CDev3632 report 0x13 channel over Bluetooth Classic (3554:FA08)',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0xa8a4,
    productId: 0x2255,
    model: 'AJ139 V2 MC mouse (cable)',
    link: 'usb',
    mcu: 'YJX',
    family: 'yjx-mouse',
    status: 'community',
    hardware: {},
    evidence:
      'Ripariav/Ajazz-AJ139V2MC-Linux-Driver (MIT): protocol captured from the vendor web configurator',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0xa8a5,
    productId: 0x2255,
    model: 'AJ139 V2 MC mouse (2.4 GHz receiver)',
    link: '2.4ghz',
    mcu: 'YJX',
    family: 'yjx-mouse',
    status: 'community',
    hardware: {},
    evidence:
      'Ripariav/Ajazz-AJ139V2MC-Linux-Driver (MIT): same protocol, separate settings from the cable',
  },
  // ---- AJAZZ AJ179 mouse (Rockeyxx/aj179-linux, MIT)
  {
    brand: 'AJAZZ',
    vendorId: 0x249a,
    productId: 0x5c2f,
    model: 'AJ179 mouse (2.4 GHz receiver)',
    link: '2.4ghz',
    mcu: 'AJAZZ Driver (X), type 105',
    family: 'aj179-mouse',
    status: 'community',
    hardware: { rgb: true },
    evidence: 'Rockeyxx/aj179-linux (MIT): vendor driver decompiled, settings checked on the mouse',
  },
  ...[0x5c2e, 0x5d2e, 0x5e2e].map((productId): CatalogEntry => ({
    brand: 'AJAZZ',
    vendorId: 0x248a,
    productId,
    model: 'AJ179 mouse (cable)',
    link: 'usb',
    mcu: 'AJAZZ Driver (X), type 105',
    family: 'aj179-mouse',
    status: 'community',
    hardware: { rgb: true },
    evidence: 'Rockeyxx/aj179-linux (MIT): vendor config.xml; same protocol as the receiver',
  })),
  // ---- AJAZZ AK992 (J0hnBloodborne/rea-jazz, MIT)
  {
    brand: 'AJAZZ',
    vendorId: 0x1a2c,
    productId: 0x9c00,
    model: 'AK992 (wired, single colour)',
    link: 'usb',
    mcu: 'SEMICO (Holtek-style 8-bit)',
    family: 'semico-lighting',
    status: 'community',
    hardware: { rgb: false },
    evidence:
      'J0hnBloodborne/rea-jazz (MIT): vendor app and firmware parser traced, lighting tested on the keyboard',
  },
  // ---- AULA F87S 8K (web-driver protocol)
  {
    brand: 'AULA',
    vendorId: 0x38a6,
    productId: 0x291a,
    model: 'WIN 60 SE',
    link: 'usb',
    mcu: 'PhotonLink (magnetic switches)',
    family: 'photonlink',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'AULA’s own web driver (A HUB, hub.aulacn.com): 64-byte reports on FF00:0001; USB numbers from an owner (issue #27)',
  },
  {
    brand: 'AULA',
    vendorId: 0x38a6,
    productId: 0x2908,
    model: 'F87S 8K',
    link: 'usb',
    mcu: 'AULA web-driver firmware',
    family: 'hub-aa55',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, encoder: true },
    evidence:
      'Dylan-1107/aula-f87s-hid (MIT): protocol and 87-key LED map verified on the keyboard',
  },
  {
    brand: 'AULA',
    vendorId: 0x0c45,
    productId: 0xfef9,
    model: 'F87S 8K 2.4 GHz receiver',
    link: '2.4ghz',
    mcu: 'AULA web-driver firmware',
    family: 'hub-aa55',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'Dylan-1107/aula-f87s-hid (MIT): same commands through the receiver (FF60:0061)',
  },
  // ---- AJAZZ’s own web driver: every board and receiver it opens
  ...AJAZZ_WEB.flatMap((row) => ajazzWebEntry(row) ?? []),
  ...MAKER_APP.map(makerAppEntry),
  // ---- AULA F108 Pro (parsiya/f108-pro, MIT): the AJAZZ Windows-driver protocol
  {
    brand: 'AULA',
    vendorId: 0x0c45,
    productId: 0x800a,
    productName: 'AULA F108Pro',
    model: 'F108 Pro (240×135 screen)',
    link: 'usb',
    mcu: 'Sonix (HFD80CP100)',
    family: 'sonix-feature',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, tft: true, encoder: true },
    definition: 'aula-f108-pro',
    evidence:
      'parsiya/f108-pro (MIT): vendor config.xml and key table; lighting, per-key, clock and screen tested on the keyboard',
  },
  {
    brand: 'AULA',
    vendorId: 0x0c45,
    productId: 0x800a,
    productName: 'AULA-NOVA75',
    model: 'NOVA75 (240×135 screen, knob)',
    link: 'usb',
    mcu: 'Sonix',
    family: 'sonix-feature',
    status: 'experimental',
    hardware: { rgb: true, perKeyRgb: true, tft: true, encoder: true },
    definition: 'aula-nova75',
    evidence:
      'Official AULA NOVA75 driver Beta 1.0.0.2: config.xml (0C45:800A "AULA-NOVA75", MI_00) and layouts/rgb-keyboard.xml (80 keys, screen 240×135 ≤107 frames, brightness/speed 0–6); same protocol as the owner-verified AK820 MAX PLUS',
  },
  // ---- Other boards of the same vendor program, each with its own model file
  ...SONIX_BOARDS.flatMap((b) =>
    b.names.map((productName): CatalogEntry => ({
      brand: b.brand,
      vendorId: b.vendorId,
      productId: b.productId,
      productName,
      model: `${b.model}${b.screen ? ` (${b.screen[0]}×${b.screen[1]} screen)` : ''}${b.ask ? '; the name is shared, so confirm the model' : ''}`,
      link: 'usb',
      mcu: 'Sonix',
      family: 'sonix-feature',
      status: 'community',
      hardware: {
        rgb: true,
        perKeyRgb: true,
        ...(b.screen ? { tft: true } : {}),
        ...(b.knob ? { encoder: true } : {}),
      },
      definition: b.id,
      evidence: `${b.driver}: USB identity, key table and level range; its program sends the command set of the AK820 MAX one`,
    })),
  ),
  // ---- RK screen and newer boards on the BY Tech platform
  {
    brand: 'RK',
    vendorId: 0x258a,
    productId: 0x01a2,
    model: 'M87 (screen, wired)',
    link: 'usb',
    mcu: 'BY Tech (SinoWealth SH68F90A)',
    family: 'by-tech',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, tft: true, encoder: true },
    evidence:
      'ElXreno/rk-m87-sync (MIT): CDevG5KB feature reports, screen clock tested on the keyboard; key layers, per-key colours and effects from RK’s own web driver (drive.rkgaming.com)',
  },
  {
    brand: 'RK',
    vendorId: 0x258a,
    productId: 0x0150,
    model: 'M87 2.4 GHz receiver',
    link: '2.4ghz',
    mcu: 'SinoWealth SH68F90A',
    family: 'rk-m87-receiver',
    status: 'community',
    hardware: { tft: true },
    evidence:
      'ElXreno/rk-m87-sync (MIT): CDev3632 report 0x13 with checksum; screen clock (SetScreenParam 0x0B) and link state (GetDongleStatus 0x07), run on an M87 receiver by the source',
  },
  {
    brand: 'RK',
    vendorId: 0x258a,
    productId: 0x0163,
    model: 'M75 (wired)',
    link: 'usb',
    mcu: 'BY Tech (SinoWealth)',
    family: 'by-tech',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, encoder: true },
    evidence:
      'Lightning-13/rk-m75 (MIT): feature report 9 × 520 B (CDevG5KB); key layers, per-key colours, effects and settings layout from RK’s own web driver (drive.rkgaming.com)',
  },
  ...RK_WEB_BOARDS.map(([productId, model]): CatalogEntry => ({
    brand: 'RK',
    vendorId: 0x258a,
    productId,
    model: `${model} (wired)`,
    link: 'usb',
    mcu: 'BY Tech (SinoWealth)',
    family: 'by-tech',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence:
      'RK’s own web driver (drive.rkgaming.com, protocol BeiYing): board entry, factory key layers, per-key colour table and effects; matched by USB ID',
  })),
  // ---- Razer (openrazer / OpenRGB, facts only)
  ...RAZER.map(([productId, model, link]): CatalogEntry => ({
    brand: 'Razer',
    vendorId: 0x1532,
    productId,
    model,
    link,
    mcu: 'Razer Chroma',
    family: 'razer-chroma',
    status: 'community',
    // The Lite has one colour zone; its LED matrix is not documented.
    hardware: { rgb: true, perKeyRgb: productId !== 0x0235 },
    evidence: `openrazer and OpenRGB (GPL-2.0, facts only): command set and transaction id per model${model.startsWith('Huntsman V3 Pro') ? '; switch settings from huntsman-v3-linux and huntsman-for-mac (GPL-3.0, facts only)' : ''}`,
  })),
  // ---- Wooting (WootingKb/wooting-rgb-sdk, MPL-2.0)
  ...WOOTING.map(([vendorId, productId, model]): CatalogEntry => ({
    brand: 'Wooting',
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: 'Wooting',
    family: 'wooting-rgb',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence: 'WootingKb/wooting-rgb-sdk (official, MPL-2.0)',
  })),
  // ---- Winbond (USB vendor 0416) gaming keyboards
  {
    brand: 'FL Esports',
    vendorId: 0x0416,
    productId: 0xc345,
    productName: 'Gaming Keyboard',
    model: 'MK870',
    link: 'usb',
    mcu: 'Winbond / Nuvoton',
    family: 'winbond-lighting',
    status: 'verified',
    hardware: { rgb: true, perKeyRgb: true },
    evidence:
      'Owner-verified from OpenKey (issue #13): lighting (every effect), per-key colours, base and FN1 key maps, all 10 macro slots and restore defaults; sleep time is still experimental. Commands from the official FL Esports driver V1.06.16 (0416:C345, Nuvoton M252); lighting matches 45 captures of the official app; descriptor FF1B:0091, report 1, 63 B',
  },
  {
    brand: 'Pulsar',
    vendorId: 0x0416,
    productId: 0xb23c,
    model: 'PCMK TKL (also sold as KT108 / Nautilus)',
    link: 'usb',
    mcu: 'Winbond / Nuvoton (NUC121)',
    family: 'winbond-lighting',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence:
      'Official FL Esports driver V1.06.16 device list (0416:B23C, NUC121); lighting and per-key packets tested on a PCMK TKL by DanielGibson (gist, facts only)',
  },
  {
    brand: 'AULA',
    vendorId: 0x2e3c,
    productId: 0xc365,
    model: 'WIN60 HE / WIN68 HE / KP-TE153 (Hall-effect)',
    link: 'usb',
    mcu: 'Winbond / Nuvoton Hall-effect (FF1B:0091)',
    family: 'winbond-lighting',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'Official AULA magnetic web driver (hed.aulacn.com/config/device.json) and sgtflixy/AulaControl: 0x0D info, 0x07 lighting read/write, 0x09 per-key RGB read/write, 0x21 per-key actuation and Rapid Trigger',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x0416,
    productId: 0x7372,
    model: 'AK820 MAX (NACODEX, magnetic)',
    link: 'usb',
    mcu: 'Nuvoton M484',
    family: 'winbond-lighting',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence:
      'lawnninja/ajazz820ctl (MIT), written for this keyboard: status, lighting, actuation, Rapid Trigger, key locks and the 6 × 22 key grid',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2132,
    model: 'Ace 68 Air III',
    link: 'usb',
    mcu: 'GL8KH-PRO (magnetic switches)',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): MCHOSE’s M HUB protocol, tried by that project on this keyboard with firmware 116',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x3024,
    model: 'Ace 68 V2 III',
    link: 'usb',
    mcu: 'GL8KH-PRO (magnetic switches)',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): reads, brightness and key colours tried by that project on this keyboard with firmware 116',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x300d,
    model: 'Mix 87 III',
    link: 'usb',
    mcu: 'GL8KH-PRO (magnetic switches)',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): reads tried by that project on this keyboard with firmware 1.22; writes were not tried',
  },
  {
    brand: 'Redragon',
    vendorId: 0x0416,
    productId: 0x7372,
    model: 'K721WRB',
    link: 'usb',
    mcu: 'Nuvoton M484 (magnetic switches)',
    family: 'm484',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): tried by that project on this keyboard with firmware V1_13_00',
  },
  {
    brand: 'Wraith',
    vendorId: 0x0416,
    productId: 0x7372,
    productName: 'Wraith W75',
    model: 'W75 V1',
    link: 'usb',
    mcu: 'Nuvoton M484 (magnetic switches)',
    family: 'm484',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): tried by that project on this keyboard with firmware V1.13.12',
  },
  {
    brand: 'AULA',
    vendorId: 0x1a2c,
    productId: 0x9cf4,
    model: 'F2067 (Aegis 2067usb)',
    link: 'usb',
    mcu: 'SEMICO',
    family: 'semico-lighting',
    status: 'community',
    hardware: { rgb: true },
    evidence:
      'progzone122/aegis-2067usb-protocol (GPL-3.0; facts only): the lighting report, captured from the maker’s program',
  },
  {
    brand: 'HHKB',
    vendorId: 0x04fe,
    productId: 0x0016,
    model: 'Studio (US layout)',
    link: 'usb',
    mcu: 'PFU',
    family: 'hhkb-studio',
    status: 'community',
    hardware: {},
    evidence:
      'yuja/hhkb-studio-tools (MIT; facts only), used on a real keyboard: packets, key grid, layers and profiles',
  },
  {
    brand: 'HHKB',
    vendorId: 0x04fe,
    productId: 0x0015,
    model: 'Studio (Japanese layout)',
    link: 'usb',
    mcu: 'PFU',
    family: 'hhkb-studio',
    status: 'community',
    hardware: {},
    evidence:
      'PFU’s HHKB Studio Keymap Tool 1.1.2 and public notes (facts only): model name; its key grid is not known',
  },
  {
    brand: 'G-COME',
    vendorId: 0x19f5,
    productId: 0xfe20,
    model: 'Raven68 HE',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'raven68',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'italobeckman/openraven (MIT; facts only): USB captures of the maker’s driver; changes were read back on a real keyboard',
  },
  {
    brand: 'G-COME',
    vendorId: 0x19f5,
    productId: 0xfed0,
    model: 'Raven61 HE',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'raven68',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'italobeckman/openraven (MIT; facts only): the maker’s driver treats it like the Raven68 HE; nobody has tried it',
  },
  {
    brand: 'G-COME',
    vendorId: 0x19f5,
    productId: 0xfeb1,
    model: 'ABT68',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'raven68',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'italobeckman/openraven (MIT; facts only): listed in the Raven driver, which treats it like the Raven68 HE; nobody has tried it',
  },
  {
    brand: 'HHKB',
    vendorId: 0x04fe,
    productId: 0x0022,
    model: 'Professional Hybrid (Japanese layout)',
    link: 'usb',
    mcu: 'PFU',
    family: 'topre',
    status: 'community',
    hardware: {},
    evidence:
      'team-mirae/openhhkb (CC0; facts only): packets of PFU’s keymap tool; both layers were read and written on a real keyboard',
  },
  {
    brand: 'HHKB',
    vendorId: 0x04fe,
    productId: 0x0020,
    model: 'Professional Hybrid',
    link: 'usb',
    mcu: 'PFU',
    family: 'topre',
    status: 'community',
    hardware: {},
    evidence:
      'team-mirae/openhhkb (CC0; facts only): PFU’s keymap tool lists the number; its key grid is not known',
  },
  {
    brand: 'HHKB',
    vendorId: 0x04fe,
    productId: 0x0021,
    model: 'Professional Hybrid (second number)',
    link: 'usb',
    mcu: 'PFU',
    family: 'topre',
    status: 'community',
    hardware: {},
    evidence:
      'team-mirae/openhhkb (CC0; facts only): PFU’s keymap tool lists the number; its key grid is not known',
  },
  {
    brand: 'Realforce',
    vendorId: 0x0853,
    productId: 0x031a,
    model: 'RC1 (Japanese layout)',
    link: 'usb',
    mcu: 'Topre',
    family: 'topre',
    status: 'community',
    hardware: {},
    evidence:
      'team-mirae/openhhkb (CC0; facts only): USB notes from a real keyboard; its key grid is not known',
  },
  {
    brand: 'Realforce',
    vendorId: 0x0853,
    productId: 0x031b,
    model: 'RC1 (US layout)',
    link: 'usb',
    mcu: 'Topre',
    family: 'topre',
    status: 'community',
    hardware: {},
    evidence:
      'team-mirae/openhhkb (CC0; facts only): read from the firmware; its key grid is not known',
  },
  {
    brand: 'Wuque Studio',
    vendorId: 0x1ca6,
    productId: 0x1b10,
    model: 'BABAO60 HE',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'wuque',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): replies recorded on a real keyboard',
  },
  {
    brand: 'Wuque Studio',
    vendorId: 0x36b5,
    productId: 0x75d4,
    model: 'BABAO80 HE',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'wuque',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): listed by the maker’s web app; its board number is not known, so OpenKey only reads it',
  },
  {
    brand: 'Wuque Studio',
    vendorId: 0x1ca6,
    productId: 0x1b09,
    model: 'ZOOM TIGA HE',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'wuque',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence:
      'OpenMouse’s keyboard-protocol notes (AGPL-3.0; facts only): listed by the maker’s web app; its board number is not known, so OpenKey only reads it',
  },
  {
    brand: 'Everglide',
    vendorId: 0x1ca6,
    productId: 0x300d,
    model: 'AE64 Max',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'wuque',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence: 'Fried-toofuu/AEcontrol (MIT; facts only): used by its author on a real AE64 Max',
  },
  {
    brand: 'Everglide',
    vendorId: 0x1ca6,
    productId: 0x300a,
    model: 'AE64 Pro',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'wuque',
    status: 'community',
    hardware: { rgb: true, hallEffect: true },
    evidence: 'Fried-toofuu/AEcontrol (MIT; facts only): used by its author on a real AE64 Pro',
  },
  {
    brand: 'SteelSeries',
    vendorId: 0x1038,
    productId: 0x161e,
    model: 'Apex Pro Mini',
    link: 'usb',
    mcu: 'SteelSeries',
    family: 'steelseries-apex',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'OpenKeyboard (captures of a wired Apex Pro Mini) and SignalRGB’s public plug-in, facts only',
  },
  {
    brand: 'SteelSeries',
    vendorId: 0x1038,
    productId: 0x1626,
    model: 'Apex Pro Mini Wireless',
    link: 'usb',
    mcu: 'SteelSeries',
    family: 'steelseries-apex',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence: 'SignalRGB’s public plug-in (facts only): lighting over the cable',
  },
  {
    brand: 'Kreo',
    vendorId: 0x320f,
    productId: 0x5055,
    productName: 'Kreo Hive RGB',
    model: 'Hive 75',
    link: 'usb',
    mcu: 'EVision',
    family: 'evision-v2',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, encoder: true },
    evidence: 'myaumyauverse/kreoctl (MIT): tested by its author on a real Hive 75',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2101,
    model: 'Ace 60',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2103,
    model: 'Ace 60 Pro',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x3002,
    model: 'Ace 60 Pro Nordic',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2112,
    model: 'Ace 60X (Esports)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2126,
    model: 'Ace 60X',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2114,
    model: 'Ace 68',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2116,
    model: 'Ace 68 Pro',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x3003,
    model: 'Ace 68 (Super)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2120,
    model: 'Ace 68 Air (Esports)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x300a,
    model: 'Ace 68 Air 2',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x3007,
    model: 'Ace 68 GT',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x3026,
    model: 'Ace 68 Turbo (16K)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x3028,
    model: 'Ace 68 Turbo (8K)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x303c,
    model: 'Ace 75',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x2021,
    model: 'G75 V2 (8K)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x2015,
    model: 'G87 V2 (8K)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2118,
    model: 'Jet 75',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol, tried by that project on a real Jet 75 II',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x211a,
    model: 'Jet 75 (Esports)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol, tried by that project on a real Jet 75 II',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x200e,
    model: 'K87S',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x3837,
    productId: 0x2020,
    model: 'K99 V3',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x2122,
    model: 'Mix 87',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'MCHOSE',
    vendorId: 0x41e4,
    productId: 0x211c,
    model: 'ZERO 75X',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'mchose',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'open-he-mchose (CC BY-SA 4.0, facts only): MCHOSE’s M HUB protocol; listed by the maker’s web app, not tried on this model',
  },
  {
    brand: 'Zuoya',
    vendorId: 0x19f5,
    productId: 0xfd50,
    model: 'HE30',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'raven68',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence: 'OpenHelity HE30 (MIT; facts only): tried by that project on a real Zuoya HE30',
  },
  {
    brand: 'Epomaker',
    vendorId: 0x19f5,
    productId: 0xfb27,
    model: 'HE30',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'raven68',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'OpenHelity HE30 (MIT; facts only): the same protocol and key picture as the Zuoya HE30; nobody has tried it',
  },
  {
    brand: 'Epomaker',
    vendorId: 0x19f5,
    productId: 0xfb4c,
    model: 'HE30 (second version)',
    link: 'usb',
    mcu: 'magnetic switches',
    family: 'raven68',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'OpenHelity HE30 (MIT; facts only): the same protocol and key picture as the Zuoya HE30; nobody has tried it',
  },
  {
    brand: 'Skyloong',
    vendorId: 0x1ea7,
    productId: 0x0907,
    model: 'GK61, GK64, GK68, GK84, GK87, GK96, SK61, SK64, SK71, SK87 …',
    link: 'usb',
    mcu: 'GK6X keyboard firmware',
    family: 'gk6x',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence:
      'GK6X command-line tool (MIT; facts only): used on real GK6X keyboards; 283 models are told apart by the number the keyboard gives',
  },
  {
    brand: 'Chilkey',
    vendorId: 0x1ca3,
    productId: 0x0701,
    model: 'Slice75 HE',
    link: 'usb',
    mcu: 'SparkLink KB2 Hall Effect',
    family: 'sparklink',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'mMobiusStrip/slice75he-native (MIT; facts only): used on a real Slice75 HE. Other makers use this USB number too, so OpenKey asks the keyboard for its layout first',
  },
  {
    brand: 'Chilkey',
    vendorId: 0x1ca3,
    productId: 0x0703,
    model: 'Slice75 HE',
    link: 'usb',
    mcu: 'SparkLink KB2 Hall Effect',
    family: 'sparklink',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'mMobiusStrip/slice75he-native (MIT; facts only): used on a real Slice75 HE. Other makers use this USB number too, so OpenKey asks the keyboard for its layout first',
  },
  {
    brand: 'Chilkey',
    vendorId: 0x1ca3,
    productId: 0x0d01,
    model: 'Slice75 HE',
    link: 'usb',
    mcu: 'SparkLink KB2 Hall Effect',
    family: 'sparklink',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'mMobiusStrip/slice75he-native (MIT; facts only): used on a real Slice75 HE. Other makers use this USB number too, so OpenKey asks the keyboard for its layout first',
  },
  {
    brand: 'Chilkey',
    vendorId: 0x1ca5,
    productId: 0x0701,
    model: 'Slice75 HE',
    link: 'usb',
    mcu: 'SparkLink KB2 Hall Effect',
    family: 'sparklink',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'mMobiusStrip/slice75he-native (MIT; facts only): used on a real Slice75 HE. Other makers use this USB number too, so OpenKey asks the keyboard for its layout first',
  },
  {
    brand: 'AJAZZ',
    vendorId: 0x1ca6,
    productId: 0x5407,
    model: 'AK680 V3',
    link: 'usb',
    mcu: 'XSYD Hub (magnetic switches)',
    family: 'xsyd',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'The maker’s own web page (hub.xsyd.top; facts only): 64-byte reports on FFB0:0001; USB numbers and channels from an owner (issue #32)',
  },
  // ---- EVision firmware boards (OpenRGB, facts only)
  {
    brand: 'AJAZZ',
    vendorId: 0x320f,
    productId: 0x505b,
    model: 'AK820 wired RGB (Moon switches, knob)',
    link: 'usb',
    mcu: 'Sonix (EVision firmware, VS11K28A)',
    family: 'evision',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, encoder: true },
    evidence:
      'Official AJAZZ "AK820 wired RGB" driver V1.0: its firmware updater targets 320F:505B (firmware 0103, bootloader 0C45:7687) and its keyboard picture gives the 82 LED indices; the identity is in OpenRGB’s EVision list (GPL-2.0, facts only)',
  },
  ...EVISION.map(([vendorId, productId]): CatalogEntry => ({
    brand: 'EVision (Redragon, Glorious, AJAZZ …)',
    vendorId,
    productId,
    model: `EVision keyboard ${vendorId.toString(16).toUpperCase().padStart(4, '0')}:${productId.toString(16).toUpperCase().padStart(4, '0')}`,
    link: 'usb',
    mcu: 'Sonix (EVision firmware)',
    family: 'evision',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB EVisionKeyboardController (GPL-2.0, facts only)',
  })),
  ...EVISION_V2.map(([brand, vendorId, productId, model]): CatalogEntry => ({
    brand,
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: 'EVision firmware, second generation',
    family: 'evision-v2',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB EVisionV2KeyboardController (GPL-2.0, facts only)',
  })),
  // ---- ENDORFY boards with the same firmware, each by cable and through its receiver
  ...ENDORFY_BOARDS.flatMap((b) => {
    const entry = (productId: number, link: CatalogEntry['link']): CatalogEntry => ({
      brand: b.brand,
      vendorId: b.vendorId,
      productId,
      model: link === 'usb' ? b.model : `${b.model}, 2.4 GHz receiver`,
      link,
      mcu: 'EVision firmware, second generation',
      family: 'evision-v2',
      status: 'community',
      hardware: { rgb: true, perKeyRgb: true },
      evidence:
        b.brand === 'ENDORFY'
          ? 'ENDORFY’s own programs: USB identity, key picture and commands (facts only)'
          : 'cocoKoniQ/signalrgb-spc-gear (MIT)',
    });
    return [entry(b.productId, 'usb'), ...(b.receiverId ? [entry(b.receiverId, '2.4ghz')] : [])];
  }),
  // ---- Direct-lighting boards documented by OpenRGB (facts only)
  {
    brand: 'A4Tech',
    vendorId: 0x09da,
    productId: 0xfa10,
    model: 'Bloody B820R',
    link: 'usb',
    mcu: 'A4Tech',
    family: 'bloody-b820r',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB A4TechController/BloodyB820RController (GPL-2.0, facts only)',
  },
  ...HYPERX.map(([vendorId, productId, model, family, controller]): CatalogEntry => ({
    brand: 'HyperX',
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: 'HyperX',
    family,
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: `OpenRGB ${controller} (GPL-2.0, facts only)`,
  })),
  ...(
    [
      [0x0348, 'One 2 RGB / Shine 7'],
      [0x0356, 'One 2 RGB TKL'],
    ] as const
  ).map(([productId, model]): CatalogEntry => ({
    brand: 'Ducky',
    vendorId: 0x04d9,
    productId,
    model,
    link: 'usb',
    mcu: 'Holtek',
    family: 'ducky-rgb',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB DuckyKeyboardController (GPL-2.0, facts only)',
  })),
  ...COOLER_MASTER.map(([productId, model]): CatalogEntry => ({
    brand: 'Cooler Master',
    vendorId: 0x2516,
    productId,
    model,
    link: 'usb',
    mcu: 'Cooler Master',
    family: 'cooler-master',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB CoolerMasterController (GPL-2.0, facts only)',
  })),
  {
    brand: 'XPG',
    vendorId: 0x125f,
    productId: 0x9418,
    model: 'Summoner',
    link: 'usb',
    mcu: 'XPG',
    family: 'xpg-summoner',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB XPGSummonerKeyboardController (GPL-2.0, facts only)',
  },
  {
    brand: 'HYTE',
    vendorId: 0x3402,
    productId: 0x0300,
    model: 'Keeb TKL',
    link: 'usb',
    mcu: 'HYTE',
    family: 'hyte-keeb-tkl',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB HYTEKeyboardController (GPL-2.0, facts only)',
  },
  ...STEELSERIES.map(([productId, model, link]): CatalogEntry => ({
    brand: 'SteelSeries',
    vendorId: 0x1038,
    productId,
    model,
    link,
    mcu: 'SteelSeries',
    family: 'steelseries-apex',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: model.includes('Pro') },
    evidence: 'OpenRGB SteelSeriesApexController (GPL-2.0, facts only)',
  })),
  ...LOGITECH.map(([productId, model, link]): CatalogEntry => ({
    brand: 'Logitech',
    vendorId: 0x046d,
    productId,
    model,
    link,
    mcu: 'Logitech HID++ 2.0',
    family: 'logitech-hidpp',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'Solaar and OpenRGB LogitechController (GPL-2.0, facts only)',
  })),
  {
    brand: 'Dareu',
    vendorId: 0x372e,
    productId: 0x1083,
    model: 'COOL 68',
    link: 'usb',
    mcu: 'BY Tech v3 (ARM32 Hall-effect)',
    family: 'by-tech-v3',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'Official Dareu magnetic web driver (driver.dareu.com/magnetic, kb_by_v3_wired / ARM32_HID_68; report 9, 63 B)',
  },
  {
    brand: 'Dareu',
    vendorId: 0x372e,
    productId: 0x10e1,
    model: 'COOL 68 Series',
    link: 'usb',
    mcu: 'BY Tech v3 (ARM32 Hall-effect)',
    family: 'by-tech-v3',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'Official Dareu magnetic web driver (driver.dareu.com/magnetic, kb_by_v3_wired / ARM32_HID_68; report 9, 63 B)',
  },
  ...(
    [
      [0x372e, 0x1058, 'C60 / C61 HE'],
      [0x372e, 0x1042, 'C60 / C61 HE (rev 2)'],
      [0x093a, 0x522c, 'C60 / C61 HE (PixArt)'],
    ] as const
  ).map(([vendorId, productId, model]): CatalogEntry => ({
    brand: 'RK',
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: 'BY Tech v3 (ARM32 Hall-effect)',
    family: 'by-tech-v3',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'BY Tech v3 ARM32_HID_61 device table in the official magnetic web driver (driver.dareu.com/magnetic, kb_by_v3_wired; report 9, 63 B)',
  })),
  ...DAREU_TG.map(([productId, model, hallEffect, fwType]): CatalogEntry => ({
    brand: 'Dareu',
    vendorId: 0x260d,
    productId,
    model,
    link: 'usb',
    mcu: fwType === 1 ? 'Dareu HS (HiSilicon)' : hallEffect ? 'Dareu TG (Hall-effect)' : 'Dareu TG',
    family: 'dareu-tg',
    status: 'community',
    hardware: { rgb: true, ...(hallEffect ? { hallEffect: true } : {}) },
    evidence:
      'Official Dareu All-in-One WEB driver (dr.dareu.com): 64-byte feature reports on 0x0C:0x01 (report 0 / report 10 for HS)',
  })),
  ...CORSAIR_CUE.map(([productId, model]): CatalogEntry => ({
    brand: 'Corsair',
    vendorId: 0x1b1c,
    productId,
    model,
    link: 'usb',
    mcu: 'Corsair Legacy CUE',
    family: 'corsair-cue',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: productId !== 0x1b3d },
    evidence: 'ckb-next and OpenRGB CorsairPeripheralController (GPL-2.0, facts only)',
  })),
  ...CORSAIR_BRAGI.map(([productId, model]): CatalogEntry => ({
    brand: 'Corsair',
    vendorId: 0x1b1c,
    productId,
    model,
    link: 'usb',
    mcu: 'Corsair Bragi V2 / AXON',
    family: 'corsair-bragi',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'OpenRGB CorsairPeripheralV2Controller (GPL-2.0, facts only)',
  })),
  ...ASUS_ROG.map(([productId, model, link, perLed]): CatalogEntry => ({
    brand: 'ASUS',
    vendorId: 0x0b05,
    productId,
    model,
    link,
    mcu: 'ASUS Aura USB',
    family: 'asus-rog',
    status: 'community',
    hardware: { rgb: true, ...(perLed ? { perKeyRgb: true } : {}) },
    evidence: 'OpenRGB AsusAuraKeyboardController (GPL-2.0, facts only)',
  })),
  ...DRUNKDEER.map(([productId, model]): CatalogEntry => ({
    brand: 'DrunkDeer',
    vendorId: 0x19f5,
    productId,
    model,
    link: 'usb',
    mcu: 'DrunkDeer (magnetic switches)',
    family: 'drunkdeer',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence: 'DrunkDeer’s own web app (drunkdeer-antler.com): 64-byte 55/AA reports on 0001:0000',
  })),
  ...DRUNKDEER_CLASSIC.map(([vendorId, productId, model]): CatalogEntry => ({
    brand: 'DrunkDeer',
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: 'DrunkDeer first series (magnetic switches)',
    family: 'drunkdeer-classic',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence: 'DrunkDeer’s own web app (drunkdeer-antler.com): report 4 (63 B) on FF00:0000',
  })),
  ...NUPHY_HE.map(([productId, model]): CatalogEntry => ({
    brand: 'NuPhy',
    vendorId: 0x19f5,
    productId,
    model,
    link: 'usb',
    mcu: 'NuPhy HE (magnetic switches)',
    family: 'drunkdeer',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence: 'NuPhy’s own web app (drive.nuphy.io): 64-byte 55/AA reports on 0001:0000',
  })),
  ...NUPHY_U1.map(([productId, model]): CatalogEntry => ({
    brand: 'NuPhy',
    vendorId: 0x19f5,
    productId,
    model,
    link: 'usb',
    mcu: 'NuPhy U1',
    family: 'nuphy-u1',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence: 'NuPhy’s own web app (drive.nuphy.io): scrambled 64-byte 55/AA reports on 0001:0000',
  })),
  ...LIGHTING_BOARDS.map(
    ([brand, vendorId, productId, model, family, controller, zones]): CatalogEntry => ({
      brand,
      vendorId,
      productId,
      model,
      link: 'usb',
      mcu: brand,
      family,
      status: 'community',
      hardware: { rgb: true, ...(zones ? {} : { perKeyRgb: true }) },
      evidence: `OpenRGB ${controller} (GPL-2.0, facts only)`,
    }),
  ),
  ...ROYUAN_WEB_BOARDS.map(([vendorId, productId, brand, model, hallEffect]): CatalogEntry => ({
    brand,
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: hallEffect ? 'ROYUAN RY5088 / gen2 (Hall-effect)' : 'ROYUAN (RongYuan)',
    family: 'royuan',
    status: 'community',
    hardware: { rgb: true, ...(hallEffect ? { hallEffect: true } : {}) },
    evidence:
      'Official MonsGeek / Akko and ROYUAN web drivers (web.monsgeek.com, iotdriver.qmk.top): 64-byte feature reports on 0xFFFF',
  })),
  ...CHERRY.map(([productId, model, perKey]): CatalogEntry => ({
    brand: 'Cherry',
    vendorId: 0x046a,
    productId,
    model,
    link: 'usb',
    mcu: 'Cherry 0xFF1C',
    family: 'cherry-rgb',
    status: 'community',
    hardware: { rgb: true, ...(perKey ? { perKeyRgb: true } : {}) },
    evidence: 'OpenRGB CherryKeyboardController & skraus-dev/cherryrgb-rs (facts only)',
  })),
  ...ROCCAT_VULCAN.map(([vendorId, productId, brand, model, perKey]): CatalogEntry => ({
    brand,
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: 'Roccat Vulcan HID',
    family: 'roccat-vulcan',
    status: 'community',
    hardware: { rgb: true, ...(perKey ? { perKeyRgb: true } : {}) },
    evidence: 'OpenRGB RoccatVulcanKeyboardController (GPL-2.0, facts only)',
  })),
  ...FNATIC_STREAK.map(([productId, model, perKey]): CatalogEntry => ({
    brand: 'Fnatic',
    vendorId: 0x2f0e,
    productId,
    model,
    link: 'usb',
    mcu: 'Fnatic Streak HID',
    family: 'fnatic-streak',
    status: 'community',
    hardware: { rgb: true, ...(perKey ? { perKeyRgb: true } : {}) },
    evidence: 'OpenRGB FnaticStreakController / leddy (GPL-2.0, facts only)',
  })),
  ...MOUNTAIN_EVEREST.map(([productId, model]): CatalogEntry => ({
    brand: 'Mountain',
    vendorId: 0x3282,
    productId,
    model,
    link: 'usb',
    mcu: productId === 0x0001 ? 'Mountain Everest HID' : 'Mountain Everest 60 HID',
    family: 'mountain-everest',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence:
      'OpenRGB MountainKeyboardController & Mountain60KeyboardController (GPL-2.0, facts only)',
  })),
  ...(
    [
      [0x1601, 'RK SparkLink HE (1601)'],
      [0x1602, 'RK SparkLink HE (1602)'],
      [0x1603, 'RK SparkLink HE (1603)'],
      [0x160c, 'RK SparkLink HE (160C)'],
      [0x160d, 'RK SparkLink HE (160D)'],
      [0x1618, 'RK SparkLink HE (1618)'],
      [0x1607, 'RK C87 HE'],
      [0x1609, 'RK C61 HE'],
      [0x1617, 'RK C61 HE (ES)'],
      [0x161a, 'RK C61 HE (FR)'],
      [0x1605, 'RK C68 HE'],
      [0x1616, 'RK C68 HE V2'],
      [0x1612, 'RK C68 HE (FR)'],
      [0x1613, 'RK C68 HE (DE)'],
      [0x1614, 'RK C68 HE (ES)'],
      [0x1615, 'RK C68 HE (JP)'],
      [0x1606, 'RK C84 HE'],
      [0x1604, 'RK C98 HE'],
      [0x160e, 'RK C98 HE (DE)'],
      [0x160f, 'RK C98 HE (FR)'],
      [0x1610, 'RK C98 HE (ES)'],
      [0x1611, 'RK C98 HE (JP)'],
      [0x1608, 'RK C96 HE'],
      [0x160b, 'RK X87 HE'],
      [0x160a, 'RK M75 HE'],
      [0x1619, 'RK M75 HE (UK)'],
      [0x161b, 'RK M75 HE (ES)'],
    ] as const
  ).map(([productId, model]): CatalogEntry => ({
    brand: 'Royal Kludge',
    vendorId: 0x1ca2,
    productId,
    model,
    link: 'usb',
    mcu: 'SparkLink KB2 Hall Effect',
    family: 'sparklink',
    status: 'experimental',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'Official Royal Kludge WebHID configurators (drive.rkgaming.com & drive2.rkgaming.com): SparkLink KB2 0xFFA0/0x0001 protocol (exact micron actuation/RT, RGB, Per-Key RGB, keymaps, 8000 Hz polling, 4 profiles)',
  })),
  ...(
    [
      [0x1053, 'MAD60 HE', true],
      [0x1054, 'MAD60 HE RGB', false],
      [0x1055, 'MAD60 HE Ultra', false],
      [0x1056, 'MAD60 HE Limited', false],
      [0x105d, 'MAD60', false],
      [0x10ad, 'MAD60 Pro', false],
      [0x1120, 'MAD60 HE V2', false],
      [0x10f6, 'MAD Light 60 HE', false],
      [0x110b, 'MAD63 HE', false],
      [0x112a, 'Z60 HE', false],
      [0x1057, 'MAD68 HE', false],
      [0x1058, 'MAD68 HE RGB', true],
      [0x1059, 'MAD68 HE Ultra', false],
      [0x105a, 'MAD68 HE Limited', false],
      [0x10a7, 'MAD68 R', false],
      [0x10d6, 'MAD68 Pro', false],
      [0x1123, 'MAD68 HE V2', false],
      [0x1144, 'MAD Light 68 HE', false],
      [0x1136, 'Z68 HE', false],
      [0x1139, 'MAG68 HE', false],
      [0x10a3, 'FIRE68 HE', false],
      [0x10a9, 'FIRE68 HE (Rev 2)', false],
      [0x10aa, 'FIRE68 Pro HE', false],
      [0x10a4, 'FIRE68 Ultra HE', false],
      [0x10ab, 'FIRE68 Ultra HE (Rev 2)', false],
    ] as const
  ).map(([productId, model, hwVerified]): CatalogEntry => ({
    brand: 'MADLIONS',
    vendorId: 0x373b,
    productId,
    model,
    link: 'usb',
    mcu: 'FGG / MADLIONS HE (VIA v9 + 0x96)',
    family: 'madlions',
    status: hwVerified ? 'community' : 'experimental',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'NasirA1991/madlions-control (MIT): 32B 0xFF60/0x61 Hall-effect actuation, RT, RGB, Per-Key RGB & keymaps',
  })),
  {
    brand: 'MADLIONS',
    vendorId: 0x373b,
    productId: 0x107d,
    model: 'MAD Smart',
    link: 'usb',
    mcu: 'FGG / MADLIONS HE (VIA v9 + 0x96)',
    family: 'unknown',
    status: 'research',
    hardware: { rgb: true, perKeyRgb: true, hallEffect: true },
    evidence:
      'NasirA1991/madlions-control (MIT) lists it as a 5 × 6 macro pad with the MADLIONS protocol; what its keys are is not published',
  },
  ...(
    [
      [0x5055, 'GMK87 (Wired LCD)', 'usb'],
      [0x5088, 'GMK87 (2.4 GHz LCD)', '2.4ghz'],
    ] as const
  ).map(([productId, model, link]): CatalogEntry => ({
    brand: 'Zuoya',
    vendorId: 0x320f,
    productId,
    model,
    link,
    mcu: 'GMK87 LCD Controller (0xFF1C)',
    family: 'gmk87',
    status: 'community',
    hardware: { rgb: true, tft: true },
    evidence:
      'misaid/gmk87-tauri-app (MIT): 240×135 RGB565BE LCD, BCD clock sync, 19 underglow modes & Win lock',
  })),
  ...(
    [
      [0xc331, 'G810 Orion Spectrum', true],
      [0xc337, 'G810 Orion Spectrum (Rev 2)', true],
      [0xc339, 'G Pro Mechanical', true],
      [0xc33c, 'G513 Carbon / Silver RGB', true],
      [0xc342, 'G512 Carbon / SE RGB', true],
      [0xc330, 'G410 Atlas Spectrum', true],
      [0xc333, 'G610 Orion Brown / Red', true],
      [0xc338, 'G610 Orion (Rev 2)', true],
      [0xc32b, 'G910 Orion Spark', true],
      [0xc335, 'G910 Orion Spectrum', true],
      [0xc336, 'G213 Prodigy', false],
      [0xc33a, 'G413 Carbon / Silver', false],
    ] as const
  ).map(([productId, model, perKey]): CatalogEntry => ({
    brand: 'Logitech',
    vendorId: 0x046d,
    productId,
    model,
    link: 'usb',
    mcu: 'Logitech G-Series Wired RGB',
    family: 'logitech-gled',
    status: 'community',
    hardware: { rgb: true, ...(perKey ? { perKeyRgb: true } : {}) },
    evidence: 'MatMoul/g810-led (GPL-3.0, protocol facts only): 0x11/0x12 HID LED reports',
  })),
  ...(
    [
      [0x1968, 'AW410K RGB Mechanical'],
      [0x1830, 'AW510K Low-Profile RGB'],
    ] as const
  ).map(([productId, model]): CatalogEntry => ({
    brand: 'Alienware',
    vendorId: 0x04f2,
    productId,
    model,
    link: 'usb',
    mcu: 'Alienware RGB HID',
    family: 'alienware-rgb',
    status: 'community',
    hardware: { rgb: true, perKeyRgb: true },
    evidence:
      'BusyBeaverSoftware/k-rgb (GPL-2.0, protocol facts only): 64B output + feature RGB reports',
  })),
  ...(
    [
      [0x046a, 0x012d, 'Cherry', 'MX 8.2 TMR HE', true],
      [0x046a, 0x0141, 'Cherry', 'K5 HE', true],
      [0x0db0, 0x32c0, 'MSI', 'STRIKE 700 HE', true],
      [0x0db0, 0xebbe, 'MSI', 'STRIKE 700 HE (Wireless)', true],
      [0x145f, 0x0379, 'Trust', 'GXT 873 Acira', false],
      [0x145f, 0x038d, 'Trust', 'GXT 1873 Revyn', false],
      [0x145f, 0x03b3, 'Trust', 'Acira (Rev 2)', false],
      [0x3151, 0x4002, 'Akko', '3098B / MOD003 / YUNZII YZ1', false],
      [0x3151, 0x5033, 'ABKO', 'AR87G / GV10M-8K', false],
      [0x3151, 0x5041, 'SPM', 'PL87WA / PL108W / GKG108', false],
      [0x3151, 0x504c, 'Akko', '5075 V3 / 5087 V3 / XinMeng S87 Pro', false],
      [0x3151, 0x5054, 'VGN / Epomaker', 'Neon75 HE / Epomaker HE75 V2', true],
      [0x3151, 0x5056, 'MonsGeek', 'MG108B / MKB GMK80 / ROYUAN Gen2 HE', true],
      [0x3151, 0x9016, 'Kysona', 'KM82 HE Master', true],
      [0x374a, 0xa213, 'VKMS', 'VK MAG75 Lite HE', true],
      [0x374a, 0xa216, 'VKMS', 'VK MAG75 Pro HE', true],
      [0x374a, 0xa225, 'VKMS', 'VK MAG68 / NB68 HE', true],
      [0x374a, 0xa233, 'VKMS', 'VK MAG68 Max HE', true],
      [0x374a, 0xa236, 'VKMS', 'NB68 Max HE', true],
      [0x374a, 0xa250, 'VKMS', 'VK 75 Pro / Max', false],
      [0x374a, 0xa260, 'VKMS', 'VK 99 Max / Ultra', false],
    ] as const
  ).map(([vendorId, productId, brand, model, he]): CatalogEntry => ({
    brand,
    vendorId,
    productId,
    model,
    link: 'usb',
    mcu: he ? 'ROYUAN Gen2 / RY5088 Hall Effect' : 'ROYUAN Gen2 / YC500',
    family: 'royuan',
    status: 'experimental',
    hardware: { rgb: true, ...(he ? { hallEffect: true } : {}) },
    evidence: 'dniminenn/sharkfin (GPL-3.0, USB ID facts only): ROYUAN gen2/yc500 registry',
  })),
];

const nameKey = (e: { vendorId: number; productId: number; productName?: string }) =>
  `${e.vendorId}:${e.productId}:${e.productName ?? ''}`;

/**
 * Three keyboards of the makers' app carry the exact USB name of a keyboard with the older firmware
 * (AK820 MAX, AK870 V2, Epomaker TH108). The row with the known model stays; the adapter then asks
 * before it sends anything.
 */
const olderNames = new Set(
  ENTRIES.filter((e) => e.family !== 'sonix-aa55' && e.productName).map(nameKey),
);

export const CATALOG: readonly CatalogEntry[] = ENTRIES.filter(
  (e) => e.evidence !== MAKER_EVIDENCE || !olderNames.has(nameKey(e)),
);

/** All catalogue entries for an identity. Several entries mean the identity is shared. */
export function lookupCatalogAll(identity: {
  vendorId: number;
  productId: number;
  productName: string;
}): CatalogEntry[] {
  const byId = CATALOG.filter(
    (e) => e.vendorId === identity.vendorId && e.productId === identity.productId,
  );
  const exact = byId.filter((e) => e.productName === identity.productName.trim());
  return exact.length ? exact : byId.filter((e) => !e.productName);
}

/**
 * The catalogue entry naming this identity, or undefined when none or several match. A shared
 * VID:PID (e.g. 258A:010C) is never resolved to one model.
 */
export function lookupCatalog(identity: {
  vendorId: number;
  productId: number;
  productName: string;
}): CatalogEntry | undefined {
  const all = lookupCatalogAll(identity);
  return all.length === 1 ? all[0] : undefined;
}
