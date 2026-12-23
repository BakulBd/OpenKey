import { capUsageName } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import makerIndex from './maker-index.json' with { type: 'json' };
import index from './web-index.json' with { type: 'json' };

/** One key of a row: [key number, HID usage, name, layout class]. */
export type WebKey = [number, number, string, string];

/**
 * A board as `pnpm ajazz-web` stores it, from the configuration AJAZZ's own web driver
 * (ajazz.driveall.cn) keeps for it.
 */
export interface RawWebBoard {
  vendorId: number;
  productId: number;
  /** USB product name, part of the web driver's own key. */
  name: string;
  /** The entry is the board's 2.4 GHz receiver. */
  wireless?: boolean;
  /**
   * [maker, product] numbers a receiver relays from its keyboard. Receivers share one USB identity
   * and a general name; these tell which keyboard is behind it.
   */
  relays?: [number, number];
  /** Picture the web driver shows: the only place some boards' model name appears. */
  picture: string;
  /** Keycap language, when not US English. */
  language?: string;
  /** Pages the web driver offers: customKeys, lighting, macro, performance, advancedKeys, tft … */
  routes: string[];
  /** The board has an Fn layer to edit. */
  fn: boolean;
  /** Keys whose Fn function is fixed. */
  fnDisabled: number[];
  /** Keyboard functions offered beyond those of the factory Fn layer (see functions.ts). */
  functions?: number[];
  /** Keyboard functions are offered on the main layer too. */
  baseFunctions?: boolean;
  brightness?: [number, number];
  speed?: [number, number];
  /** Lighting effects beyond the common list, and common ones this board lacks. */
  extraEffects?: number[];
  hiddenEffects?: number[];
  /** Modes of the separate light box. */
  lightBox?: number[];
  /** Advanced keys on offer: DKS, MT, TGL, SOCD, RS, MPT. */
  advanced?: string[];
  /** Report rates on offer, in Hz. */
  rates?: number[];
  /** Key response time 1–5 can be set. */
  keyDelay?: boolean;
  /** Actuation range in millimetres (magnetic switches). */
  travel?: [number, number];
  /** Top and bottom dead zones can be set. */
  deadZone?: boolean;
  /** Screen size in pixels. */
  screen?: [number, number];
  /** Key numbers of the knob's functions. */
  wheel?: { left: number; right: number; center?: number };
  /** The macro space the keyboard reports is its real one (otherwise 512 bytes). */
  macroSpace: boolean;
  /** Which of the shared key arrangements the board has. */
  rows: number;
  /** AJAZZ has since taken the board out of its web driver. */
  dropped?: boolean;
}

export interface WebBoardFile {
  rows: WebKey[][][];
  boards: RawWebBoard[];
}

/**
 * One key of a board of the makers' app: [key number or -1, HID usage or -1, left edge, width, name
 * where it is not the usual one, rows it covers], in key units.
 */
export type MakerKey =
  | [number, number, number, number]
  | [number, number, number, number, string]
  | [number, number, number, number, string, number];

/**
 * A board as `pnpm maker-app` stores it, from the app that AULA, Epomaker, LEOBOG and many other
 * makers ship under their own name. It speaks the same protocol as AJAZZ's web driver.
 */
export interface RawMakerBoard extends Omit<RawWebBoard, 'picture' | 'language' | 'dropped'> {
  /** Missing where neither the app nor the product name says who makes it. */
  brand?: string;
  /** Brand and model, or empty where the board only has a general name. */
  title: string;
}

export interface MakerBoardFile {
  rows: MakerKey[][][];
  boards: RawMakerBoard[];
}

/** [vendor ID, product ID, product name, 1 for a receiver] */
export type WebIndexRow = [number, number, string, 0 | 1];

/** A board with its key rows, from AJAZZ's web driver or, with `maker`, from the makers' app. */
export type WebBoard = Omit<RawWebBoard, 'rows'> & {
  rows: WebKey[][];
  maker?: { brand: string; title: string; keys: MakerKey[][] };
};

export interface WebIdentity {
  vendorId: number;
  productId: number;
  name: string;
  wireless: boolean;
  /** Only the other makers' app lists it, not AJAZZ. */
  maker: boolean;
}

const AJAZZ_INDEX = index as WebIndexRow[];
const INDEX = [...AJAZZ_INDEX, ...(makerIndex as WebIndexRow[])];

/** AK680 boards are sold under slightly different product names; public tools address all of them. */
const AK680 = /AK680/i;

