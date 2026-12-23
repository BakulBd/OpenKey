/**
 * Which key makes which character, and which finger presses it. Fingers belong to key positions, so
 * the same table serves every language; characters come from the layout set on the computer.
 */
export const FINGERS = [
  'left-little',
  'left-ring',
  'left-middle',
  'left-index',
  'left-thumb',
  'right-thumb',
  'right-index',
  'right-middle',
  'right-ring',
  'right-little',
] as const;
export type Finger = (typeof FINGERS)[number];

const BY_FINGER: Partial<Record<Finger, string>> = {
  'left-little': 'Backquote Digit1 Tab KeyQ CapsLock KeyA ShiftLeft IntlBackslash KeyZ ControlLeft',
  'left-ring': 'Digit2 KeyW KeyS KeyX',
  'left-middle': 'Digit3 KeyE KeyD KeyC',
  'left-index': 'Digit4 Digit5 KeyR KeyT KeyF KeyG KeyV KeyB',
  'right-thumb': 'Space',
  'right-index': 'Digit6 Digit7 KeyY KeyU KeyH KeyJ KeyN KeyM',
  'right-middle': 'Digit8 KeyI KeyK Comma',
  'right-ring': 'Digit9 KeyO KeyL Period',
  'right-little':
    'Digit0 Minus Equal Backspace KeyP BracketLeft BracketRight Backslash Semicolon Quote Enter Slash ShiftRight',
};
const FINGER_OF = new Map<string, Finger>(
  Object.entries(BY_FINGER).flatMap(([f, codes]) =>
    codes.split(' ').map((c) => [c, f as Finger] as const),
  ),
);
export const fingerOf = (code: string): Finger | undefined => FINGER_OF.get(code);

/** Where each finger rests; everything else is a short trip from here and back. */
const HOME: Partial<Record<Finger, string>> = {
  'left-little': 'KeyA',
  'left-ring': 'KeyS',
  'left-middle': 'KeyD',
  'left-index': 'KeyF',
  'right-index': 'KeyJ',
  'right-middle': 'KeyK',
  'right-ring': 'KeyL',
  'right-little': 'Semicolon',
};

const ROW_CODES = [
  'Backquote Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal',
  'KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Backslash',
  'KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote',
  'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash',
].map((r) => r.split(' '));
export const TYPING_CODES = ROW_CODES.flat();

/** How far a finger leaves its resting key, in keys: right and down are positive. */
export function reach(code: string): { across: number; down: number } {
  if (code.startsWith('Shift')) return { across: code === 'ShiftLeft' ? -1 : 1.5, down: 1 };
  const home = HOME[fingerOf(code) ?? 'left-thumb'];
  const at = (c: string) => {
    const row = ROW_CODES.findIndex((r) => r.includes(c));
    return row < 0 ? null : { row, column: ROW_CODES[row]!.indexOf(c) - (row === 0 ? 1 : 0) };
  };
  const a = at(code);
  const b = home ? at(home) : null;
  return a && b ? { across: a.column - b.column, down: a.row - b.row } : { across: 0, down: 0 };
}

