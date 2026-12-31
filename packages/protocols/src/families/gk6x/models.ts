import { ProtocolError, capUsageName, fitKeys, keyboardUsages } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { SOURCE } from './constants.js';

/** HID usage of a position in the key table: the same for every model up to position 104. */
function usageOf(slot: number): number {
  if (slot > 104) return 0;
  if (slot < 10) return [0, 0x65, 0xe0, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7][slot]!;
  // Letters, digits and the main block follow HID, without the ISO key 0x32.
  return slot < 56 ? slot - 6 : slot - 5;
}

const NAMED = new Map(keyboardUsages().map((u) => [u.name, u.usage]));

/** Colours are stored for this many lights. A few models list 999 for a key without one. */
export const LIGHTS = 176;
const lit = (light: number) => light >= 0 && light < LIGHTS;

export interface Gk6xBoard {
  id: number;
  layout: KeyboardLayout;
  /** Lights that belong to a key drawn elsewhere: a second light, or the same key of another build. */
  twins: ReadonlyMap<number, readonly number[]>;
  lit: boolean;
}

/**
 * models.json: `[model number, name, firmware number, picture]`, and one line for each picture. The
 * line starts with the highest position the board uses; then `position,light,x,y[,width[,height]]` in
 * key units for each key, `/label` where the maker names another key than the position does, and
 * `/label/lights` for more lights of that key. Position -1 is a light without a key, light -1 a key without one.
 */
function draw(line: string): Omit<Gk6xBoard, 'id' | 'lit'> & { highest: number } {
  const [highest, ...entries] = line.split(' ');
  const twins = new Map<number, number[]>();
  const keys = entries.map((entry, n): PhysicalKey => {
    const [place, text, more] = entry.split('/');
    const name = text?.replaceAll('_', ' ');
    const [slot, light, x, y, w = 1, h = 1] = place!.split(',').map(Number) as number[];
    // The firmware keeps its Fn keys to itself.
    const fixed = slot! < 0 || slot === 0 || name === 'Fn';
    const usage = fixed ? 0 : name ? (NAMED.get(name) ?? 0) : usageOf(slot!);
    if (more && lit(light!)) twins.set(light!, more.split(',').map(Number).filter(lit));
    return {
      id: `k${slot! < 0 ? `l${n}` : slot}`,
      label: usage ? capUsageName(7, usage) : name || (slot === 0 ? 'Fn' : ''),
      slot: fixed ? -1 : slot!,
      light: lit(light!) ? light! : null,
      usage,
      x: x!,
      y: y!,
      w,
      h,
    };
  });
  return {
    highest: Number(highest),
    twins,
    layout: { id: '', name: '', source: SOURCE, ...fitKeys(keys) },
  };
}

export async function lookup(id: number, firmware: number, count: number): Promise<Gk6xBoard> {
  const { models, pictures } = (await import('./data.js')).default;
  const model = models.find((m) => m[0] === id);
  if (!model) throw new ProtocolError(`Unknown GK6X model number ${id}.`);
  const [, name, fw, picture] = model as [number, string, number, number];
  const { highest, twins, layout } = draw(pictures[picture]!);
  if (fw !== firmware || count <= highest)
    throw new ProtocolError(`The ${name} answers with another firmware than the one on record.`);
  return {
    id,
    twins,
    // Some are only listed as “61 RGB”.
    layout: { ...layout, id: `gk6x-${id}`, name: /^\d/.test(name) ? `GK6X ${name}` : name },
    lit: !name.includes('NOLED'),
  };
}
