import type { KeyboardLayout, PhysicalKey } from '@openkey/core';

/**
 * Key pictures of the `sonix-feature` boards, written row by row:
 *   `Tab*1.5`  a key 1.5 units wide     `KP+|2`  two rows tall
 *   `+0.25`    a gap before the next key `~0.25`  a gap above the row
 * Positions and key numbers come from the vendors' model files (`<key code key_index light_index>`).
 * Every one of those files gives a key the same number for its table slot and its LED, and every
 * board uses the same number for the same key, so one table (INDEX) serves them all.
 */

/** Key name → HID usage, slot and LED number, and the label when it differs from the name. */
const INDEX: Record<string, readonly [usage: number, index: number, label?: string]> = {
  Esc: [0x29, 1],
  F1: [0x3a, 2],
  F2: [0x3b, 3],
  F3: [0x3c, 4],
  F4: [0x3d, 5],
  F5: [0x3e, 6],
  F6: [0x3f, 7],
  F7: [0x40, 8],
  F8: [0x41, 9],
  F9: [0x42, 10],
  F10: [0x43, 11],
  F11: [0x44, 12],
  F12: [0x45, 13],
  F13: [0x68, 135],
  PrtSc: [0x46, 112],
  ScrLk: [0x47, 113],
  Pause: [0x48, 115],
  '`': [0x35, 19],
  '1': [0x1e, 20],
  '2': [0x1f, 21],
  '3': [0x20, 22],
  '4': [0x21, 23],
  '5': [0x22, 24],
  '6': [0x23, 25],
  '7': [0x24, 26],
  '8': [0x25, 27],
  '9': [0x26, 28],
  '0': [0x27, 29],
  '-': [0x2d, 30],
  '=': [0x2e, 31],
  Backspace: [0x2a, 103],
  Ins: [0x49, 116],
  Home: [0x4a, 117],
  PgUp: [0x4b, 118],
  Del: [0x4c, 119],
  End: [0x4d, 120],
  PgDn: [0x4e, 121],
  Tab: [0x2b, 37],
  Q: [0x14, 38],
  W: [0x1a, 39],
  E: [0x08, 40],
  R: [0x15, 41],
  T: [0x17, 42],
  Y: [0x1c, 43],
  U: [0x18, 44],
  I: [0x0c, 45],
  O: [0x12, 46],
  P: [0x13, 47],
  '[': [0x2f, 48],
  ']': [0x30, 49],
  '\\': [0x31, 67],
  Caps: [0x39, 55],
  A: [0x04, 56],
  S: [0x16, 57],
  D: [0x07, 58],
  F: [0x09, 59],
  G: [0x0a, 60],
  H: [0x0b, 61],
  J: [0x0d, 62],
  K: [0x0e, 63],
  L: [0x0f, 64],
  ';': [0x33, 65],
  "'": [0x34, 66],
  '#': [0x32, 110],
  Enter: [0x28, 85],
  LShift: [0xe1, 73, 'Shift'],
  '<': [0x64, 111],
  Z: [0x1d, 74],
  X: [0x1b, 75],
  C: [0x06, 76],
  V: [0x19, 77],
  B: [0x05, 78],
  N: [0x11, 79],
  M: [0x10, 80],
  ',': [0x36, 81],
  '.': [0x37, 82],
  '/': [0x38, 83],
  RShift: [0xe5, 84, 'Shift'],
  Up: [0x52, 101, '↑'],
  LCtrl: [0xe0, 91, 'Ctrl'],
  LWin: [0xe3, 92, 'Win'],
  LAlt: [0xe2, 93, 'Alt'],
  Space: [0x2c, 94],
  /** Right half of a split space bar; the vendor file numbers it as keypad 1. */
  Space2: [0x2c, 86, 'Space'],
  RAlt: [0xe6, 95, 'Alt'],
  Fn: [0xaf, 96],
  Menu: [0x65, 97],
  RCtrl: [0xe4, 98, 'Ctrl'],
  Left: [0x50, 99, '←'],
  Down: [0x51, 100, '↓'],
  Right: [0x4f, 102, '→'],
  // Media keys are not on the keyboard usage page.
  'Vol+': [0, 14],
  'Vol-': [0, 15, 'Vol−'],
  Mute: [0, 16],
  Calc: [0, 109],
  NumLock: [0x53, 32, 'Num'],
  'KP/': [0x54, 33, '/'],
  'KP*': [0x55, 34, '*'],
  'KP-': [0x56, 122, '-'],
  'KP+': [0x57, 123, '+'],
  KPEnter: [0x58, 106, 'Ent'],
  KP1: [0x59, 86, '1'],
  KP2: [0x5a, 87, '2'],
  KP3: [0x5b, 88, '3'],
  KP4: [0x5c, 68, '4'],
  KP5: [0x5d, 69, '5'],
  KP6: [0x5e, 70, '6'],
  KP7: [0x5f, 50, '7'],
  KP8: [0x60, 51, '8'],
  KP9: [0x61, 52, '9'],
  KP0: [0x62, 104, '0'],
  'KP.': [0x63, 105, '.'],
};