/**
 * The entry for a device: the exact product name, or the only board AJAZZ has on that USB ID.
 * A receiver needs its exact name: its USB identity belongs to the radio chip, not to a keyboard.
 */
export function webIdentity(
  vendorId: number,
  productId: number,
  productName: string,
): WebIdentity | undefined {
  const here = ([v, p]: WebIndexRow) => v === vendorId && p === productId;
  const same = AJAZZ_INDEX.filter(here);
  const wired = same.filter(([, , , radio]) => !radio);
  const hit =
    INDEX.find((row) => here(row) && row[2] === productName.trim()) ??
    (AK680.test(productName) ? wired.find(([, , n]) => AK680.test(n)) : undefined) ??
    (same.length === 1 ? wired[0] : undefined);
  return (
    hit && {
      vendorId: hit[0],
      productId: hit[1],
      name: hit[2],
      wireless: hit[3] === 1,
      maker: !AJAZZ_INDEX.includes(hit),
    }
  );
}

/** The device is certainly the board of `id`: what its maker's driver sends it may be sent unasked. */
export const isListed = (id: WebIdentity | undefined, productName: string): boolean =>
  !!id && (id.name === productName.trim() || (AK680.test(productName) && AK680.test(id.name)));

let boards: Promise<WebBoard[]> | undefined;
/** Every board of both sources; the makers' app has more receivers on the same USB identities. */
const load = () =>
  (boards ??= Promise.all([import('./web-boards-data.js'), import('./maker-boards-data.js')]).then(
    (files: { default: unknown }[]) => {
      const web = files[0]!.default as WebBoardFile;
      const maker = files[1]!.default as MakerBoardFile;
      return [
        ...web.boards.map((b): WebBoard => ({ ...b, rows: web.rows[b.rows]! })),
        ...maker.boards.map(({ brand = '', title, rows, ...b }): WebBoard => ({
          ...b,
          picture: '',
          rows: [],
          maker: { brand, title, keys: maker.rows[rows]! },
        })),
      ];
    },
  ));

/** Every board OpenKey knows from the two sources. */
export const allWebBoards = (): Promise<readonly WebBoard[]> => load();

/**
 * The board for an identity. For a receiver, `relays` are the numbers it reports for the keyboard
 * behind it; without a matching entry there is no board.
 */
export async function loadWebBoard(
  id: WebIdentity,
  relays?: readonly [number, number],
): Promise<WebBoard | null> {
  const same = (await load()).filter(
    (b) => b.vendorId === id.vendorId && b.productId === id.productId && b.name === id.name,
  );
  return (
    same.find((b) => b.relays && relays?.[0] === b.relays[0] && relays[1] === b.relays[1]) ??
    same.find((b) => !b.relays) ??
    null
  );
}

/** Boards AJAZZ's file names only "AJAZZ KEYBOARD", named by projects that own one. */
const NAMED: Record<string, string> = {
  '3141:10025': 'AK029 ULTRA', // the web driver's picture is AJAZZ_AK029_ULTRA
  '3141:32839': 'MK87', // w32394045-dotcom/ajazz-mk87 (MIT), tested on the keyboard
  '3141:65278:1:18': 'MK87',
};
/** Names that say nothing about the model. */
const GENERAL = /^((ajazz|gaming|usb) )?keyboard$|dongle$/i;
const LANGUAGES: Record<string, string> = {
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  ja: 'Japanese',
};
/** Model names in the web driver's picture names. */
const PICTURES: [RegExp, string][] = [
  [/^AK870MC/, 'AK870MC'],
  [/^AK980_8803/, 'AK980 V2 PRO'],
  [/^AK980_(PRO|8802)/, 'AK980 PRO'],
  [/SK98/, 'SK98'],
  [/^AK820(_|$)/, 'AK820'],
];

