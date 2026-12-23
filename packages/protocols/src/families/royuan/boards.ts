import { capUsageName } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { bytesOf, decodeSlot, functionLabel, isFnCode } from './keymap.js';

/**
 * What the ROYUAN app knows about each keyboard, by the number the keyboard gives when it identifies
 * itself (`tools/royuan-app` builds the file). A board that is not listed keeps the generic path.
 */

/** `[slot, factory code, x, y, w = 1, h = 1, label]`; slot −1 is drawn but not in the key table. */
export type RoyuanKey =
  | [slot: number, code: number, x: number, y: number]
  | [slot: number, code: number, x: number, y: number, w: number]
  | [slot: number, code: number, x: number, y: number, w: number, h: number]
  | [slot: number, code: number, x: number, y: number, w: number, h: number, label: string];
/** Factory Fn layer: slot, code, slot, code … Keys that are not listed fall through. */
export type RoyuanFnTable = number[];
/** `[mode, 1 = own colour + 2 = rainbow, highest brightness, highest speed (0 = none), choices]` */
export type RoyuanEffect =
  | [mode: number, colors: number, brightness: number, speed: number]
  | [mode: number, colors: number, brightness: number, speed: number, choices: string];

export interface RoyuanBoard {
  /** The number in the identify answer. */
  id: number;
  brand?: string;
  name: string;
  /** Command set: `gen2` (ry5088, yc3123, pan1086) or `yc500`. */
  gen2?: true;
  /** Index into the drawings. */
  keys: number;
  /** The maker's app uses other key commands for this board, so OpenKey leaves its keys alone. */
  ownKeys?: true;
  fnLayers?: number;
  /** Factory Fn layer in Windows mode, and in Mac mode where the board keeps two. */
  fn?: number;
  fnMac?: number;
  effects?: number;
  /** Low half of byte 4 of the lighting block: own colour, rainbow. 7 and 8 when absent. */
  flags?: [fixed: number, rainbow: number];
  /** The number the speed is subtracted from; 4 when absent. */
  speedMax?: number;
  /** Magnetic switches: deepest actuation point, step, shortest and longest Rapid Trigger distance (mm). */
  travel?: [max: number, step: number, rtMin: number, rtMax: number];
  /** Magnetic, but the maker's app rescales the values by a version OpenKey cannot read. */
  travelCode?: true;
  /** Shortest time until sleep in minutes, and whether the keyboard can stay awake. */
  sleep?: [min: number, never: 0 | 1];
  /** Highest debounce time in ms. */
  debounce?: number;
  profiles?: number;
}
export interface RoyuanBoardFile {
  keys: RoyuanKey[][];
  fn: RoyuanFnTable[];
  effects: RoyuanEffect[][];
  boards: RoyuanBoard[];
}

/** A board with its shared tables put in. */
export interface RoyuanModel extends Omit<RoyuanBoard, 'keys' | 'fn' | 'fnMac' | 'effects'> {
  keys: readonly RoyuanKey[];
  /** Factory codes by slot. */
  base: ReadonlyMap<number, number>;
  fn: ReadonlyMap<number, number>;
  fnMac: ReadonlyMap<number, number>;
  effects: readonly RoyuanEffect[];
}

let file: Promise<RoyuanBoardFile> | undefined;
const load = () =>
  (file ??= import('./boards-data.js').then(
    (m: { default: unknown }) => m.default as RoyuanBoardFile,
  ));

const pairs = (t: RoyuanFnTable | undefined): ReadonlyMap<number, number> => {
  const out = new Map<number, number>();
  for (let i = 0; t && i < t.length; i += 2) out.set(t[i]!, t[i + 1]!);
  return out;
};

const model = (f: RoyuanBoardFile, b: RoyuanBoard): RoyuanModel => {
  const keys = f.keys[b.keys]!;
  return {
    ...b,
    keys,
    base: new Map(keys.filter(([slot]) => slot >= 0).map(([slot, code]) => [slot, code])),
    fn: pairs(b.fn === undefined ? undefined : f.fn[b.fn]),
    fnMac: pairs(b.fnMac === undefined ? undefined : f.fn[b.fnMac]),
    effects: b.effects === undefined ? [] : f.effects[b.effects]!,
  };
};

/** The board with this number, or null when the app does not list it. */
export async function loadRoyuanBoard(id: number): Promise<RoyuanModel | null> {
  const f = await load();
  const b = f.boards.find((x) => x.id === id);
  return b ? model(f, b) : null;
}

export async function allRoyuanBoards(): Promise<RoyuanModel[]> {
  const f = await load();
  return f.boards.map((b) => model(f, b));
}

export const royuanName = (b: Pick<RoyuanBoard, 'brand' | 'name'>): string =>
  b.brand ? `${b.brand} ${b.name}` : b.name;

/** Short names for keys whose factory function is not a plain key. */
const SHORT: Record<string, string> = {
  'Next lighting effect': 'Light',
  'Win key lock': 'WinLk',
  'Brightness up': 'Bri +',
  'Brightness down': 'Bri −',
  'Next profile': 'Prof',
  'Swap WASD and arrow keys': 'Swap',
  'Bluetooth 1': 'BT 1',
  'Bluetooth 2': 'BT 2',
  'Bluetooth 3': 'BT 3',
  '2.4 GHz receiver': '2.4G',
  'USB cable': 'USB',
};

/** What is printed on a key, going by what it does from the factory. */
function capLabel(code: number, given: string | undefined): string {
  if (isFnCode(code)) return 'Fn';
  const name = functionLabel(code);
  if (name) return SHORT[name] ?? name;
  const a = decodeSlot(bytesOf(code), false);
  if (a.kind === 'keyboard' && !a.modifiers) return capUsageName(0x07, a.usage);
  if (a.kind === 'consumer') return capUsageName(0x0c, a.usage);
  // The app's own label, where it is one a key can carry.
  return given && /^[\x20-\x7e]{1,12}$/.test(given) ? given : '•';
}

/** The board as the app draws it. */
export function royuanLayout(b: RoyuanModel): KeyboardLayout {
  const lit = b.effects.length > 0;
  const keys = b.keys.map(([slot, code, x, y, w = 1, h = 1, label], i): PhysicalKey => ({
    id: slot < 0 ? `d${i}` : `s${slot}`,
    label: capLabel(code, label),
    // The Fn key opens the other layer: it is drawn and lit, but not changed.
    slot: isFnCode(code) ? -1 : slot,
    light: lit && slot >= 0 ? slot : null,
    usage: (code & 0xffff00ff) === 0 ? code >>> 8 : 0,
    x,
    y,
    w,
    h,
  }));
  return {
    id: `royuan-${b.id}`,
    name: royuanName(b),
    width: Math.max(...keys.map((k) => k.x + k.w)),
    height: Math.max(...keys.map((k) => k.y + k.h)),
    keys,
    source: 'ROYUAN’s own web driver: key drawing and factory key table of this device number',
  };
}
