import { ProtocolError } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { BY_TECH_PICTURES } from '@openkey/devices';
import { FN_VK, vkUsage } from '../rk-classic/keytable.js';
import { MATRIX_KEYS, isFnCode } from './matrix.js';
import { rkFactory } from './rkkeys.js';
import type { RkByTechKeys } from './rkkeys.js';

/**
 * Key tables of the AULA and AJAZZ boards on this protocol (`Fw=24`), from the vendors' own Windows
 * drivers (`pnpm aula-keys`). The model code does not always say which keys a board has: some F75
 * have Fn one place further right, and the ANSI and the ISO F75 answer with the same code. So the
 * driver reads the normal layer once and keeps the tables that fit what the keyboard holds; between
 * the two shapes, which hold the same keys, the owner chooses.
 */
export interface AulaTable {
  id: string;
  keys: RkByTechKeys;
}

/** Which picture shows a table's keys. */
const PICTURE: Record<string, string> = {
  f75: 'aula-f75',
  'f75-fn59': 'aula-f75',
  'f75-iso': 'aula-f75-iso',
  'f75-kr': 'aula-f75',
  f87: 'aula-tkl',
  'ak870-v2': 'aula-tkl',
  f99: 'aula-f99',
  'f99-pro': 'aula-f99-pro',
  f108: 'aula-f108',
};
export const AULA_TABLES: readonly string[] = Object.keys(PICTURE);

const VK = { RIGHT_ALT: 0xa5, RIGHT_CTRL: 0xa3 } as const;
const RIGHT_CTRL_CODE = 0x00100000;
/** The key left of a tall Enter: "\\" in the driver's file, HID usage 0x32 on a stock F75. */
const ISO_KEY: [index: number, code: number] = [75, 0x32];

/**
 * F75 units whose two keys right of the space bar are Alt (53) and Fn (59). The driver's file does
 * not show them; the factory settings of a stock F75 do (bakiakyol/aula-f75-hub, `backup/`, MIT).
 */
function fnAt59(t: RkByTechKeys): RkByTechKeys {
  return {
    ...t,
    fn1: [...t.fn1, [53, 9, RIGHT_CTRL_CODE]],
    keys: t.keys.map((k) => {
      if (k[4] === FN_VK) return [k[0], k[1], k[2], k[3], VK.RIGHT_ALT, k[5]];
      if (k[4] === VK.RIGHT_CTRL) return [k[0], k[1], k[2], k[3], FN_VK, k[5]];
      return k;
    }),
  };
}

/** Loaded only when such a board connects. */
export async function aulaTables(ids: readonly string[]): Promise<AulaTable[]> {
  const mod: { default: unknown } = await import('./aula-keys-data.js');
  const all = mod.default as Record<string, RkByTechKeys>;
  return ids.map((id) => {
    if (id === 'f75-fn59') return { id, keys: fnAt59(all['f75']!) };
    const keys = all[id];
    if (!keys) throw new ProtocolError(`No key table “${id}”.`);
    return { id, keys: id === 'f75-iso' ? { ...keys, direct: [...keys.direct, ISO_KEY] } : keys };
  });
}

/**
 * How well a table fits the keys in the normal layer, from 0 to 1; 0 when it cannot be this
 * keyboard's. Changed keys only lower the share. What rules a table out: Fn elsewhere (it never
 * changes), many of its keys empty, or many keys it does not know. A few unknown ones are normal,
 * because the firmware of one shape also holds the extra keys of the other.
 */
export function tableFit(table: AulaTable, codes: readonly number[]): number {
  const factory = rkFactory(table.keys, 0);
  let same = 0;
  let empty = 0;
  for (const [index, code] of factory) {
    if (codes[index] === code) same++;
    else if (!codes[index]) empty++;
  }
  const unknown = codes.filter((c, i) => c !== 0 && !factory.has(i)).length;
  const fn = table.keys.keys.find((k) => k[4] === FN_VK)?.[5];
  const share = factory.size ? same / factory.size : 0;
  const possible =
    empty <= MAX_ODD && unknown <= MAX_ODD && (fn === undefined || isFnCode(codes[fn] ?? 0));
  return possible && share >= MIN_FIT ? share : 0;
}
const MIN_FIT = 0.6;
const MAX_ODD = 8;