/** What a German keyboard prints on the keys. */
const GERMAN: Record<string, string> = {
  '`': '^',
  '-': 'ß',
  '=': '´',
  Y: 'Z',
  Z: 'Y',
  '[': 'Ü',
  ']': '+',
  ';': 'Ö',
  "'": 'Ä',
  '/': '-',
  LCtrl: 'Strg',
  RCtrl: 'Strg',
  RAlt: 'Alt Gr',
  Ins: 'Einfg',
  Del: 'Entf',
  End: 'Ende',
  PgUp: 'Bild ↑',
  PgDn: 'Bild ↓',
  'KP.': ',',
};
/** What a British keyboard prints on the keys an American one does not have. */
const BRITISH: Record<string, string> = { '<': '\\', RAlt: 'Alt Gr' };
/** Where the national layouts below differ from an American keyboard. */
const ITALIAN: Record<string, string> = {
  '`': '\\',
  '-': "'",
  '=': 'Ì',
  '[': 'È',
  ']': '+',
  ';': 'Ò',
  "'": 'À',
  '#': 'Ù',
  '/': '-',
  RAlt: 'Alt Gr',
};
const NORDIC: Record<string, string> = {
  '`': '|',
  '-': '+',
  '=': '\\',
  '[': 'Å',
  ']': '¨',
  ';': 'Ø',
  "'": 'Æ',
  '#': "'",
  '/': '-',
  RAlt: 'Alt Gr',
};
const HUNGARIAN: Record<string, string> = {
  '`': '0',
  '0': 'Ö',
  '-': 'Ü',
  '=': 'Ó',
  Y: 'Z',
  Z: 'Y',
  '[': 'Ő',
  ']': 'Ú',
  ';': 'É',
  "'": 'Á',
  '#': 'Ű',
  '<': 'Í',
  '/': '-',
  RAlt: 'Alt Gr',
};
/** Czech boards of these makers have the American shape. */
const CZECH: Record<string, string> = {
  '`': ';',
  '-': '=',
  '=': '´',
  Y: 'Z',
  Z: 'Y',
  '[': 'Ú',
  ']': ')',
  ';': 'Ů',
  "'": '§',
  '\\': '¨',
  '/': '-',
  RAlt: 'Alt Gr',
};