/** Plain and shifted characters per row; `□` marks accents that wait for a second key. */
type Rows = readonly [plain: string, shifted: string][];
const DEFINITIONS = {
  us: [
    'QWERTY (US)',
    [
      ['`1234567890-=', '~!@#$%^&*()_+'],
      ['qwertyuiop[]\\', 'QWERTYUIOP{}|'],
      ["asdfghjkl;'", 'ASDFGHJKL:"'],
      ['zxcvbnm,./', 'ZXCVBNM<>?'],
    ],
  ],
  uk: [
    'QWERTY (UK)',
    [
      ['`1234567890-=', '¬!"£$%^&*()_+'],
      ['qwertyuiop[]#', 'QWERTYUIOP{}~'],
      ["asdfghjkl;'", 'ASDFGHJKL:@'],
      ['zxcvbnm,./', 'ZXCVBNM<>?'],
    ],
  ],
  de: [
    'QWERTZ (Deutsch)',
    [
      ['□1234567890ß□', '°!"§$%&/()=?□'],
      ['qwertzuiopü+#', "QWERTZUIOPÜ*'"],
      ['asdfghjklöä', 'ASDFGHJKLÖÄ'],
      ['yxcvbnm,.-', 'YXCVBNM;:_'],
    ],
  ],
  fr: [
    'AZERTY (Français)',
    [
      ['²&é"\'(-è_çà)=', '□1234567890°+'],
      ['azertyuiop□$*', 'AZERTYUIOP□£µ'],
      ['qsdfghjklmù', 'QSDFGHJKLM%'],
      ['wxcvbn,;:!', 'WXCVBN?./§'],
    ],
  ],
  es: [
    'QWERTY (Español)',
    [
      ["º1234567890'¡", 'ª!"·$%&/()=?¿'],
      ['qwertyuiop□+ç', 'QWERTYUIOP□*Ç'],
      ['asdfghjklñ□', 'ASDFGHJKLÑ□'],
      ['zxcvbnm,.-', 'ZXCVBNM;:_'],
    ],
  ],
  ru: [
    'ЙЦУКЕН (Русская)',
    [
      ['ё1234567890-=', 'Ё!"№;%:?*()_+'],
      ['йцукенгшщзхъ\\', 'ЙЦУКЕНГШЩЗХЪ/'],
      ['фывапролджэ', 'ФЫВАПРОЛДЖЭ'],
      ['ячсмитьбю.', 'ЯЧСМИТЬБЮ,'],
    ],
  ],
  dvorak: [
    'Dvorak',
    [
      ['`1234567890[]', '~!@#$%^&*(){}'],
      ["',.pyfgcrl/=\\", '"<>PYFGCRL?+|'],
      ['aoeuidhtns-', 'AOEUIDHTNS_'],
      [';qjkxbmwvz', ':QJKXBMWVZ'],
    ],
  ],
  colemak: [
    'Colemak',
    [
      ['`1234567890-=', '~!@#$%^&*()_+'],
      ['qwfpgjluy;[]\\', 'QWFPGJLUY:{}|'],
      ["arstdhneio'", 'ARSTDHNEIO"'],
      ['zxcvbkm,./', 'ZXCVBKM<>?'],
    ],
  ],
} as const satisfies Record<string, readonly [string, Rows]>;

export type LayoutId = keyof typeof DEFINITIONS;
export const LAYOUT_IDS = Object.keys(DEFINITIONS) as LayoutId[];
export const layoutName = (id: LayoutId): string => DEFINITIONS[id][0];
export const isLayoutId = (v: unknown): v is LayoutId =>
  typeof v === 'string' && Object.hasOwn(DEFINITIONS, v);

export interface KeyFor {
  code: string;
  shift: boolean;
}
export interface TypingLayout {
  id: LayoutId;
  /** Character on the key without Shift. */
  plain: ReadonlyMap<string, string>;
  /** The key for every character that takes one press (with or without Shift). */
  keyFor: ReadonlyMap<string, KeyFor>;
}

const cache = new Map<LayoutId, TypingLayout>();
export function typingLayout(id: LayoutId): TypingLayout {
  const known = cache.get(id);
  if (known) return known;
  const plain = new Map<string, string>();
  const keyFor = new Map<string, KeyFor>([[' ', { code: 'Space', shift: false }]]);
  const rows: Rows = DEFINITIONS[id][1];
  for (const shift of [false, true])
    rows.forEach((row, r) =>
      [...row[shift ? 1 : 0]].forEach((char, i) => {
        const code = ROW_CODES[r]![i]!;
        if (char === '□') return;
        if (!shift) plain.set(code, char);
        if (!keyFor.has(char)) keyFor.set(char, { code, shift });
      }),
    );
  const layout = { id, plain, keyFor };
  cache.set(id, layout);
  return layout;
}

/** The layout that explains most of the observed keys, or null when none explains nearly all. */
export function matchLayout(
  seen: Iterable<readonly [code: string, char: string]>,
): LayoutId | null {
  const pairs = [...seen].filter(([code]) => TYPING_CODES.includes(code));
  if (!pairs.length) return null;
  let best: [LayoutId, number] | null = null;
  for (const id of LAYOUT_IDS) {
    const { plain } = typingLayout(id);
    const hits = pairs.filter(([code, char]) => plain.get(code) === char.toLowerCase()).length;
    if (!best || hits > best[1]) best = [id, hits];
  }
  return best && best[1] / pairs.length >= 0.9 ? best[0] : null;
}

/** Chrome and Edge can say which layout the computer uses; other browsers cannot. */
export async function detectLayout(): Promise<LayoutId | null> {
  const api = (
    navigator as Navigator & {
      keyboard?: { getLayoutMap?: () => Promise<Iterable<[string, string]>> };
    }
  ).keyboard;
  try {
    const map = await api?.getLayoutMap?.();
    return map ? matchLayout(map) : null;
  } catch {
    return null;
  }
}

/** Shift is pressed by the little finger of the other hand. */
export function shiftFor(code: string): 'ShiftLeft' | 'ShiftRight' {
  return fingerOf(code)?.startsWith('left') ? 'ShiftRight' : 'ShiftLeft';
}
