import { languageName, thockLayoutId } from './layouts/sonix.js';
import type { ThockLanguage, ThockShape } from './layouts/sonix.js';

/**
 * Keyboards that speak the AJAZZ Windows-driver protocol (`sonix-feature`) and name themselves on
 * USB. AJAZZ, AULA, Epomaker, Feker and others ship the same vendor program with a different model
 * file; each row below is one of those files: USB identity, product string, screen and level range.
 * Command sets of the programs were compared with the AK820 MAX PLUS one, which is verified on
 * hardware. The key positions are in layouts/sonix.ts.
 */
export interface SonixBoard {
  id: string;
  brand: string;
  model: string;
  vendorId: number;
  productId: number;
  /** USB product strings of the board on the cable. */
  names: readonly string[];
  /** Width, height and the most frames the vendor program uploads; absent without a screen. */
  screen?: readonly [width: number, height: number, frames: number];
  /** Highest brightness and speed step, 5 on most boards. */
  levels?: number;
  /** Highest speed step where it differs from the brightness. */
  speeds?: number;
  /** The vendor's picture of the board shows a knob or volume wheel. */
  knob?: true;
  /** The name is one several AJAZZ keyboards could carry, so the owner confirms the model. */
  ask?: true;
  /** Vendor program the row comes from. */
  driver: string;
  /** Key picture, when it is not the board’s own: one shape sold under several USB IDs. */
  layout?: string;
  /**
   * ENDORFY’s build of the firmware: commands go to the keyboard interface itself (`0001:0006`),
   * there is one layer of keys, and the settings packet has other fields.
   */
  endorfy?: true;
  /** ENDORFY's manual of the board: its Caps Lock key turns white while Caps Lock is on. */
  whiteCapsLock?: true;
}

const UPGEAR = 'Epomaker Upgear Driver 1.0.0.3';
const FEKER = 'FEKER Driver 1.0.0.0';
const GALAXY = 'Galaxy80 Driver 1.0.0.8';
const AK870_V2 = 'AJAZZ AK870 V2 Driver 1.0.0.0';

const SONIX = 0x0c45;
/** Apple’s vendor ID, which many keyboards and receivers use without being Apple products. */
const APPLE = 0x05ac;

const ENDORFY = 0x3299;
type Thock = readonly [
  shape: ThockShape,
  model: string,
  name: string,
  boards: readonly (readonly [pid: number, language: ThockLanguage, keycaps?: string])[],
];
/** ENDORFY names every language alike on USB; only the product ID tells them apart. */
const THOCK_WIRELESS: readonly Thock[] = [
  [
    '75',
    'Thock 75% Wireless',
    'Thock 75% Wireless Keyboard',
    [
      [0x003a, 'us'],
      [0x0073, 'us', 'pudding'],
      [0x0090, 'no'],
      [0x0081, 'de'],
      [0x0082, 'de', 'pudding'],
      [0x0083, 'de', 'white pudding'],
      [0x0089, 'cz'],
      [0x0097, 'hu'],
      [0x009e, 'it'],
    ],
  ],
  [
    'tkl',
    'Thock TKL Wireless',
    'Thock TKL Wireless Keyboard',
    [
      [0x0070, 'us'],
      [0x0074, 'us', 'pudding'],
      [0x0091, 'no'],
      [0x007d, 'de'],
      [0x007f, 'de', 'pudding'],
      [0x008a, 'cz'],
      [0x0098, 'hu'],
      [0x009f, 'it'],
    ],
  ],
  [
    'compact',
    'Thock Compact Wireless',
    'Thock Compact Keyboard',
    [
      [0x0037, 'us'],
      [0x008f, 'no'],
      [0x0084, 'de', 'black pudding'],
      [0x0086, 'de', 'pudding'],
      [0x0088, 'cz'],
      [0x0096, 'hu'],
      [0x009d, 'it'],
    ],
  ],
  [
    'full',
    'Thock Wireless',
    'Thock Wireless Keyboard',
    [
      [0x003d, 'us'],
      [0x0075, 'us', 'pudding'],
    ],
  ],
];