const F_EVEN = 'Esc +0.25 F1 F2 F3 F4 +0.25 F5 F6 F7 F8 +0.25 F9 F10 F11 F12';
const F_WIDE = 'Esc +1 F1 F2 F3 F4 +0.5 F5 F6 F7 F8 +0.5 F9 F10 F11 F12';
const F_LEFT = 'Esc +0.25 F1 F2 F3 F4 +0.25 F5 F6 F7 F8 F9 F10 F11 F12';
const NUMBERS = '1 2 3 4 5 6 7 8 9 0 - = Backspace*2';
const NUMBER_ROW = `~0.25 \` ${NUMBERS}`;
const Q_ROW = 'Tab*1.5 Q W E R T Y U I O P [ ] \\*1.5';
const Q_ROW_ISO = 'Tab*1.5 Q W E R T Y U I O P [ ] +0.25 Enter*1.25|2';
const A_ROW = "Caps*1.75 A S D F G H J K L ; ' Enter*2.25";
const A_ROW_ISO = "Caps*1.75 A S D F G H J K L ; ' # +1.25";
const Z_KEYS = 'Z X C V B N M , . /';
const Z_ROW = `LShift*2.25 ${Z_KEYS} RShift*1.75`;
const Z_ROW_ISO = `LShift*1.25 < ${Z_KEYS} RShift*1.75`;
const Z_ROW_LONG = `LShift*2.25 ${Z_KEYS} RShift*2.75`;
const MODS = 'LCtrl*1.25 LWin*1.25 LAlt*1.25';
const ARROWS = 'Left Down Right';
const TWO_MODS = `${MODS} Space*6.25 RAlt*1.25 Fn*1.25 +0.5 ${ARROWS}`;
const THREE_MODS = `${MODS} Space*6.25 RAlt Fn RCtrl`;
const NAV_TOP = `${NUMBER_ROW} +0.25 Ins Home PgUp`;
const NAV_BOTTOM = `${Q_ROW} +0.25 Del End PgDn`;
const BIG_MODS = `${MODS} Space*6.25 RAlt*1.25 Fn*1.25 Menu*1.25 RCtrl*1.25 +0.25 ${ARROWS}`;
const SHORT_MODS = `${MODS} Space*6.25 RAlt*1.25 Fn*1.25 RCtrl*1.25 +0.5 ${ARROWS}`;
const PAD1 = 'NumLock KP/ KP* KP-';
const PAD2 = 'KP7 KP8 KP9 KP+|2';
const PAD3 = 'KP4 KP5 KP6';
const PAD4 = 'KP1 KP2 KP3 KPEnter|2';
const PAD5 = 'KP0*2 KP.';

const TKL = [NAV_TOP, NAV_BOTTOM, A_ROW, `${Z_ROW_LONG} +1.25 Up`, BIG_MODS];

const FRENCH: Record<string, string> = {
  '`': '²',
  '1': '&',
  '2': 'É',
  '3': '"',
  '4': "'",
  '5': '(',
  '6': '-',
  '7': 'È',
  '8': '_',
  '9': 'Ç',
  '0': 'À',
  '-': ')',
  Q: 'A',
  W: 'Z',
  '[': '^',
  ']': '$',
  A: 'Q',
  ';': 'M',
  "'": 'Ù',
  '#': '*',
  Z: 'W',
  M: ',',
  ',': ';',
  '.': ':',
  '/': '!',
  RAlt: 'Alt Gr',
};
/** The same rows with the tall Enter and the extra key beside the left Shift. */
const iso = (rows: readonly string[]): string[] =>
  rows.map((row) =>
    row.replace(Q_ROW, Q_ROW_ISO).replace(A_ROW, A_ROW_ISO).replace('LShift*2.25', 'LShift*1.25 <'),
  );

/** Knob and screen as the vendor's picture of the board shows them. */
type Extra = readonly [kind: 'knob' | 'screen', x: number, y: number, w?: number, h?: number];
type Board = readonly [
  name: string,
  rows: readonly string[],
  more?: { labels?: Record<string, string>; extras?: readonly Extra[] },
];

/** ENDORFY sells one shape in several languages; the pictures differ only in the print. */
export type ThockLanguage = 'us' | 'uk' | 'cz' | 'de' | 'fr' | 'no' | 'hu' | 'it';
const LANGUAGES: Record<
  ThockLanguage,
  readonly [name: string, labels: Record<string, string>, shape?: typeof iso]
> = {
  us: ['US', {}],
  uk: ['UK', BRITISH, iso],
  cz: ['Czech', CZECH],
  de: ['German', GERMAN, iso],
  fr: ['French', FRENCH, iso],
  no: ['Nordic', NORDIC, iso],
  hu: ['Hungarian', HUNGARIAN, iso],
  it: ['Italian', ITALIAN, iso],
};
export type ThockShape = 'tkl' | 'full' | 'compact' | '75' | 'celeris';
/**
 * The shapes of the ENDORFY boards. The full-size and 75% ones have a volume knob (Mute), the
 * Celeris a volume wheel at its left edge.
 */
