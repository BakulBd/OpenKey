import { languageName, thockLayoutId } from './layouts/sonix.js';
import type { ThockLanguage, ThockShape } from './layouts/sonix.js';

/**
 * ENDORFY keyboards with second-generation EVision firmware: the wired Thock and Omnis, the Thock V2
 * and the Celeris. USB identities and shapes from the maker's own programs (wired: “Endorfy Wired
 * Keyboards”; V2 and Celeris: the Windows program and the web app at software.endorfy.com).
 * The older Thock Wireless speaks another protocol; see sonix-boards.ts.
 */
export interface EndorfyBoard {
  brand: string;
  vendorId: number;
  /** USB cable. */
  productId: number;
  /** 2.4 GHz receiver. */
  receiverId?: number;
  model: string;
  shape: ThockShape;
  layout: string;
  /** `v2`: layers can be read back, there are Fn layers and the keyboard tells its firmware. */
  generation: 'wired' | 'v2';
}

const ENDORFY = 0x3299;
const ENDORFY_V2 = 0x3738;

type Row = readonly [productId: number, language: ThockLanguage, keycaps?: string];

const board = (
  vendorId: number,
  shape: ThockShape,
  name: string,
  [productId, language, keycaps]: Row,
  more: Partial<EndorfyBoard> = {},
): EndorfyBoard => ({
  brand: 'ENDORFY',
  vendorId,
  productId,
  model: `${name} (${languageName(language)}${keycaps ? `, ${keycaps}` : ''})`,
  shape,
  layout: thockLayoutId(shape, language),
  generation: vendorId === ENDORFY_V2 ? 'v2' : 'wired',
  ...more,
});

const WIRED: readonly (readonly [ThockShape, string, readonly Row[]])[] = [
  [
    'tkl',
    'Thock TKL',
    [
      [0x0041, 'us'],
      [0x0059, 'us', 'white'],
      [0x0054, 'us', 'black'],
      [0x0042, 'de'],
      [0x005b, 'de', 'white'],
      [0x0056, 'de', 'black'],
      [0x0045, 'cz'],
      [0x0048, 'fr'],
      [0x004b, 'hu'],
      [0x004e, 'it'],
      [0x0051, 'no'],
    ],
  ],
  [
    'full',
    'Omnis',
    [
      [0x0012, 'us'],
      [0x002b, 'us', 'white'],
      [0x0026, 'us', 'black'],
      [0x0017, 'de'],
      [0x002d, 'de', 'white'],
      [0x0028, 'de', 'black'],
      [0x0014, 'cz'],
      [0x001a, 'fr'],
      [0x001d, 'hu'],
      [0x0020, 'it'],
      [0x0023, 'no'],
    ],
  ],
  [
    'full',
    'Thock',
    [
      [0x0076, 'us'],
      [0x0079, 'de'],
      [0x007b, 'de', 'second version'],
      [0x008d, 'cz'],
      [0x009b, 'hu'],
      [0x00a2, 'it'],
      [0x0093, 'no'],
    ],
  ],
  [
    '75',
    'Thock 75%',
    [
      [0x0038, 'us'],
      [0x008c, 'cz'],
      [0x009a, 'hu'],
      [0x00a1, 'it'],
      [0x0095, 'no'],
    ],
  ],
  ['compact', 'Thock Compact', [[0x0033, 'us']]],
];

/** `true`: with a receiver. */
const V2: readonly (readonly [ThockShape, string, wireless: boolean, readonly Row[]])[] = [
  [
    '75',
    'Thock V2 75% Wireless',
    true,
    [
      [0x00c4, 'us'],
      [0x00cc, 'de'],
      [0x00f2, 'de', 'white'],
      [0x00d4, 'cz'],
    ],
  ],
  [
    'tkl',
    'Thock V2 TKL Wireless',
    true,
    [
      [0x00c0, 'us'],
      [0x00f4, 'de', 'white'],
      [0x00d0, 'cz'],
    ],
  ],
  ['full', 'Thock V2 Wireless', true, [[0x00c6, 'us']]],
  [
    'compact',
    'Thock V2 Compact Wireless',
    true,
    [
      [0x00c2, 'us'],
      [0x00f6, 'us', 'white'],
      [0x00d2, 'cz'],
    ],
  ],
  [
    'celeris',
    'Celeris 1800',
    true,
    [
      [0x00ba, 'us'],
      [0x00be, 'de'],
      [0x00e2, 'uk'],
      [0x00bc, 'cz'],
    ],
  ],
  [
    '75',
    'Thock V2 75%',
    false,
    [
      [0x00ca, 'us'],
      [0x00d7, 'cz'],
    ],
  ],
  [
    'tkl',
    'Thock V2 TKL',
    false,
    [
      [0x00c8, 'us'],
      [0x00ce, 'de'],
      [0x00d6, 'cz'],
    ],
  ],
  [
    'full',
    'Thock V2',
    false,
    [
      [0x00cb, 'us'],
      [0x00cf, 'de'],
      [0x00d8, 'cz'],
    ],
  ],
  [
    'compact',
    'Thock V2 Compact',
    false,
    [
      [0x00c9, 'us'],
      [0x00f8, 'us', 'white'],
    ],
  ],
];

export const ENDORFY_BOARDS: readonly EndorfyBoard[] = [
  ...WIRED.flatMap(([shape, name, rows]) => rows.map((r) => board(ENDORFY, shape, name, r))),
  // ENDORFY was called SPC Gear before; the GK630K is the older Thock TKL.
  board(ENDORFY, 'tkl', 'GK630K Tournament', [0x4e5b, 'us'], { brand: 'SPC Gear' }),
  // The maker's program for the Celeris also looks for it under the older vendor ID.
  board(ENDORFY, 'celeris', 'Celeris 1800', [0x00ba, 'us'], { generation: 'v2' }),
  ...V2.flatMap(([shape, name, wireless, rows]) =>
    rows.map((r) =>
      board(
        ENDORFY_V2,
        shape,
        name,
        r,
        // In all nine pairs of the maker's web app the receiver has the number after the keyboard's.
        wireless ? { receiverId: r[0] + 1 } : {},
      ),
    ),
  ),
];

/** The board with this USB identity, by cable or as its receiver. */
export function endorfyBoard(
  vendorId: number,
  productId: number,
): { board: EndorfyBoard; receiver: boolean } | undefined {
  for (const b of ENDORFY_BOARDS)
    if (b.vendorId === vendorId && (b.productId === productId || b.receiverId === productId))
      return { board: b, receiver: b.receiverId === productId };
  return undefined;
}