export const SONIX_BOARDS: readonly SonixBoard[] = [
  ...THOCK_WIRELESS.flatMap(([shape, model, name, boards]) =>
    boards.map(([productId, language, keycaps]): SonixBoard => ({
      id: ['endorfy-thock', shape, 'wireless', language, ...(keycaps?.split(' ') ?? [])].join('-'),
      brand: 'ENDORFY',
      model: `${model} (${languageName(language)}${keycaps ? `, ${keycaps} keycaps` : ''})`,
      vendorId: ENDORFY,
      productId,
      names: [name],
      ...(shape === '75' || shape === 'full' ? { knob: true, whiteCapsLock: true } : {}),
      ...(shape === 'compact' ? { speeds: 4 } : {}),
      driver: 'ENDORFY Thock Wireless Driver',
      layout: thockLayoutId(shape, language),
      endorfy: true,
    })),
  ),
  {
    id: 'ajazz-aks075',
    brand: 'AJAZZ',
    model: 'AKS075',
    vendorId: SONIX,
    productId: 0x8009,
    names: ['AKS075'],
    screen: [128, 128, 255],
    levels: 6,
    driver: 'AJAZZ AKS075 Driver 1.0.0.2',
  },
  {
    id: 'ajazz-ak870-v2',
    brand: 'AJAZZ',
    model: 'AK870 V2',
    vendorId: SONIX,
    productId: 0x8006,
    names: ['AJAZZ KEYBOARD'],
    ask: true,
    driver: AK870_V2,
  },
  {
    id: 'ajazz-ak870-v2-screen',
    brand: 'AJAZZ',
    model: 'AK870 V2 with screen',
    vendorId: SONIX,
    productId: 0x8009,
    names: ['AJAZZ KEYBOARD'],
    screen: [240, 135, 141],
    ask: true,
    knob: true,
    driver: AK870_V2,
  },
  {
    id: 'aula-f75-max',
    brand: 'AULA',
    model: 'F75 Max',
    vendorId: SONIX,
    productId: 0x800a,
    names: ['AULA F75Max'],
    screen: [128, 128, 255],
    knob: true,
    driver: 'AULA F75 Max Driver 1.0.0.5',
  },
  {
    id: 'aula-f75-max-iso-de',
    brand: 'AULA',
    model: 'F75 Max (German ISO)',
    vendorId: SONIX,
    productId: 0x80b1,
    names: ['AULA F75Max'],
    screen: [128, 128, 255],
    knob: true,
    driver: 'AULA F75MAX ISO Driver 2.0.0.2',
  },
  {
    id: 'aula-ea75-max',
    brand: 'AULA',
    model: 'EA75 MAX',
    vendorId: SONIX,
    productId: 0x800a,
    names: ['AULA EA75MAX'],
    screen: [135, 240, 141],
    knob: true,
    driver: 'EA75MAX Driver 1.0.0.0',
  },
  {
    id: 'epomaker-ea75',
    brand: 'Epomaker',
    model: 'EA75',
    vendorId: SONIX,
    productId: 0x8006,
    names: ['EPOMAKER EA75'],
    knob: true,
    driver: 'EPOMAKER EA75 Driver 1.0.0.2',
  },
  {
    id: 'epomaker-ek68',
    brand: 'Epomaker',
    model: 'EK68',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['EK68'],
    knob: true,
    driver: 'EPOMAKER EK68 Driver 1.1',
  },
  {
    id: 'epomaker-ek68-iso',
    brand: 'Epomaker',
    model: 'EK68 (UK ISO)',
    vendorId: APPLE,
    productId: 0x0250,
    names: ['EK68'],
    knob: true,
    driver: 'EPOMAKER EK68 ISO Driver',
  },
  {
    id: 'epomaker-g84-pro',
    brand: 'Epomaker',
    model: 'G84 Pro',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Epomaker G84 Pro'],
    screen: [320, 170, 75],
    knob: true,
    driver: UPGEAR,
  },
  {
    id: 'epomaker-he75-tri',
    brand: 'Epomaker',
    model: 'HE75 Tri',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Epomaker HE75 Tri Keyboard'],
    knob: true,
    driver: UPGEAR,
  },
  {
    id: 'epomaker-th99',
    brand: 'Epomaker',
    model: 'TH99',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['EPOMAKER TH99 Keyboard'],
    driver: UPGEAR,
  },
  {
    id: 'epomaker-th99-iso-de',
    brand: 'Epomaker',
    model: 'TH99 (German ISO)',
    vendorId: APPLE,
    productId: 0x0250,
    names: ['EPOMAKER TH99 Keyboard'],
    driver: UPGEAR,
  },
  {
    id: 'epomaker-th108',
    brand: 'Epomaker',
    model: 'TH108',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Epomaker TH108'],
    driver: UPGEAR,
  },
  {
    id: 'feker-alice60-left',
    brand: 'Feker',
    model: 'Alice60 (left half)',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Alice60-L'],
    driver: FEKER,
  },
  {
    id: 'feker-alice60-right',
    brand: 'Feker',
    model: 'Alice60 (right half)',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Alice60-R'],
    driver: FEKER,
  },
  {
    id: 'feker-alice60-pad',
    brand: 'Feker',
    model: 'Alice60 (number pad)',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Alice60-Pad'],
    driver: FEKER,
  },
  {
    id: 'feker-galaxy70',
    brand: 'Feker',
    model: 'Galaxy70',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Galaxy70'],
    knob: true,
    driver: GALAXY,
  },
  {
    id: 'feker-galaxy80',
    brand: 'Feker',
    model: 'Galaxy80',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Galaxy80', 'Galaxy80 RGB'],
    driver: GALAXY,
  },
  {
    id: 'feker-galaxy100',
    brand: 'Feker',
    model: 'Galaxy100',
    vendorId: SONIX,
    productId: 0x8006,
    names: ['galaxy100', 'galaxy100 RGB'],
    driver: GALAXY,
  },
  {
    id: 'infiverse-infi75',
    brand: 'Infiverse',
    model: 'INFI75',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['INFI75', 'INFI75-1.1'],
    screen: [135, 240, 141],
    knob: true,
    driver: 'INFI75 Driver 1.1',
  },
  {
    id: 'mechlands-vibe75',
    brand: 'Mechlands',
    model: 'Vibe75',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Mechlands Vibe75'],
    screen: [128, 128, 255],
    driver: UPGEAR,
  },
  {
    id: 'mechlands-vibe99',
    brand: 'Mechlands',
    model: 'Vibe99',
    vendorId: APPLE,
    productId: 0x024f,
    names: ['Mechlands Vibe99'],
    screen: [96, 160, 255],
    driver: UPGEAR,
  },
  {
    id: 'reccazr-kw75',
    brand: 'RECCAZR',
    model: 'KW75',
    vendorId: APPLE,
    productId: 0x0256,
    names: ['KW75'],
    knob: true,
    driver: 'RECCAZR KW75 Driver',
  },
];

/** The boards a USB identity can be: one, or none. Names repeat across USB IDs, so both must match. */
export function sonixBoard(
  vendorId: number,
  productId: number,
  productName: string,
): SonixBoard | undefined {
  const name = productName.trim();
  return SONIX_BOARDS.find(
    (b) => b.vendorId === vendorId && b.productId === productId && b.names.includes(name),
  );
}