const THOCK_SHAPES: Record<ThockShape, readonly [name: string, rows: readonly string[]]> = {
  tkl: ['Thock TKL', [`${F_WIDE} +0.25 PrtSc ScrLk Pause`, ...TKL]],
  full: [
    'Thock',
    [
      `${F_WIDE} +0.25 PrtSc ScrLk Pause +3.25 Mute`,
      `${NAV_TOP} +0.25 ${PAD1}`,
      `${NAV_BOTTOM} +0.25 ${PAD2}`,
      `${A_ROW} +3.5 ${PAD3}`,
      `${Z_ROW_LONG} +1.25 Up +1.25 ${PAD4}`,
      `${BIG_MODS} +0.25 ${PAD5}`,
    ],
  ],
  compact: [
    'Thock Compact',
    [
      `Esc ${NUMBERS}`,
      Q_ROW,
      A_ROW,
      Z_ROW_LONG,
      `${MODS} Space*6.25 RAlt*1.25 Menu*1.25 RCtrl*1.25 Fn*1.25`,
    ],
  ],
  '75': [
    'Thock 75%',
    [
      `${F_EVEN} +0.25 PrtSc Mute`,
      `${NUMBER_ROW} Ins`,
      `${Q_ROW} Del`,
      `${A_ROW} PgUp`,
      `${Z_ROW} Up PgDn`,
      `${THREE_MODS} ${ARROWS}`,
    ],
  ],
  celeris: [
    'Celeris 1800',
    [
      '+1.25 Esc F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 Ins Del +0.5 Home End PgUp PgDn',
      `Vol+ +0.25 \` ${NUMBERS} +0.5 ${PAD1}`,
      `Vol- +0.25 ${Q_ROW} +0.5 ${PAD2}`,
      `+1.25 ${A_ROW} +0.5 ${PAD3}`,
      `Mute +0.25 ${Z_ROW} +0.25 Up +0.25 ${PAD4}`,
      `+1.25 ${THREE_MODS} +0.25 ${ARROWS} +0.25 KP0 KP.`,
    ],
  ],
};
/** Picture of one ENDORFY board: `endorfy-thock-75-it`, `endorfy-celeris-de`. */
export const thockLayoutId = (shape: ThockShape, language: ThockLanguage): string =>
  `endorfy-${shape === 'celeris' ? shape : `thock-${shape}`}-${language}`;
/** “Italian” … for the names of the boards. */
export const languageName = (language: ThockLanguage): string => LANGUAGES[language][0];

const THOCK_BOARDS: Record<string, Board> = Object.fromEntries(
  Object.entries(THOCK_SHAPES).flatMap(([shape, [name, rows]]) =>
    Object.entries(LANGUAGES).map(([language, [print, labels, change]]): [string, Board] => [
      thockLayoutId(shape as ThockShape, language as ThockLanguage),
      [`ENDORFY ${name}, ${print}`, change ? change(rows) : rows, { labels }],
    ]),
  ),
);

