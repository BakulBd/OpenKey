import { capUsageName, fitKeys } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';

/**
 * DrunkDeer's first keyboards: VID 352D and two shared numbers. Several models have the same USB
 * number, so the keyboard's own answer (three model bytes) says which one it is. All facts come from
 * the maker's own web app (drunkdeer-antler.com).
 */
export const CLASSIC_USB: readonly (readonly [vendorId: number, productId: number])[] = [
  ...[
    0x2382, 0x2383, 0x2384, 0x2386, 0x2387, 0x238f, 0x2390, 0x2391, 0x2394, 0x23b3, 0x23b4, 0x23b5,
    0x23b6,
  ].map((productId) => [0x352d, productId] as const),
  [0x1a81, 0x2094],
];
/** Used by many unrelated keyboards as well; asked only when its name says DrunkDeer. */
export const SHARED_USB = [0x05ac, 0x024f] as const;

/**
 * How a model stores distances:
 *   tenths      one byte per key, steps of 0.1 mm
 *   hundredths  one byte per key, steps of 0.01 mm
 *   fine        two bytes per key, steps of 0.005 mm; also key pairs
 */
export type Precision = 'tenths' | 'hundredths' | 'fine';

export interface ClassicModel {
  id: string;
  name: string;
  /** Key drawing in boards.json. */
  board: string;
  /** Tables for the Fn layers, when they differ from the drawing's. */
  layers?: string;
  /** Hundredths from this firmware on, tenths before. Without it the model is `fine`. */
  hundredthsFrom?: number;
  /** Colours for each key from this firmware on; null = never. */
  perKeyFrom: number | null;
  /** The keyboard can report its distances and pairs from this firmware on. */
  readableFrom?: number;
  effects: 'G' | 'A75' | 'G65 Lite' | 'Ultra' | 'X60';
  strip?: boolean;
  /** The app shows End as key 99 and sends its factory key as 100: OpenKey sends both. */
  endTwice?: boolean;
}

/** Models by the three bytes they answer with. */
export const CLASSIC_MODELS: Readonly<Record<string, ClassicModel>> = {
  '11.4.1': a75(),
  '11.4.2': {
    id: 'a75-iso',
    name: 'A75 (ISO)',
    board: 'a75-iso',
    hundredthsFrom: 25,
    perKeyFrom: 19,
    effects: 'A75',
    endTwice: true,
  },
  '11.4.3': {
    id: 'a75-pro',
    name: 'A75 Pro',
    board: 'a75',
    hundredthsFrom: 17,
    perKeyFrom: 3,
    effects: 'A75',
    endTwice: true,
  },
  '11.4.4': {
    id: 'a75-ultra',
    name: 'A75 Ultra',
    board: 'a75',
    layers: 'a75-ultra',
    perKeyFrom: 0,
    readableFrom: 33,
    effects: 'Ultra',
  },
  '11.5.4': {
    id: 'a75-master',
    name: 'A75 Master',
    board: 'a75-master',
    perKeyFrom: 0,
    readableFrom: 33,
    effects: 'Ultra',
  },
  '11.4.5': {
    id: 'g75',
    name: 'G75',
    board: 'g75',
    hundredthsFrom: 13,
    perKeyFrom: 4,
    effects: 'G',
  },
  '11.4.7': {
    id: 'g75-jp',
    name: 'G75 JP',
    board: 'g75-jp',
    hundredthsFrom: 6,
    perKeyFrom: 1,
    effects: 'G',
  },
  '11.2.1': g65('g65', 19, 7),
  '15.1.1': g65('g65', 19, 7),
  '11.2.3': g65('g65-2', 0, 0),
  '11.16.1': g65('g65-3', 0, 0),
  '11.18.1': g65('g65-4', 0, 0),
  '11.2.5': {
    id: 'g65-lite',
    name: 'G65 Lite',
    board: 'g65',
    hundredthsFrom: Infinity,
    perKeyFrom: null,
    effects: 'G65 Lite',
  },
  '11.3.1': g60('g60', 21, 7),
  '11.3.3': g60('g60-2', 0, 0),
  '11.19.1': g60('g60-3', 0, 0),
  '11.21.1': g60('g60-4', 0, 0),
  '11.6.5': {
    id: 'x60',
    name: 'X60',
    board: 'x60',
    perKeyFrom: 1,
    effects: 'X60',
    strip: true,
  },
};

function a75(): ClassicModel {
  return {
    id: 'a75',
    name: 'A75',
    board: 'a75',
    hundredthsFrom: 35,
    perKeyFrom: 20,
    effects: 'A75',
    endTwice: true,
  };
}
function g65(id: string, hundredthsFrom: number, perKeyFrom: number): ClassicModel {
  return { id, name: 'G65', board: 'g65', hundredthsFrom, perKeyFrom, effects: 'G' };
}
function g60(id: string, hundredthsFrom: number, perKeyFrom: number): ClassicModel {
  return { id, name: 'G60', board: 'g60', hundredthsFrom, perKeyFrom, effects: 'G' };
}

/** `keys`: `number:code@x,y[,w[,h]]`; `fn`, `fn2`: `number:code` of the keys that do something there. */
type BoardFile = Record<string, { keys?: string; like?: string; fn: string; fn2: string }>;
export interface ClassicBoard {
  keys: { slot: number; code: number; x: number; y: number; w: number; h: number }[];
  /** Factory codes of the three layers. */
  factory: readonly [Map<number, number>, Map<number, number>, Map<number, number>];
}

const pairs = (text: string): Map<number, number> =>
  new Map(
    text
      .split(' ')
      .filter(Boolean)
      .map((t) => {
        const [slot, code] = t.split(':') as [string, string];
        return [Number(slot), parseInt(code, 16)] as const;
      }),
  );

/** The two extra ISO keys: the maker's app leaves them out when it sends the factory keys. */
export const UNSENT = new Set([75, 85]);

export function parseBoard(file: BoardFile, model: ClassicModel): ClassicBoard {
  const keys = file[model.board]!.keys!.split(' ').map((k) => {
    const [head, place] = k.split('@') as [string, string];
    const [slot, code] = head.split(':') as [string, string];
    const [x, y, w = 1, h = 1] = place.split(',').map(Number) as [number, number];
    return { slot: Number(slot), code: parseInt(code, 16), x, y, w, h };
  });
  const { fn, fn2 } = file[model.layers ?? model.board]!;
  return { keys, factory: [new Map(keys.map((k) => [k.slot, k.code])), pairs(fn), pairs(fn2)] };
}

export const loadBoard = async (model: ClassicModel): Promise<ClassicBoard> =>
  parseBoard((await import('./boards-data.js')).default as BoardFile, model);

export function classicLayout(model: ClassicModel, board: ClassicBoard): KeyboardLayout {
  return {
    id: `drunkdeer-classic-${model.id}`,
    name: `DrunkDeer ${model.name}`,
    ...fitKeys(
      board.keys.map(({ slot, code, x, y, w, h }) => ({
        id: `s${slot}`,
        label: code === 0xff00 ? 'Fn' : code === 0xfe00 ? 'Fn2' : capUsageName(0x07, code),
        slot,
        light: slot,
        usage: code <= 0xff ? code : 0,
        x,
        y,
        w,
        h,
      })),
    ),
    source: 'DrunkDeer’s own web app (drunkdeer-antler.com): key order and key numbers',
  };
}
