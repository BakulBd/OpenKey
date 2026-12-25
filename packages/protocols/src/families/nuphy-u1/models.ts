import { capUsageName, fitKeys } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { layerKey } from './keys.js';

/** Firmware numbers a feature is there from; `until` is the end of an early test series. */
interface Since {
  from: string;
  until?: string;
}
export interface NuPhyU1Model {
  productId: number;
  model: string;
  /** Name in `boards.json`. */
  board: string;
  /** Halo boards have one effect less. */
  noIdentify?: true;
  /** What the light at the side is called; without it the light takes no colour of its own. */
  side?: string;
  custom: Since;
  shapes: Since;
  tapHold?: Since;
  toggle?: Since;
}
export const VENDOR = 0x19f5;

/** NuPhy's app names this number for boards whose firmware does not have the feature yet. */
const NOT_YET: Since = { from: '250.0.0.8' };
const LATER = { custom: NOT_YET, shapes: NOT_YET };

const kick = (productId: number, model: string): NuPhyU1Model => ({
  productId,
  model,
  board: 'Kick75',
  side: 'Side lights',
  custom: { from: '5.0.3.8' },
  shapes: { from: '5.0.3.8' },
  tapHold: { from: '4.0.6.5' },
  toggle: { from: '4.0.4.5' },
});
const air75 = (productId: number, model: string, board: string, custom: string): NuPhyU1Model => ({
  productId,
  model,
  board,
  side: 'Side lights',
  custom: { from: custom },
  shapes: { from: '1.0.17.6' },
  ...(board === 'Air75V3' ? { tapHold: { from: '1.0.1.5', until: '0.0.10.6' } } : {}),
  toggle: { from: '1.0.2.5', until: '0.0.10.6' },
});
const air = (productId: number, model: string, board: string): NuPhyU1Model => ({
  productId,
  model,
  board,
  side: 'Side lights',
  ...LATER,
});
const halo = (productId: number, model: string, board: string): NuPhyU1Model => ({
  productId,
  model,
  board,
  noIdentify: true,
  side: 'Halo light',
  ...LATER,
});
/** The side light of the Node series has fixed colours. */
const node = (productId: number, model: string, board: string): NuPhyU1Model => ({
  productId,
  model,
  board,
  ...LATER,
});

/** NuPhy's keyboards with ordinary switches that run this firmware, as NuPhy's own web app lists them. */
export const NUPHY_U1_MODELS: readonly NuPhyU1Model[] = [
  kick(0x1026, 'Kick75'),
  kick(0x1027, 'Kick75 (high profile)'),
  air75(0x1028, 'Air75 V3', 'Air75V3', '1.0.16.6'),
  air75(0x102a, 'Air75 V3 ISO', 'Air75V3ISO', '2.0.0.7'),
  air75(0x1029, 'Air75 V3 JIS', 'Air75V3JIS', '2.0.0.7'),
  air(0x102b, 'Air65 V3', 'Air65V3'),
  air(0x1040, 'Air65 V3 ISO', 'Air65V3ISO'),
  air(0x1042, 'Air65 V3 JIS', 'Air65V3JIS'),
  air(0x102d, 'Air100 V3', 'Air100V3'),
  air(0x1039, 'Air100 V3 ISO', 'Air100V3ISO'),
  air(0x103f, 'Air100 V3 JIS', 'Air100V3JIS'),
  halo(0x102f, 'Halo65 Lite', 'Halo65Lite'),
  halo(0x102c, 'Halo75 Lite', 'Halo75Lite'),
  halo(0x102e, 'Halo96 Lite', 'Halo96Lite'),
  halo(0x1043, 'Halo75 V2 ISO', 'Halo75V2ISO'),
  halo(0x1044, 'Halo96 V2 ISO', 'Halo96V2ISO'),
  node(0x1030, 'Node75', 'Node75'),
  node(0x1031, 'Node75 (high profile)', 'Node75High'),
  node(0x1034, 'Node75 ISO', 'Node75ISO'),
  node(0x1035, 'Node75 ISO (high profile)', 'Node75HighISO'),
  node(0x1032, 'Node75 JIS', 'Node75JIS'),
  node(0x1033, 'Node75 JIS (high profile)', 'Node75HighJIS'),
  node(0x1037, 'Node100', 'Node100'),
  node(0x1036, 'Node100 (high profile)', 'Node100High'),
  node(0x103b, 'Node100 ISO', 'Node100ISO'),
  node(0x1038, 'Node100 ISO (high profile)', 'Node100HighISO'),
  node(0x103c, 'Node100 JIS', 'Node100JIS'),
  node(0x103a, 'Node100 JIS (high profile)', 'Node100HighJIS'),
];
export const nuPhyU1Model = (vendorId: number, productId: number): NuPhyU1Model | undefined =>
  vendorId === VENDOR ? NUPHY_U1_MODELS.find((m) => m.productId === productId) : undefined;