const BOARDS: Record<string, Board> = {
  ...THOCK_BOARDS,
  'ajazz-ak650': [
    'AJAZZ AK650',
    [`Esc ${NUMBERS}`, `${Q_ROW} Del`, `${A_ROW} PgUp`, `${Z_ROW} Up PgDn`, TWO_MODS],
    { extras: [['screen', 15, 0]] },
  ],
  'ajazz-ak832-pro': [
    'AJAZZ AK832 Pro',
    [
      F_EVEN,
      `${NUMBER_ROW} Ins`,
      `${Q_ROW} Del`,
      `${A_ROW} PgUp`,
      `${Z_ROW} Up PgDn`,
      `${THREE_MODS} ${ARROWS}`,
    ],
    { extras: [['screen', 14.25, 0, 1.75]] },
  ],
  'ajazz-aks075': [
    'AJAZZ AKS075',
    [
      `${F_WIDE} +0.25 Del`,
      `${NUMBER_ROW} +0.25 Home`,
      `${Q_ROW} +0.25 PgUp`,
      `${A_ROW} +0.25 PgDn`,
      `${Z_ROW} Up`,
      `${MODS} Space*2.75 Space2*2.75 RAlt Fn RCtrl +0.75 ${ARROWS}`,
    ],
  ],
  'ajazz-ak870-v2': ['AJAZZ AK870 V2', [`${F_WIDE} +0.25 PrtSc ScrLk Pause`, ...TKL]],
  'ajazz-ak870-v2-screen': [
    'AJAZZ AK870 V2 with screen',
    [F_WIDE, ...TKL],
    {
      extras: [
        ['screen', 15.25, 0, 2],
        ['knob', 17.25, 0],
      ],
    },
  ],
  'aula-f75-max': [
    'AULA F75 Max',
    [F_LEFT, `${NUMBER_ROW} Del`, `${Q_ROW} PgUp`, `${A_ROW} PgDn`, `${Z_ROW} Up End`, TWO_MODS],
    {
      extras: [
        ['screen', 13.75, 0],
        ['knob', 15, 0],
      ],
    },
  ],
  'aula-f75-max-iso-de': [
    'AULA F75 Max, German ISO',
    [
      F_LEFT,
      `${NUMBER_ROW} Del`,
      `${Q_ROW_ISO} PgUp`,
      `${A_ROW_ISO} PgDn`,
      `${Z_ROW_ISO} Up End`,
      TWO_MODS,
    ],
    {
      labels: GERMAN,
      extras: [
        ['screen', 13.75, 0],
        ['knob', 15, 0],
      ],
    },
  ],
  'aula-ea75-max': [
    'AULA EA75 MAX',
    [
      `${F_EVEN} +0.25 Del`,
      `${NUMBER_ROW} +0.5 Home`,
      `${Q_ROW} +0.5 End`,
      A_ROW,
      `${Z_ROW} +0.25 Up`,
      `${THREE_MODS} +0.25 ${ARROWS}`,
    ],
    {
      extras: [
        ['knob', 15.5, 0],
        ['screen', 15.5, 3.5, 1, 1.5],
      ],
    },
  ],
  'epomaker-ea75': [
    'Epomaker EA75',
    [
      `${F_EVEN} +0.25 Del`,
      `${NUMBER_ROW} +0.5 Home`,
      `${Q_ROW} +0.5 End`,
      `${A_ROW} +0.5 PgUp`,
      `${Z_ROW} +0.25 Up +0.25 PgDn`,
      `${THREE_MODS} +0.25 ${ARROWS}`,
    ],
    { extras: [['knob', 15.5, 0]] },
  ],
  'epomaker-ek68': [
    'Epomaker EK68',
    [`Esc ${NUMBERS}`, `${Q_ROW} Del`, `${A_ROW} PgUp`, `${Z_ROW} Up PgDn`, TWO_MODS],
    { extras: [['knob', 15, 0]] },
  ],
  'epomaker-ek68-iso': [
    'Epomaker EK68, UK ISO',
    [`Esc ${NUMBERS}`, `${Q_ROW_ISO} Del`, `${A_ROW_ISO} PgUp`, `${Z_ROW_ISO} Up PgDn`, TWO_MODS],
    { labels: BRITISH, extras: [['knob', 15, 0]] },
  ],
  'epomaker-g84-pro': [
    'Epomaker G84 Pro',
    [
      F_EVEN,
      `${NUMBER_ROW} +0.25 Ins PgUp`,
      `${Q_ROW} +0.25 Del PgDn`,
      A_ROW,
      `${Z_ROW_LONG} +0.25 Up`,
      SHORT_MODS,
    ],
    { extras: [['screen', 14, 0, 3.25]] },
  ],
  'epomaker-he75-tri': [
    'Epomaker HE75 Tri',
    [
      'Esc +0.5 F1 F2 F3 F4 +0.25 F5 F6 F7 F8 +0.5 F9 F10 F11 F12',
      `${NUMBER_ROW} +0.5 Ins`,
      `${Q_ROW} +0.5 Del`,
      `${A_ROW} +0.5 PgUp`,
      `${Z_ROW} +0.25 Up +0.25 PgDn`,
      `${THREE_MODS} +0.25 ${ARROWS}`,
    ],
    { extras: [['knob', 15.5, 0]] },
  ],
  'epomaker-th99': [
    'Epomaker TH99',
    [
      `${F_WIDE} +0.25 Del +0.25 PrtSc Pause Home End`,
      `${NUMBER_ROW} +0.25 Ins +0.25 ${PAD1}`,
      `${Q_ROW} +0.25 PgUp +0.25 ${PAD2}`,
      `${A_ROW} +0.25 PgDn +0.25 ${PAD3}`,
      `${Z_ROW} +0.25 Up +1.25 ${PAD4}`,
      `${THREE_MODS} +0.25 ${ARROWS} +0.25 ${PAD5}`,
    ],
  ],
  'epomaker-th99-iso-de': [
    'Epomaker TH99, German ISO',
    [
      `${F_WIDE} +0.25 Del +0.25 Mute Vol- Vol+ Calc`,
      `${NUMBER_ROW} +0.25 Ins +0.25 ${PAD1}`,
      `${Q_ROW_ISO} +0.25 PgUp +0.25 ${PAD2}`,
      `${A_ROW_ISO} +0.25 PgDn +0.25 ${PAD3}`,
      `${Z_ROW_ISO} +0.25 Up +1.25 ${PAD4}`,
      `${THREE_MODS} +0.25 ${ARROWS} +0.25 ${PAD5}`,
    ],
    { labels: GERMAN },
  ],
  'epomaker-th108': [
    'Epomaker TH108',
    [
      `${F_WIDE} +0.25 PrtSc ScrLk Pause +0.25 Calc Mute Vol- Vol+`,
      `${NAV_TOP} +0.25 ${PAD1}`,
      `${NAV_BOTTOM} +0.25 ${PAD2}`,
      `${A_ROW} +3.5 ${PAD3}`,
      `${Z_ROW_LONG} +1.25 Up +1.25 ${PAD4}`,
      `${BIG_MODS} +0.25 ${PAD5}`,
    ],
  ],
  'feker-alice60-left': [
    'Feker Alice60, left half',
    [
      'Esc 1 2 3 4 5 6',
      'Tab*1.5 Q W E R T',
      'Caps*1.75 A S D F G',
      'LShift*2.25 Z X C V B',
      `${MODS} +0.25 Space*2`,
    ],
  ],
  'feker-alice60-right': [
    'Feker Alice60, right half',
    [
      '+0.75 7 8 9 0 - = Backspace*2 Home',
      '+0.25 Y U I O P [ ] \\*1.5 Del',
      "+0.5 H J K L ; ' Enter*2.25 PgUp",
      'B N M , . / RShift*1.75 Up PgDn',
      `+1 Space*2.5 +0.5 RAlt Fn +0.75 ${ARROWS}`,
    ],
  ],
  'feker-alice60-pad': ['Feker Alice60, number pad', [PAD1, PAD2, PAD3, PAD4, PAD5]],
  'feker-galaxy70': [
    'Feker Galaxy70',
    [
      `${F_WIDE} +0.25 PrtSc`,
      `${NUMBER_ROW} +0.25 Home PgUp`,
      `${Q_ROW} +0.25 Del PgDn`,
      A_ROW,
      `${Z_ROW_LONG} +0.25 Up`,
      SHORT_MODS,
    ],
    { extras: [['knob', 16.25, 0]] },
  ],
  'feker-galaxy80': ['Feker Galaxy80', [`${F_EVEN} +0.25 F13 +0.25 PrtSc ScrLk Pause`, ...TKL]],
  'feker-galaxy100': [
    'Feker Galaxy100',
    [
      `${F_WIDE} +0.25 Del +0.25 Home End PrtSc Pause`,
      `${NUMBER_ROW} +0.25 Ins +0.25 ${PAD1}`,
      `${Q_ROW} +0.25 PgUp +0.25 ${PAD2}`,
      `${A_ROW} +0.25 PgDn +0.25 ${PAD3}`,
      `${Z_ROW} Up +1.5 ${PAD4}`,
      `${MODS} Space*6.5 RAlt*1.25 Fn*1.25 +0.25 ${ARROWS} +0.5 ${PAD5}`,
    ],
  ],
  'infiverse-infi75': [
    'Infiverse INFI75',
    [
      'Esc +0.5 F1 F2 F3 F4 +0.5 F5 F6 F7 F8 +0.5 F9 F10 F11 F12',
      `${NUMBER_ROW} PgUp`,
      `${Q_ROW} PgDn`,
      A_ROW,
      `${Z_ROW} Up`,
      TWO_MODS,
    ],
    {
      extras: [
        ['knob', 15, 0],
        ['screen', 15, 3.5, 1, 1.5],
      ],
    },
  ],
  'mechlands-vibe75': [
    'Mechlands Vibe75',
    [
      'Esc +1 F1 F2 F3 F4 +0.25 F5 F6 F7 F8 +0.5 F9 F10 F11 F12',
      `${NUMBER_ROW} Del`,
      `${Q_ROW} PgUp`,
      `${A_ROW} PgDn`,
      `${Z_ROW} Up`,
      `${MODS} Space*6.25 Fn*1.25 RCtrl*1.25 +0.5 ${ARROWS}`,
    ],
    { extras: [['screen', 15, 0]] },
  ],
  'mechlands-vibe99': [
    'Mechlands Vibe99',
    [
      `${F_WIDE} +1.5 Del Ins Home End`,
      `${NUMBER_ROW} +1.5 ${PAD1}`,
      `${Q_ROW} +0.25 PgUp +0.25 ${PAD2}`,
      `${A_ROW} +0.25 PgDn +0.25 ${PAD3}`,
      `${Z_ROW} +0.25 Up +1.25 ${PAD4}`,
      `${THREE_MODS} +0.25 ${ARROWS} +0.25 ${PAD5}`,
    ],
    { extras: [['screen', 15.25, 0, 1, 1.75]] },
  ],
  'reccazr-kw75': [
    'RECCAZR KW75',
    [
      F_WIDE,
      `${NUMBER_ROW} +0.5 Ins`,
      `${Q_ROW} +0.5 Del`,
      `${A_ROW} +0.5 PgUp`,
      `${Z_ROW} +0.25 Up +0.25 PgDn`,
      `${THREE_MODS} +0.25 ${ARROWS}`,
    ],
    { extras: [['knob', 15.5, 0]] },
  ],
};