/** The tables that can be this keyboard's, best first; tables that fit equally keep their order. */
export function fittingTables(tables: readonly AulaTable[], codes: readonly number[]): AulaTable[] {
  return tables
    .map((table) => ({ table, fit: tableFit(table, codes) }))
    .filter((t) => t.fit > 0)
    .sort((a, b) => b.fit - a.fit)
    .map((t) => t.table);
}

/** Without a model table, a tie cannot be resolved by the order of the pictures. */
export async function recogniseTable(codes: readonly number[]): Promise<AulaTable | null> {
  let best = 0;
  let winner: AulaTable | null = null;
  for (const table of await aulaTables(AULA_TABLES)) {
    const fit = tableFit(table, codes);
    if (fit > best) {
      best = fit;
      winner = table;
    } else if (fit === best) winner = null;
  }
  return winner;
}

/** Wide (ANSI) or tall (ISO) Enter key. */
export const tableShape = (t: AulaTable): 'ansi' | 'iso' =>
  t.id.endsWith('-iso') ? 'iso' : 'ansi';

/** The picture of a table's board, with keys and lights numbered by the keyboard's own matrix. */
export function aulaLayout(id: string, name: string, table: AulaTable): KeyboardLayout {
  const picture = BY_TECH_PICTURES[PICTURE[table.id] ?? ''];
  if (!picture) throw new ProtocolError(`No picture for key table “${table.id}”.`);
  const free = new Map(table.keys.keys.map((k) => [k[5], k[4]]));
  const take = (test: (vk: number) => boolean): [index: number, vk: number] | undefined => {
    for (const [index, vk] of free)
      if (test(vk)) {
        free.delete(index);
        return [index, vk];
      }
    return undefined;
  };
  const isFn = (k: PhysicalKey) => k.label === 'Fn';
  const placed = new Map<PhysicalKey, [number, number]>();
  for (const k of picture.keys) {
    const hit = isFn(k)
      ? undefined
      : take((vk) => {
          const u = vkUsage(vk);
          if (!u) return false;
          // The key left of a tall Enter is "#" in the picture and "\" in the vendor's table.
          if (k.usage === 0x32) return !u.consumer && u.usage === 0x31;
          return k.usage ? !u.consumer && u.usage === k.usage : u.consumer && u.label === k.label;
        });
    if (hit) placed.set(k, hit);
  }
  // What is left right of the space bar is Fn and its neighbour, in the order of the table.
  const rest = picture.keys.filter((k) => !placed.has(k)).sort((a, b) => a.x - b.x);
  const indices = [...free].sort((a, b) => a[0] - b[0]);
  if (rest.length !== indices.length)
    throw new ProtocolError(`Picture and key table of “${table.id}” do not match.`);
  rest.forEach((k, i) => placed.set(k, indices[i]!));
  const keys = picture.keys.map((k): PhysicalKey => {
    const [index, vk] = placed.get(k)!;
    const u = vkUsage(vk);
    const fn = vk === FN_VK;
    return {
      ...k,
      id: `k${index}`,
      label: fn ? 'Fn' : isFn(k) || rest.includes(k) ? (u?.label ?? 'Lang') : k.label,
      slot: fn ? -1 : index,
      light: index < MATRIX_KEYS ? index : null,
      usage: u && !u.consumer ? u.usage : 0,
    };
  });
  return {
    ...picture,
    id,
    name,
    keys,
    source: 'Key numbers from the vendor’s Windows driver (KB.ini); drawn after its own picture.',
  };
}