/** What OpenKey calls the board: the model where it is known, otherwise what can be seen of it. */
export function boardName(b: WebBoard): string {
  if (b.maker) return makerName(b);
  const key = [b.vendorId, b.productId, ...(b.relays ?? [])].join(':');
  const general = GENERAL.test(b.name.trim());
  let model =
    NAMED[key] ??
    (general
      ? PICTURES.find(([re]) => re.test(b.picture))?.[1]
      : b.name
          .replace(/^AJAZZ /i, '')
          .replace(/ 2\.4G$/i, '')
          .replace(/^820/, 'AK820')
          .replace(/^(AK\d+)(MAX|PRO)$/i, '$1 $2')
          .replace(/ Lightles$/i, ' (no lights)'));
  const notes: string[] = [];
  const language = LANGUAGES[b.language ?? ''];
  if (language) notes.push(language);
  if (!model) {
    model = 'keyboard';
    notes.push(`${b.rows.flat().length} keys`);
    if (b.screen) notes.push(`${b.screen[0]}×${b.screen[1]} screen`);
  }
  if (b.wireless) notes.push('2.4 GHz receiver');
  const maker = /^(CSOL|MJ84|gW997)/.test(model) ? '' : 'AJAZZ ';
  return `${maker}${model}${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

function makerName(b: WebBoard): string {
  const { brand, title, keys } = b.maker!;
  const notes = [
    ...(title ? [] : [`${keys.flat().length} keys`]),
    ...(b.wireless ? ['2.4 GHz receiver'] : []),
  ];
  return `${title || (brand ? `${brand} keyboard` : 'Keyboard')}${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

/** Who says how the board works, for notes and messages. */
export const boardSource = (b: Pick<WebBoard, 'maker'> | null): string =>
  b?.maker ? 'the maker’s own app' : 'AJAZZ’s web driver';

const hex = (n: number) => n.toString(16).padStart(4, '0');
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** A stable id: the USB identity, with the name where AJAZZ uses one identity for several boards. */
export function boardId(
  b: Pick<WebBoard, 'vendorId' | 'productId' | 'name' | 'relays' | 'wireless' | 'maker'>,
) {
  const usb = `${hex(b.vendorId)}-${hex(b.productId)}`;
  if (b.maker) {
    // "KEYBOARD" and "Keyboard" are two keyboards; only their size tells them apart.
    const size = b.maker.title ? '' : `-${b.maker.keys.flat().length}`;
    return `maker-${usb}-${slug(b.name)}${size}${b.relays ? `-${b.relays.join('-')}` : ''}`;
  }
  if (b.wireless) return `ajazz-rx-${usb}-${b.relays?.[1] ?? slug(b.name)}`;
  const shared = AJAZZ_INDEX.filter(([v, p]) => v === b.vendorId && p === b.productId).length > 1;
  return `ajazz-web-${usb}${shared ? `-${slug(b.name)}` : ''}`;
}

const SOURCE =
  'AJAZZ’s own web driver (ajazz.driveall.cn): board configuration, key rows and key numbers; matched by USB identity and product name';

const MAKER_SOURCE =
  'the app AULA, Epomaker, LEOBOG and other makers ship: board configuration, key numbers and drawing; matched by USB identity and product name';

/**
 * The knob's turns and press are entries of the key table; the sources do not say where it sits, so
 * it goes to the right of the top row.
 */
function addKnob(b: WebBoard, keys: PhysicalKey[]): void {
  if (!b.wheel) return;
  const x = Math.max(...keys.filter((k) => k.y === 0).map((k) => k.x + k.w)) + 0.25;
  const parts = (
    [
      ['left', '↺'],
      ['center', '●'],
      ['right', '↻'],
    ] as const
  ).flatMap(([part, label]) => {
    const slot = b.wheel![part];
    return slot === undefined ? [] : [{ part, label, slot }];
  });
  for (const [i, { part, label, slot }] of parts.entries())
    keys.push({
      id: `knob-${part}`,
      label,
      slot,
      light: null,
      usage: 0,
      x: x + i * 0.5,
      y: 0,
      w: 0.5,
      h: 1,
    });
}

const FN = 0xaf;

/** A board of the makers' app, whose keys come with their places. */
function makerLayout(b: WebBoard, id: string, name: string): KeyboardLayout {
  const lit = b.routes.includes('lighting');
  const keys = b.maker!.keys.flatMap((row, y) =>
    row.map(([value, usage, x, w, label, h], i): PhysicalKey => {
      const isFn = usage === FN;
      const known = usage >= 0 && !isFn;
      return {
        id: value < 0 ? `r${y}c${i}` : `k${value}`,
        label: label || (isFn ? 'Fn' : capUsageName(0x07, usage)),
        slot: isFn ? -1 : value,
        light: lit && value >= 0 ? value : null,
        usage: known ? usage : 0,
        x,
        y,
        w,
        h: h ?? 1,
        ...(b.fnDisabled.includes(value) ? { fnLocked: true } : {}),
      };
    }),
  );
  addKnob(b, keys);
  return {
    id,
    name,
    width: Math.max(...keys.map((k) => k.x + k.w)),
    height: Math.max(...keys.map((k) => k.y + k.h)),
    keys,
    source: MAKER_SOURCE,
  };
}

const ESC = 0x29;
const DIGIT_1 = 0x1e;

/** Width in key units from a `w-N` class: N + 2 pixels per 16 (Ctrl w-18 = 1.25, Tab w-22 = 1.5). */
const units = (px: number) => Math.round(((px + 2) / 16) * 4) / 4;

/**
 * The board drawn from the web driver's own rows: key widths from its `w-N` classes, gaps from its
 * margin classes, and flexible keys (`flex-1`, `ml-auto`, `mr-auto`) filling the row to the width of
 * the widest fixed row.
 */
export function webLayout(b: WebBoard, id = boardId(b), name = boardName(b)): KeyboardLayout {
  if (b.maker) return makerLayout(b, id, name);
  type Item = { key?: [number, number, string]; w: number; flex: boolean; h: number };
  // A few entries leave Esc out of the key table. It is on the board, so it is drawn, but as a key
  // the driver does not write: its number is not in the source.
  const esc = !b.rows.flat().some(([, usage]) => usage === ESC) && b.rows[0]?.[0]?.[1] === DIGIT_1;
  const rows: Item[][] = b.rows.map((row, y) => {
    const items: Item[] = [];
    for (const [i, [value, usage, label, cls]] of row.entries()) {
      let t = cls.split(/\s+/).filter(Boolean);
      const px = (p: string) => Number(t.find((c) => c.startsWith(p))?.slice(p.length));
      if (esc && y === 0 && i === 0) {
        // The gap the source leaves there, if any, is the place of the key.
        const w = px('ml-') > 0 ? Math.max(1, units(px('ml-') - 2)) : 1;
        items.push({ key: [-1, ESC, 'Esc'], w, flex: false, h: 1 });
        t = t.filter((c) => !c.startsWith('ml-'));
      }
      if (t.includes('ml-auto')) items.push({ w: 0, flex: true, h: 1 });
      else if (px('ml-') > 0) items.push({ w: units(px('ml-') - 2), flex: false, h: 1 });
      const w = px('w-');
      items.push({
        key: [value, usage, label],
        w: w > 0 ? units(w) : 1,
        flex: t.includes('flex-1'),
        h: px('h-') > 0 ? Math.max(1, Math.round((px('h-') + 2) / 16)) : 1,
      });
      if (t.includes('mr-auto')) items.push({ w: 0, flex: true, h: 1 });
      else if (px('mr-') > 2) items.push({ w: units(px('mr-') - 2), flex: false, h: 1 });
    }
    return items;
  });
  const fixed = (r: Item[]) => r.reduce((a, i) => a + (i.flex && !i.key ? 0 : i.flex ? 1 : i.w), 0);
  const width = Math.max(...rows.map(fixed));
  const keys: PhysicalKey[] = [];
  rows.forEach((r, y) => {
    const flexes = r.filter((i) => i.flex).length;
    const spare = Math.max(0, width - fixed(r));
    let x = 0;
    for (const i of r) {
      const w = i.flex ? (i.key ? 1 : 0) + spare / flexes : i.w;
      if (i.key) {
        const [value, usage, label] = i.key;
        const isFn = usage === 175 || label === 'Fn';
        keys.push({
          id: value < 0 ? 'esc' : `k${value}`,
          label: label.replace(/^ˉ /, '').replaceAll('\\\\', '\\').trim(),
          slot: isFn ? -1 : value,
          light: value >= 0 && b.routes.includes('lighting') ? value : null,
          usage: usage <= 0xe7 ? usage : 0,
          x: Math.round(x * 4) / 4,
          y,
          w: Math.max(1, Math.round(w * 4) / 4),
          h: i.h,
          ...(b.fnDisabled.includes(value) ? { fnLocked: true } : {}),
        });
      }
      x += w;
    }
  });
  // A two-row key (ISO Enter, number-pad +) that would cover the key below keeps one row.
  for (const k of keys)
    if (
      k.h > 1 &&
      keys.some(
        (o) =>
          o !== k &&
          o.y > k.y &&
          o.y < k.y + k.h &&
          o.x < k.x + k.w - 0.01 &&
          k.x < o.x + o.w - 0.01,
      )
    )
      k.h = 1;
  // Rounding can make neighbours touch: trim the left key back to its neighbour.
  for (const k of keys)
    for (const o of keys)
      if (o !== k && o.y === k.y && k.x < o.x && k.x + k.w > o.x + 0.01)
        k.w = Math.max(0.5, o.x - k.x);
  addKnob(b, keys);
  return {
    id,
    name,
    width: Math.max(...keys.map((k) => k.x + k.w)),
    height: Math.max(...keys.map((k) => k.y + k.h)),
    keys,
    source: SOURCE,
  };
}