/** More parts count as newer, as in NuPhy's app: 1.0.0 comes before 1.0.0.5. */
function compare(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  if (x.length !== y.length) return x.length - y.length;
  return x.map((v, i) => v - y[i]!).find((d) => d !== 0) ?? 0;
}
export const hasFeature = (since: Since | undefined, firmware: string | null): boolean =>
  !since ||
  (firmware !== null &&
    (compare(firmware, since.from) >= 0 ||
      (since.until !== undefined && compare(firmware, since.until) <= 0)));

export interface DrawnKey {
  /** QMK key code the key has in Windows mode from the factory. */
  code: number;
  light: number | null;
  x: number;
  y: number;
  w: number;
  h: number;
}
type Boards = Record<string, string>;

/** `code[:light]@x,y[,w[,h]]`, separated by spaces; `=other` for a board drawn like another one. */
export function parseBoard(all: Boards, name: string): DrawnKey[] {
  const text = all[name];
  if (text === undefined) throw new Error(`No key drawing called ${name}.`);
  if (text.startsWith('=')) return parseBoard(all, text.slice(1));
  return text.split(' ').map((k) => {
    const [head, place] = k.split('@') as [string, string];
    const [code, light] = head.split(':') as [string, string | undefined];
    const [x, y, w = 1, h = 1] = place.split(',').map(Number) as [number, number];
    return {
      code: parseInt(code, 16),
      light: light === undefined ? null : Number(light),
      x,
      y,
      w,
      h,
    };
  });
}
let file: Promise<Boards> | undefined;
export const loadBoard = async (name: string): Promise<DrawnKey[]> =>
  parseBoard(
    await (file ??= import('./boards-data.js').then(
      (m: { default: unknown }) => m.default as Boards,
    )),
    name,
  );

const TOUCH: Record<number, string> = {
  0xa8: 'Mute',
  0xaa: 'Vol −',
  0xa9: 'Vol +',
  0xab: 'Next',
  0x7e1b: 'Colour',
};
const LABELS: Record<number, string> = {
  0x5221: 'Fn',
  0x7e0b: 'Shot',
  0x7e40: 'Lock',
  0x7e45: 'Desk',
  0x7e46: 'Tasks',
  0x7e50: 'Ctrl C',
  0x7e56: 'Flex',
  0xb2: 'Calc',
};
const isKey = (code: number) => code <= 0xa4 || (code >= 0xe0 && code <= 0xe7);

/**
 * The drawing with the keyboard's own key numbers, found by what each key does from the factory (the
 * table of Windows mode). A key the table does not hold is drawn, but cannot be chosen.
 */
export function drawnLayout(
  model: NuPhyU1Model,
  drawing: readonly DrawnKey[],
  factory: readonly number[] | null,
): KeyboardLayout {
  const used = new Set<number>();
  const slotOf = (code: number): number => {
    const slot = factory?.findIndex(
      (c, i) => !used.has(i) && (c === code || (code === 0x5221 && layerKey(c) === 1)),
    );
    if (slot === undefined || slot < 0) return -1;
    used.add(slot);
    return slot;
  };
  // Three narrow keys stand for the knob (turn, press, turn), five for the touch bar of a Node.
  const knob = !drawing.some((k) => k.code === 0xab);
  const label = ({ code, w }: DrawnKey) =>
    w < 0.7
      ? knob
        ? ({ 0xaa: '↺', 0xa9: '↻' }[code] ?? '●')
        : TOUCH[code]!
      : (LABELS[code] ?? (isKey(code) ? capUsageName(0x07, code) : '•'));
  const keys = drawing.map((k, i): PhysicalKey => {
    const slot = slotOf(k.code);
    return {
      id: slot < 0 ? `d${i}` : `s${slot}`,
      label: label(k),
      slot,
      light: k.light,
      usage: isKey(k.code) && k.w >= 0.7 ? k.code : 0,
      x: k.x,
      y: k.y,
      w: k.w,
      h: k.h,
    };
  });
  return {
    id: `nuphy-${model.productId.toString(16)}`,
    name: `NuPhy ${model.model}`,
    ...fitKeys(keys),
    source:
      'NuPhy’s own web app (NuPhyIO): key drawing and light numbers; key numbers from the keyboard’s factory key table',
  };
}