function parse(rows: readonly string[], labels: Record<string, string> = {}): PhysicalKey[] {
  const keys: PhysicalKey[] = [];
  let y = 0;
  for (const row of rows) {
    let x = 0;
    for (const token of row.split(' ')) {
      const gap = /^([+~])([\d.]+)$/.exec(token);
      if (gap) {
        if (gap[1] === '+') x += Number(gap[2]);
        else y += Number(gap[2]);
        continue;
      }
      const [, name = '', w = '1', h = '1'] = /^(.+?)(?:\*([\d.]+))?(?:\|(\d))?$/.exec(token) ?? [];
      const key = INDEX[name];
      if (!key) throw new Error(`Unknown key ${token}`);
      const [usage, index, label = name] = key;
      keys.push({
        id: `k${index}`,
        label: labels[name] ?? label,
        slot: index,
        light: index,
        usage,
        x,
        y,
        w: Number(w),
        h: Number(h),
      });
      x += Number(w);
    }
    y += 1;
  }
  return keys;
}

/** A key picture from rows written as above. */
function rowLayout(id: string, [name, rows, more = {}]: Board): KeyboardLayout {
  const keys = parse(rows, more.labels);
  return {
    id,
    name: `${name} (${keys.length} keys)`,
    width: Math.max(...keys.map((k) => k.x + k.w)),
    height: Math.max(...keys.map((k) => k.y + k.h)),
    keys,
    extras: (more.extras ?? []).map(([kind, x, y, w = 1, h = 1]) => ({
      id: kind,
      kind,
      x,
      y,
      w,
      h,
    })),
    source: 'Key and LED numbers and positions from the vendor program’s model file.',
  };
}

