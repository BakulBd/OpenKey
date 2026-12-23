/**
 * Builds packages/protocols/src/families/royuan/boards.json and the catalogue's
 * packages/devices/src/royuan-app.json from the ROYUAN web driver (iotdriver.qmk.top), the app that
 * Akko, MonsGeek, Epomaker, Attack Shark and about 200 other makers ship under their own name.
 *
 *   pnpm royuan-app <path to the app's main_*.js>
 *
 * A keyboard answers the identify command with the number the app lists it under, so every board gets
 * its own name, key drawing, factory key map, light effects and ranges. Facts only: the script is
 * read as text and never run. Wired keyboards with the vendor collection FFFF:0002 are taken; their
 * 2.4 GHz receivers, mice and boards of older command sets are not.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type {
  RoyuanBoard,
  RoyuanBoardFile,
  RoyuanEffect,
  RoyuanFnTable,
  RoyuanKey,
} from '../../../packages/protocols/src/families/royuan/boards.js';
import type { RoyuanAppRow } from '../../../packages/devices/src/royuan-app.js';
import { readLiteral } from '../../ajazz-web/src/literal.js';
import type { Literal } from '../../ajazz-web/src/literal.js';
import { brandOf, modelOf } from './names.js';

const file = process.argv[2];
if (!file) {
  console.error('usage: pnpm royuan-app <path to main_*.js>');
  process.exit(2);
}
const app = readFileSync(file, 'utf8');

type Obj = { [key: string]: Literal };
const obj = (v: Literal): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v: Literal): Literal[] => (Array.isArray(v) ? v : []);
const text = (v: Literal) => (typeof v === 'string' ? v : '');
const num = (v: Literal) => (typeof v === 'number' ? v : undefined);

/** Every place where a name gets an object or array literal, in one pass over the bundle. */
const defined = new Map<string, number[]>();
for (const m of app.matchAll(/(?<![\w$.])([\w$]+)=(?=[[{])/g)) {
  const at = defined.get(m[1]!) ?? [];
  at.push(m.index + m[0].length);
  defined.set(m[1]!, at);
}
const cache = new Map<string, Literal>();
/** The literal a name stands for: the first definition of the expected shape. */
function table(name: string, shape: (v: Literal) => boolean): Literal {
  if (cache.has(name)) return cache.get(name);
  for (const at of defined.get(name) ?? []) {
    try {
      const { value } = readLiteral(app, at);
      if (shape(value)) {
        cache.set(name, value);
        return value;
      }
    } catch {
      // Not a literal: another scope uses the same short name for something else.
    }
  }
  return undefined;
}

// ── Driver classes ──────────────────────────────────────────────────────────────────────────────

/** The index of the bracket that closes the one at `from`. */
function closing(from: number): number {
  let depth = 0;
  for (let i = from; i < app.length; i++) {
    const c = app[i]!;
    if (c === '"' || c === "'" || c === '`') {
      for (i++; app[i] !== c; i++) if (app[i] === '\\') i++;
    } else if (c === '(' || c === '{' || c === '[') depth++;
    else if ((c === ')' || c === '}' || c === ']') && --depth === 0) return i;
  }
  throw new Error('unbalanced source');
}
interface AppClass {
  parent: string | undefined;
  /** Constants set in the constructor: `field(self(o),"NAME",value)`. */
  fields: Map<string, string>;
  /** Functions the class has of its own. */
  own: Set<string>;
  /** Its function that writes a light effect. */
  light?: string;
}
const classes = new Map<string, AppClass>();
for (const m of app.matchAll(
  /(?<![\w$])([\w$]+)=\(function\((\w)\)\{[\w$]+\((\w),\2\);var \w=[\w$]+\(\3\);function \3\(\)/g,
)) {
  const from = app.indexOf('(', m.index);
  const to = closing(from);
  const body = app.slice(from, to);
  const parent = /^\)\(([\w$]+)\)/.exec(app.slice(to, to + 60))?.[1];
  const fields = new Map<string, string>();
  for (const f of body.matchAll(/[\w$]+\([\w$]+\(o\),"(\w+)",(-?[\w$.]+)\)/g))
    fields.set(f[1]!, f[2]!);
  const own = new Set(
    [...body.matchAll(/[\w$]+\([\w$]+\(o\),"(\w+)",(?!-?[\w$.]+\))|\{key:"(\w+)",/g)].map(
      (f) => (f[1] ?? f[2])!,
    ),
  );
  const light = /"setLightSetting",[^]*?(?="getLightSetting"|$)/.exec(body)?.[0].slice(0, 5000);
  classes.set(m[1]!, { parent, fields, own, ...(light ? { light } : {}) });
}
/** Board name → class: `case "yc500_x": return new C(e)`. */
const classOf = new Map<string, string>();
for (const m of app.matchAll(/((?:case"[^"]+":)+)return new ([\w$]+)\(\w\)/g))
  for (const [, name] of m[1]!.matchAll(/case"([^"]+)"/g))
    if (!classOf.has(name!)) classOf.set(name!, m[2]!);
function chain(name: string): AppClass[] {
  const out: AppClass[] = [];
  for (let k: string | undefined = classOf.get(name); k && classes.has(k);) {
    const c: AppClass = classes.get(k)!;
    out.push(c);
    k = c.parent;
  }
  return out;
}
const field = (up: AppClass[], name: string) =>
  up.find((c) => c.fields.has(name))?.fields.get(name);
const isMatrix = (v: Literal) =>
  Array.isArray(v) &&
  v.length >= 256 &&
  v.length % 4 === 0 &&
  v.every((x) => typeof x === 'number');
const matrix = (up: AppClass[], name: string) => {
  const ref = field(up, name);
  return ref ? (table(ref, isMatrix) as number[] | undefined) : undefined;
};

// ── Drawings ────────────────────────────────────────────────────────────────────────────────────

const drawingOf = new Map<string, string>();
for (const m of app.matchAll(/(?:(\w+)|"([^"]+)"):\{layout:([\w$]+)\.layout,delt:\{/g))
  drawingOf.set((m[1] ?? m[2])!, m[3]!);
const isDrawing = (v: Literal) => list(obj(v).layout).length > 5;

const Q = 0x14;
const P = 0x13;
const ONE = 0x1e;
const ZERO = 0x27;
const round = (v: number) => {
  // The app draws on a grid of about 38 pixels a key: a quarter of a key is ten times that error.
  const quarter = Math.round(v * 4) / 4;
  return Math.abs(v - quarter) < 0.07 ? quarter : Math.round(v * 20) / 20;
};

/** The drawing in key units, each key with its place in the board's key table. */
function keysOf(name: string, factory: readonly number[]): RoyuanKey[] | undefined {
  const drawing = list(obj(table(drawingOf.get(name) ?? '', isDrawing)).layout).map(obj);
  const at = (value: number) => drawing.find((k) => k.value === value);
  const span = (a: number, b: number, keys: number) => {
    const [from, to] = [at(a), at(b)];
    return from && to ? (num(to.x)! - num(from.x)!) / keys : 0;
  };
  // A number pad has no letters: its 7 and 9 are two keys apart.
  const unit =
    span(Q, P, 9) ||
    span(ONE, ZERO, 9) ||
    span(0x5f, 0x61, 2) ||
    span(ONE, ONE + 1, 1) ||
    smallest(drawing);
  if (!(unit > 15 && unit < 200)) return undefined;
  const one = at(Q) ?? at(ONE) ?? at(0x5f) ?? drawing[0]!;
  const [w1, h1] = [num(one.w)!, num(one.h)!];
  const left = Math.min(...drawing.map((k) => num(k.x)!));
  const top = Math.max(...drawing.map((k) => num(k.y)!));
  const seen = new Map<number, number>();
  const codes = Array.from({ length: factory.length / 4 }, (_, slot) => code(factory, slot));
  const keys = drawing.flatMap((k): RoyuanKey[] => {
    const value = num(k.value);
    const label = text(k.keyName).trim();
    // Which one of several keys with the same function, in the order of the key table.
    const nth = num(k.index) ?? seen.get(value ?? 0) ?? 0;
    seen.set(value ?? 0, nth + 1);
    const slot =
      value === undefined
        ? -1
        : (codes.flatMap((c, i) => (c === plain(value) ? [i] : []))[nth] ?? -1);
    const [w, h] = [num(k.w)!, num(k.h)!].map((v, i) => round((v - (i ? h1 : w1)) / unit + 1));
    const own = value === undefined || value > 0xff ? label : '';
    return [
      [
        slot >= 126 ? -1 : slot,
        value === undefined ? 0 : plain(value),
        round((num(k.x)! - left) / unit),
        round((top - num(k.y)!) / unit),
        ...((h !== 1 || own ? [w!, h!] : w !== 1 ? [w!] : []) as number[]),
        ...(own ? [own] : []),
      ] as unknown as RoyuanKey,
    ];
  });
  // A few drawings show the split space bar under the normal one, with the same key again.
  const once = keys.filter((k, i) => k[0] < 0 || keys.findIndex((o) => o[0] === k[0]) === i);
  // Taller than any keyboard: a drawing in a scale of its own (one 18-key pad).
  if (once.some((k) => k[3] > 9)) return undefined;
  // Without a drawing that fits the key table there is nothing to edit.
  return once.filter((k) => k[0] >= 0).length >= Math.min(8, once.length) ? once : undefined;
}
const smallest = (drawing: Obj[]) => {
  const xs = [...new Set(drawing.map((k) => num(k.x)!))].sort((a, b) => a - b);
  return Math.min(
    ...xs
      .slice(1)
      .map((x, i) => x - xs[i]!)
      .filter((d) => d > 15),
    Infinity,
  );
};
/** The app writes a plain key as its usage alone; a key table holds `00 00 usage 00`. */
const plain = (value: number) => (value <= 0xff ? value << 8 : value);
const code = (m: readonly number[], slot: number) =>
  ((m[slot * 4]! << 24) | (m[slot * 4 + 1]! << 16) | (m[slot * 4 + 2]! << 8) | m[slot * 4 + 3]!) >>>
  0;

const fnOf = (m: readonly number[] | undefined): RoyuanFnTable =>
  m
    ? Array.from(
        { length: Math.min(126, m.length / 4) },
        (_, slot) => [slot, code(m, slot)] as const,
      )
        .filter(([, c]) => c !== 0)
        .flat()
    : [];

// ── Light effects ───────────────────────────────────────────────────────────────────────────────

const EFFECTS = [
  'LightAlwaysOn',
  'LightBreath',
  'LightNeon',
  'LightWave',
  'LightRipple',
  'LightRaindrop',
  'LightSnake',
  'LightPressAction',
  'LightConverage',
  'LightSineWave',
  'LightKaleidoscope',
  'LightLineWave',
  'LightUserPicture',
  'LightLaser',
  'LightCircleWave',
  'LightDazzing',
  'LightRainDown',
  'LightMeteor',
  'LightPressActionOff',
  'LightTrain',
  'LightFireWorks',
];
/** Each class numbers the effects itself, and says what the speed is subtracted from. */
interface LightCode {
  modes: Map<string, number>;
  speedMax: number;
}
const lightCodes = new Map<string, LightCode>();
function lightOf(up: AppClass[]): LightCode | undefined {
  const source = up.find((c) => c.light)?.light;
  if (!source) return undefined;
  const known = lightCodes.get(source);
  if (known) return known;
  const modes = new Map<string, number>();
  for (const [, name, at] of source.matchAll(/==="(Light\w+)"\?(\d+)/g)) {
    const mode = new RegExp(`case ${at}:return [^;]*?(?<![\\w$])\\w+=(\\d+)(?=[,;])`).exec(
      source,
    )?.[1];
    if (mode && EFFECTS.includes(name!)) modes.set(name!, Number(mode));
  }
  const from = /\[2\]=(?:\w+\.(\w+)|(\d+))-\w/.exec(source);
  const speedMax = Number(from?.[2] ?? field(up, from?.[1] ?? ''));
  if (!modes.size || !Number.isInteger(speedMax)) return undefined;
  const out = { modes, speedMax };
  lightCodes.set(source, out);
  return out;
}
/** The high half of byte 4 for each choice the app offers, `right` first where it is 0. */
const isEffects = (v: Literal) => list(obj(obj(v).light).types).length > 0;
function effectsOf(ref: string, modes: Map<string, number>): RoyuanEffect[] {
  return list(obj(obj(table(ref, isEffects)).light).types)
    .map(obj)
    .flatMap((t): RoyuanEffect[] => {
      const mode = modes.get(text(t.type));
      if (!mode) return []; // off, and effects a program on the computer has to feed
      const options = list(t.options).map(text);
      return [
        [
          mode,
          (t.rgb === true ? 1 : 0) + (t.dazzle === true ? 2 : 0),
          num(t.maxValue) ?? 4,
          num(t.maxSpeed) ?? 0,
          ...(options.length ? [options.join(' ')] : []),
        ] as unknown as RoyuanEffect,
      ];
    });
}

// ── Boards ──────────────────────────────────────────────────────────────────────────────────────

/** Functions that write keys, magnetic settings or pictures: a board with its own ones is read only. */
const KEY_CODE = [
  '_getKeyMatrix',
  '_getFnKeyMatrix',
  '_setKeyConfig',
  '_setFnKeyConfig',
  'setKeyConfigSimple',
  'setFnKeyConfigSimple',
  'PerLayer',
];
const TRAVEL_CODE = ['getMultiMagnetismModes', 'setMultiMagnetismModes', 'setMagnetismMode'];

/**
 * Deepest actuation point, step, shortest and longest Rapid Trigger distance in mm. What a board does
 * not say is what the app's own sliders start from. The app keeps 0.3 mm at the bottom free.
 */
function travelOf(travel: Obj, gen2: boolean): [number, number, number, number] {
  const press = obj(travel.firePressTravel);
  return [
    Math.round(((num(travel.max) ?? 4) - 0.3) * 100) / 100,
    num(travel.step) ?? (gen2 ? 0.01 : 0.1),
    num(press.min) ?? 0.2,
    num(press.max) ?? 2.5,
  ];
}

const drawings: string[] = [];
const fnTables: string[] = [];
const effectSets: string[] = [];
const share = (all: string[], v: unknown) => {
  const packed = JSON.stringify(v);
  if (!all.includes(packed)) all.push(packed);
  return all.indexOf(packed);
};
const skipped = new Map<string, number>();
const skip = (why: string) => void skipped.set(why, (skipped.get(why) ?? 0) + 1);

const boards: (RoyuanBoard & { usb: [number, number] })[] = [];
const ids = new Set<number>();
for (const m of app.matchAll(/\{id:\d+,vid:/g)) {
  // `spread(spread({},SHARED),{},{own})` is a shared block with changes: read both parts.
  const source = app
    .slice(m.index, closing(m.index) + 1)
    .replace(
      /[\w$]+\([\w$]+\(\{\},([\w$]+)\),\{\},(\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})\)/g,
      '{$shared:"$1",$own:$2}',
    )
    // `spread({},SHARED)`: the shared block as it is.
    .replace(/[\w$]+\(\{\},([\w$]+)\)/g, '$1')
    .replace(/(\d+)\*(\d+)/g, (_, a: string, b: string) => String(Number(a) * Number(b)))
    // `platform==="darwin"?MAC:WIN`: the Windows table.
    .replace(/[\w$.()]+==="darwin"\?[\w$]+:([\w$]+)/g, '$1');
  if (!source.includes('type:"keyboard"')) continue;
  const e = obj(readLiteral(source, 0).value);
  const ref = (name: string) => new RegExp(`[,{]${name}:([\\w$]+)`).exec(source)?.[1] ?? '';
  if (e.type !== 'keyboard' || e.usagePage !== 0xffff || e.usage !== 2) continue;
  const id = num(e.id)!;
  if (ids.has(id)) continue;
  ids.add(id);
  const name = text(e.name);
  const up = chain(name);
  // The two command sets: gen2 has its own identify answer (0x8F holds the version too).
  const gen2 = field(up, 'FEA_CMD_GET_REV') === '143';
  if (!gen2 && field(up, 'FEA_CMD_SET_KEYMATRIX_SIMPLE') !== '19') {
    skip('older command set');
    continue;
  }
  const factory = matrix(up, 'defaultMatrix');
  if (!factory || factory.length < 126 * 4) {
    skip('no key table');
    continue;
  }
  const keys = keysOf(name, factory);
  if (!keys) {
    skip('no drawing');
    continue;
  }
  // Classes below the two shared ones hold what only some boards do.
  const base = up.findIndex((c) => c.own.has('_setMacro') && c.fields.size > 20);
  const special = up.slice(0, base);
  const has = (names: string[]) => special.some((c) => names.some((n) => c.own.has(n)));
  const block = (name: string) => obj(table(name, (v) => !!v && !Array.isArray(v)));
  const inline = obj(e.otherSetting);
  const settings = !e.otherSetting
    ? block(ref('otherSetting'))
    : { ...block(text(inline.$shared)), ...inline, ...obj(inline.$own) };
  const travel = obj(settings.travel);
  const sleep =
    settings.sleep_bt || settings.sleep_24
      ? obj(settings.sleep_bt ?? settings.sleep_24)
      : undefined;
  const never = settings.sleepDeep === true || sleep?.min === 0;
  const own = !has(KEY_CODE);
  const fnSys = obj(e.fnSysLayer);
  const fnLayers = num(fnSys.win) ?? num(e.fnLayer) ?? 0;
  const magnetic = e.magnetism === true;
  const light = lightOf(up);
  const effects = light ? effectsOf(ref('layout'), light.modes) : [];
  const [rainbow, fixed] = [field(up, 'DAZZLE'), field(up, 'NORMAL')].map(Number);
  const title = text(e.displayName);
  const company = text(e.company);
  const brand = brandOf(company, title);
  const fn = own && fnLayers ? fnOf(matrix(up, 'defaultFnMatrix')) : [];
  const mac = own && fnLayers && gen2 ? fnOf(matrix(up, 'defaultMACFnMatrix')) : [];
  boards.push({
    id,
    ...(brand ? { brand } : {}),
    name: modelOf(title, brand),
    ...(gen2 ? { gen2: true } : {}),
    keys: share(drawings, keys),
    ...(own ? {} : { ownKeys: true }),
    ...(fnLayers && own ? { fnLayers } : {}),
    ...(fn.length ? { fn: share(fnTables, fn) } : {}),
    ...(mac.length ? { fnMac: share(fnTables, mac) } : {}),
    ...(effects.length ? { effects: share(effectSets, effects) } : {}),
    ...(rainbow === 8 && fixed === 7 ? {} : { flags: [fixed!, rainbow!] as [number, number] }),
    ...(!light || light.speedMax === 4 ? {} : { speedMax: light.speedMax }),
    ...(magnetic && own
      ? has(TRAVEL_CODE)
        ? { travelCode: true } // the class rescales the values by a radio-chip version
        : { travel: travelOf(travel, gen2) }
      : {}),
    ...(sleep ? { sleep: [num(sleep.min_deep) ?? 1, never ? 1 : 0] as [number, 0 | 1] } : {}),
    // Where the app lets the time go down to 0 it writes one less than it shows: left alone.
    ...(num(settings.deBounce) && settings.deBounceMin === undefined
      ? { debounce: num(settings.deBounce)! }
      : {}),
    ...(num(e.layer) ? { profiles: num(e.layer)! } : {}),
    usb: [num(e.vid)!, num(e.pid)!],
  });
}
boards.sort((a, b) => a.id - b.id);

const out: RoyuanBoardFile = {
  keys: drawings.map((d) => JSON.parse(d)),
  fn: fnTables.map((d) => JSON.parse(d)),
  effects: effectSets.map((d) => JSON.parse(d)),
  boards: boards.map(({ usb: _, ...b }) => b),
};
writeFileSync('packages/protocols/src/families/royuan/boards.json', JSON.stringify(out) + '\n');

// ── Catalogue ───────────────────────────────────────────────────────────────────────────────────

const models = new Map<string, RoyuanAppRow>();
/** Entries of the app that are no product. */
const NO_PRODUCT = /\btest\b|\bcommon\b|^YC\d{4}|^Gaming Keyboard$|^configurador/i;
for (const b of boards) {
  if (NO_PRODUCT.test(b.name)) continue;
  // "AK680 MAX" and "AK680MAX" are one model.
  const key = `${b.brand ?? ''}|${b.name}`.toLowerCase().replace(/[^\p{L}\p{N}|]/gu, '');
  const row = models.get(key) ?? { brand: b.brand ?? '', model: b.name, ids: [], usb: [] };
  row.ids.push(b.id);
  const usb = b.usb.map((v) => v.toString(16).toUpperCase().padStart(4, '0')).join(':');
  if (!row.usb.includes(usb)) row.usb.push(usb);
  if (b.travel || b.travelCode) row.magnetic = true;
  if (b.travel) row.travel = true;
  if (b.effects !== undefined) row.light = true;
  if (!b.ownKeys) row.edit = true;
  if (!b.ownKeys && out.effects[b.effects ?? -1]?.some(([mode]) => mode === 13)) row.perKey = true;
  models.set(key, row);
}
const rows = [...models.values()].sort(
  (a, b) =>
    Number(!a.brand) - Number(!b.brand) ||
    a.brand.localeCompare(b.brand, 'en', { sensitivity: 'base' }) ||
    a.model.localeCompare(b.model, 'en', { numeric: true }),
);
for (const r of rows) r.usb.sort();
writeFileSync(
  'packages/devices/src/royuan-app.json',
  `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`,
);
const count = (yes: (b: RoyuanBoard) => unknown) => boards.filter(yes).length;
console.log(
  `${boards.length} boards (${count((b) => b.gen2)} gen2, ${count((b) => b.travel)} magnetic, ${count((b) => b.ownKeys)} with their own key commands, ${count((b) => b.travelCode)} with their own travel commands), ${rows.length} models of ${new Set(rows.map((r) => r.brand)).size} brands, ${drawings.length} drawings, ${fnTables.length} Fn tables, ${effectSets.length} effect lists. Left out: ${[...skipped].map(([w, n]) => `${w} ${n}`).join(', ') || 'none'}`,
);