export const SONIX_LAYOUTS: Record<string, KeyboardLayout> = Object.fromEntries(
  Object.entries(BOARDS).map(([id, board]) => [id, rowLayout(id, board)]),
);

/**
 * Pictures of AULA and AJAZZ boards on BY Tech controllers, drawn from the vendor's own picture of
 * each. Only the shape counts here: that adapter gives every key its own number (see its aula.ts).
 */
export const BY_TECH_PICTURES: Record<string, KeyboardLayout> = Object.fromEntries(
  Object.entries({
    'aula-f75': [
      'AULA F75',
      [
        F_WIDE,
        `${NUMBER_ROW} +0.25 Del`,
        `${Q_ROW} +0.25 PgUp`,
        `${A_ROW} +0.25 PgDn`,
        `${Z_ROW} Up +0.25 End`,
        `${MODS} Space*6.25 RAlt*1.25 Fn*1.25 +0.5 Left Down +0.25 Right`,
      ],
      { extras: [['knob', 15.25, 0]] },
    ],
    'aula-f75-iso': [
      'AULA F75, ISO',
      [
        F_WIDE,
        `${NUMBER_ROW} +0.25 Del`,
        `${Q_ROW_ISO} +0.25 PgUp`,
        `${A_ROW_ISO} +0.25 PgDn`,
        `${Z_ROW_ISO} Up +0.25 End`,
        `${MODS} Space*6.25 RAlt*1.25 Fn*1.25 +0.5 Left Down +0.25 Right`,
      ],
      { labels: { '#': '\\' }, extras: [['knob', 15.25, 0]] },
    ],
    'aula-tkl': ['AULA F87, AJAZZ AK870 V2', [`${F_WIDE} +0.25 PrtSc ScrLk Pause`, ...TKL]],
    'aula-f99': [
      'AULA F99',
      [
        `Esc +0.25 F1 F2 F3 F4 +0.25 F5 F6 F7 F8 +0.25 F9 F10 F11 F12 +0.25 Del +0.5 Home End PgUp PgDn`,
        `${NUMBER_ROW} +0.5 ${PAD1}`,
        `${Q_ROW} +0.5 ${PAD2}`,
        `${A_ROW} +0.5 ${PAD3}`,
        `${Z_ROW} +0.25 Up +0.25 ${PAD4}`,
        `${THREE_MODS} +0.25 ${ARROWS} +0.25 KP0 KP.`,
      ],
    ],
    'aula-f99-pro': [
      'AULA F99 Pro',
      [
        `${F_WIDE} +0.25 Del +0.25 ScrLk Calc`,
        `${NUMBER_ROW} +0.25 Home +0.25 ${PAD1}`,
        `${Q_ROW} +0.25 PgUp +0.25 ${PAD2}`,
        `${A_ROW} +0.25 PgDn +0.25 ${PAD3}`,
        `${Z_ROW} Up +1.5 ${PAD4}`,
        `${MODS} Space*6.25 RAlt*1.25 Fn*1.25 +0.5 ${ARROWS} +0.5 ${PAD5}`,
      ],
      { extras: [['knob', 19.5, 0]] },
    ],
    'aula-f108': [
      'AULA F108',
      [
        `${F_WIDE} +0.25 PrtSc ScrLk Pause +0.25 Calc Mute Vol- Vol+`,
        `${NAV_TOP} +0.25 ${PAD1}`,
        `${NAV_BOTTOM} +0.25 ${PAD2}`,
        `${A_ROW} +3.5 ${PAD3}`,
        `${Z_ROW_LONG} +1.25 Up +1.25 ${PAD4}`,
        `${BIG_MODS} +0.25 ${PAD5}`,
      ],
    ],
  } as Record<string, Board>).map(([id, board]) => [id, rowLayout(id, board)]),
);
