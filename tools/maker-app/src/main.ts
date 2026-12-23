/**
 * Builds packages/protocols/src/families/sonix-aa55/maker-boards.json and maker-index.json, and the
 * catalogue's packages/devices/src/maker-app.json, from the app that many keyboard makers ship under
 * their own name (here AULA's "F99 MAX" driver, an Electron package): every keyboard it can set up.
 *
 *   pnpm maker-app <path to the unpacked app's dist/static folder>
 *
 * It speaks the same protocol as AJAZZ's web driver, so its boards become boards of `sonix-aa55`.
 * Facts only: USB identity and product name, the pages it offers, ranges, effects, screen size and
 * the keys (number, HID usage, name, place). The scripts are read as text and never run. The keys'
 * places come from the style sheet (geometry.ts). Boards AJAZZ's web driver also lists are left out.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { MakerAppRow } from '../../../packages/devices/src/catalog.js';
import { PER_KEY_EFFECT } from '../../../packages/protocols/src/families/sonix-aa55/effects.js';
import type {
  MakerBoardFile,
  MakerKey,
  RawMakerBoard,
  WebBoardFile,
  WebIndexRow,
} from '../../../packages/protocols/src/families/sonix-aa55/webboards.js';
import { readLiteral } from '../../ajazz-web/src/literal.js';
import type { Literal } from '../../ajazz-web/src/literal.js';
import { measure } from './geometry.js';
import type { AppKey, Boxes } from './geometry.js';
import { brandOf, titleOf } from './names.js';

const DIR = 'packages/protocols/src/families/sonix-aa55';
const root = process.argv[2];
if (!root) {
  console.error('usage: pnpm maker-app <path to dist/static>');
  process.exit(2);
}
const read = (dir: string, name: RegExp) => {
  const file = readdirSync(path.join(root, dir)).find((f) => name.test(f));
  if (!file) throw new Error(`${dir}/${name} not found: the app has changed`);
  return readFileSync(path.join(root, dir, file), 'utf8');
};
const app = read('js', /^app\..*\.js$/);
const tables = read('js', /^chunk-keyboard\..*\.js$/);
const css = read('css', /^app\..*\.css$/);

type Obj = { [key: string]: Literal };
const obj = (v: Literal): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v: Literal): Literal[] => (Array.isArray(v) ? v : []);
const text = (v: Literal) => (typeof v === 'string' ? v : '');
const nums = (v: Literal) => list(v).filter((x): x is number => typeof x === 'number');
const num = (v: Literal) => (typeof v === 'number' ? v : undefined);
/** The table a field points to: `list: s.A.getAK820()` → `getAK820`. */
const ref = (v: Literal) => text(obj(v).$call).split('.').pop()!;

/** Every `{key:"name",value:function(){var e=<literal>;return e}}` of a class of tables. */
function methods(source: string): Record<string, Literal> {
  const out: Record<string, Literal> = {};
  for (const m of source.matchAll(/\{key:"(\w+)",value:function\(\)\{var (\w+)=(?=\[)/g)) {
    const { value, end } = readLiteral(source, m.index + m[0].length);
    if (source.startsWith(`;return ${m[2]}}`, end)) out[m[1]!] = value;
  }
  return out;
}

// ── Models ──────────────────────────────────────────────────────────────────────────────────────

const at = app.indexOf('[{name:"",isListen');
if (at < 0) throw new Error('model list not found: the app has changed');
const groups = list(readLiteral(app, at, { calls: true }).value).map(obj);
/** Another protocol, and one more page for keyboards the general list already has. */
const OTHER_PROTOCOL = 'gattmooProtocol';
const skip = new Set<string>();
const makers = new Map<string, Set<string>>();
for (const g of groups)
  for (const b of list(g.list).map(obj)) {
    const id = `${num(b.productId)}:${text(b.name)}`;
    if (g.name === OTHER_PROTOCOL) skip.add(id);
    else if (g.name) makers.set(id, (makers.get(id) ?? new Set()).add(text(g.name)));
  }

// USB vendors: the app lists the product IDs of each, and tells models apart by product ID and name.
const vendors = new Map<number, Set<number>>();
for (const [, v, p] of app.matchAll(/vendorId:(\d+),productId:([\de]+)/g))
  vendors.set(Number(p), (vendors.get(Number(p)) ?? new Set()).add(Number(v)));
const SONIX = 0x0c45;

// ── Keys ────────────────────────────────────────────────────────────────────────────────────────

const layouts: Record<string, AppKey[][]> = {};
for (const [name, value] of Object.entries(methods(tables)))
  if (Array.isArray(list(value)[0])) layouts[name] = value as unknown as AppKey[][];
const fnTables = methods(app);
const boxes = await measure(css, 'data-v-a5a5c930', layouts);

const FN = 0xaf;
/** Keys that are not on the keyboard page of the HID table, by the app's name for them. */
const MEDIA: Record<string, string> = {
  medium_text2: 'Calc',
  medium_text5: 'Play',
  medium_text6: 'Stop',
  medium_text7: 'Prev',
  medium_text8: 'Next',
  medium_text9: 'Vol +',
  medium_text10: 'Vol −',
  medium_text11: 'Mute',
  fun_text14: 'Lights',
  fun_text15: 'Win lock',
  keyboard_text1: 'Lock',
};
/** Usages the app gets wrong: the key's name tells what it is. */
const BY_NAME: Record<string, number> = {
  '\' "': 0x34,
  Ä: 0x34,
  'け:*': 0x34,
  PgUp: 0x4b,
  PgDn: 0x4e,
  Delete: 0x4c,
  Ende: 0x4d,
};
/** Names a key cap of the US layout has, by usage: only other names are stored. */
const usual = new Map<number, Map<string, number>>();
const nameOf = (k: AppKey) => (k.name ?? '').replace(/^ˉ /, '').trim();
const usageOf = (k: AppKey) =>
  k.name === 'Fn' ? FN : (BY_NAME[nameOf(k)] ?? (typeof k.key === 'number' ? k.key : -1));
for (const k of Object.values(layouts).flat(2)) {
  const names = usual.get(usageOf(k)) ?? new Map<string, number>();
  names.set(nameOf(k), (names.get(nameOf(k)) ?? 0) + 1);
  usual.set(usageOf(k), names);
}
/** Names that differ from the usual one without saying anything else. */
const SAME =
  /^(del|insert|print|prtsc|back|←|menu|app|super|shift|ctrl|alt|win|num enter|\\ ?\|?)$/i;
const isUsual = (k: AppKey) => {
  const names = usual.get(usageOf(k))!;
  const n = names.get(nameOf(k))!;
  return n >= 5 || n === Math.max(...names.values()) || SAME.test(nameOf(k));
};

const corrected = new Set<string>();
function keysOf(name: string): MakerKey[][] {
  const taken = new Set<number>();
  return layouts[name]!.map((row, y) =>
    row.flatMap((k, i): MakerKey[] => {
      const [x, w, h] = (boxes[name] as Boxes)[y]![i]!;
      if (k.value === undefined) return []; // the picture of a knob
      let usage = usageOf(k);
      if (typeof k.key === 'number' && k.key !== 0 && usage !== k.key)
        corrected.add(`${nameOf(k)} was ${k.key}`);
      // A key without a number in the key table is drawn, but not written.
      const value = k.disabled || k.value > 127 || taken.has(k.value) ? -1 : k.value;
      if (value >= 0) taken.add(value);
      const media = MEDIA[nameOf(k)];
      const other = usage < 4 || (usage > 0x86 && usage < 0xe0 && usage !== FN) || usage > 0xe7;
      if (media || (other && !(usage >= 0x87 && usage <= 0x8b))) usage = -1;
      const label = media ?? (usage >= 0 && isUsual(k) ? '' : nameOf(k));
      return [
        h > 1
          ? [value, usage, x, w, label, h]
          : label
            ? [value, usage, x, w, label]
            : [value, usage, x, w],
      ];
    }),
  ).filter((row) => row.length);
}

// ── Boards ──────────────────────────────────────────────────────────────────────────────────────

const ajazz = JSON.parse(readFileSync(`${DIR}/web-boards.json`, 'utf8')) as WebBoardFile;
const idOf = (b: { productId: number; name: string; relays?: [number, number] }) =>
  [b.productId, b.name, ...(b.relays ?? [])].join(':');
const listed = new Set(ajazz.boards.map(idOf));

const PAGES = ['customKeys', 'lighting', 'macro', 'performance', 'advancedKeys'];
const ADVANCED = ['', 'RS', 'SOCD', 'DKS', 'MT', 'TGL', 'CB'];
const RECEIVER = /dongle|2\.4g|receiver|wireless device/i;
const RECEIVER_IDS = new Set([0xfefc, 0xfefd, 0xfefe]);
const GENERAL =
  /^(2\.4g|hs usb) |^((8k|ajazz|gaming|mechanical|switch|usb|wired) ?)*(keyboard|device|driver)$|^ajazz$/i;
/** Entries the app's developers left in for themselves. */
const STUBS = new Set(['hfd', 'HFD Drive']);

interface Entry {
  board: Omit<RawMakerBoard, 'vendorId' | 'title' | 'rows'>;
  layout: string;
  /** The tables the entry points to: a keyboard and its receiver share them. */
  tables: string;
}
const entries: Entry[] = [];
const seen = new Set<string>();
let left = 0;
for (const b of groups.flatMap((g) => list(g.list).map(obj))) {
  const productId = num(b.productId)!;
  const name = text(b.name).trim();
  const layout = ref(b.list);
  if (!layouts[layout] || b.mouse || STUBS.has(name) || skip.has(`${productId}:${text(b.name)}`))
    continue;
  const info = obj(b.productInfo);
  const relays =
    typeof info.vendorNo === 'number'
      ? ([info.vendorNo, info.productNo] as [number, number])
      : undefined;
  const wireless = !!relays || RECEIVER.test(name) || RECEIVER_IDS.has(productId);
  // A receiver that says only "2.4G Dongle" could stand for any keyboard.
  if (wireless && !relays && GENERAL.test(name)) continue;
  const id = idOf({ productId, name, ...(relays ? { relays } : {}) });
  if (seen.has(id)) continue;
  seen.add(id);
  if (listed.has(id)) {
    left++;
    continue;
  }
  const hidden = nums(b.listBtnHideIds);
  const light = obj(b.effectConfig);
  const settings = obj(b.settings);
  const screen = obj(b.screenConfig);
  const knob = list(b.wheelKey).map((k) => num(obj(k).value));
  const advanced = list(b.advancedKeyList)
    .map((a) => ADVANCED[num(obj(a).id) ?? 0])
    .filter((a): a is string => !!a);
  // One board counts travel in half steps, which nothing in the protocol tells apart.
  const magnetic = !hidden.includes(3) && typeof b.trip === 'number' && !b.isRtType;
  const routes = PAGES.filter((_, i) => !hidden.includes(i)).filter(
    (p) =>
      (p !== 'performance' || magnetic) &&
      (p !== 'advancedKeys' || (advanced.length > 0 && !b.isRtType)),
  );
  const screened =
    !hidden.includes(8) && typeof screen.width === 'number' && b.isShowScreen === true;
  if (screened) routes.push('tft');
  routes.push('settings');
  const fnTable = ref(b.fn);
  const range = (low: string, high: string): [number, number] | undefined =>
    typeof light[high] === 'number'
      ? [(light[low] as number) || 1, light[high] as number]
      : undefined;
  const brightness = range('minLighting', 'maxLighting');
  const speed = range('minSpeed', 'maxSpeed');
  const effects = (v: Literal) =>
    list(v)
      .map(Number)
      .filter((n) => n > 0 && n < 256);
  const brand = brandOf(name, makers.get(`${productId}:${text(b.name)}`) ?? new Set(), relays);
  entries.push({
    layout,
    tables: [layout, fnTable].join('+'),
    board: {
      productId,
      name,
      ...(brand ? { brand } : {}),
      ...(wireless ? { wireless: true } : {}),
      ...(relays ? { relays } : {}),
      routes,
      fn: !!fnTable,
      fnDisabled: list(fnTables[fnTable] ?? [])
        .map(obj)
        .filter((k) => k.fnDisabled === true)
        .map((k) => k.value as number),
      ...(nums(b.fnChar).length ? { functions: [...new Set(nums(b.fnChar))] } : {}),
      ...(brightness ? { brightness } : {}),
      ...(speed ? { speed } : {}),
      ...(effects(light.customEffect).length ? { extraEffects: effects(light.customEffect) } : {}),
      ...(effects(light.hideEffect).length ? { hiddenEffects: effects(light.hideEffect) } : {}),
      ...(nums(light.lightBoxList).length ? { lightBox: nums(light.lightBoxList) } : {}),
      ...(routes.includes('advancedKeys') ? { advanced } : {}),
      ...(settings.isShowRate === true
        ? { rates: b.is2KRate === true ? [1000, 2000, 4000, 8000] : [1000, 4000, 8000] }
        : {}),
      ...(settings.isShowResponse === true ? { keyDelay: true } : {}),
      ...(magnetic ? { travel: [0.1, (b.trip as number) / 10] as [number, number] } : {}),
      ...(b.isZone === true && magnetic ? { deadZone: true } : {}),
      ...(screened
        ? { screen: [screen.width as number, screen.height as number] as [number, number] }
        : {}),
      ...(knob.length
        ? { wheel: { left: 14, right: 13, ...(knob.includes(15) ? { center: 15 } : {}) } }
        : {}),
      macroSpace: false,
    },
  });
}

// A receiver with a general name is the receiver of the one keyboard that uses the same tables.
const wired = new Map<string, Map<string, string | undefined>>();
for (const e of entries)
  if (!e.board.wireless && !GENERAL.test(e.board.name)) {
    const titles = wired.get(e.tables) ?? new Map<string, string | undefined>();
    wired.set(e.tables, titles.set(titleOf(e.board.name, e.board.brand), e.board.brand));
  }
const rowSets: string[] = [];
const boards: RawMakerBoard[] = [];
for (const { board, layout, tables: used } of entries) {
  const packed = JSON.stringify(keysOf(layout));
  if (!rowSets.includes(packed)) rowSets.push(packed);
  const general = GENERAL.test(board.name);
  const twins = [...(wired.get(used) ?? [])].filter(
    ([, brand]) => !board.brand || brand === board.brand,
  );
  const twin = general && board.wireless && twins.length === 1 ? twins[0]! : undefined;
  const title = twin ? twin[0] : general ? '' : titleOf(board.name, board.brand);
  const brand = twin?.[1] ?? board.brand;
  const ids = [...(vendors.get(board.productId) ?? [])].sort(
    (a, b) => Number(a === SONIX) - Number(b === SONIX),
  );
  // The app accepts the product ID from any of these vendors; the maker's own comes first.
  for (const vendorId of ids)
    boards.push({
      vendorId,
      ...board,
      ...(brand ? { brand } : {}),
      title,
      rows: rowSets.indexOf(packed),
    });
}
boards.sort(
  (a, b) =>
    a.vendorId - b.vendorId ||
    a.productId - b.productId ||
    (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
    (a.relays?.[0] ?? 0) - (b.relays?.[0] ?? 0) ||
    (a.relays?.[1] ?? 0) - (b.relays?.[1] ?? 0),
);

const out: MakerBoardFile = { rows: rowSets.map((r) => JSON.parse(r)), boards };
writeFileSync(`${DIR}/maker-boards.json`, JSON.stringify(out) + '\n');
const index = [
  ...new Set(
    boards.map((b): string =>
      JSON.stringify([b.vendorId, b.productId, b.name, b.wireless ? 1 : 0] satisfies WebIndexRow),
    ),
  ),
].map((r) => JSON.parse(r) as WebIndexRow);
writeFileSync(`${DIR}/maker-index.json`, JSON.stringify(index) + '\n');

// ── Catalogue ───────────────────────────────────────────────────────────────────────────────────

const rows: MakerAppRow[] = [];
for (const [vendorId, productId, name, radio] of index) {
  if (vendorId === SONIX && (vendors.get(productId)?.size ?? 0) > 1) continue; // listed once
  const all = boards.filter(
    (b) => b.vendorId === vendorId && b.productId === productId && b.name === name,
  );
  const has = (yes: (b: RawMakerBoard) => boolean) => all.every(yes);
  const lights = (b: RawMakerBoard) => b.routes.includes('lighting');
  const brands = [...new Set(all.map((b) => b.brand ?? ''))];
  rows.push({
    vendorId,
    productId,
    productName: name,
    brand: brands.length === 1 ? brands[0]! : '',
    models: [...new Set(all.map((b) => b.title).filter(Boolean))],
    ...(radio ? { receiver: true } : {}),
    keys: Math.max(...all.map((b) => out.rows[b.rows]!.flat().length)),
    hardware: {
      rgb: has(lights),
      ...(has((b) => lights(b) && !b.hiddenEffects?.includes(PER_KEY_EFFECT))
        ? { perKeyRgb: true }
        : {}),
      ...(has((b) => !!b.travel) ? { hallEffect: true } : {}),
      ...(has((b) => !!b.screen) ? { tft: true } : {}),
      ...(has((b) => !!b.wheel) ? { encoder: true } : {}),
    },
  });
}
writeFileSync('packages/devices/src/maker-app.json', JSON.stringify(rows, null, 2) + '\n');
console.log(
  `${boards.filter((b) => !b.wireless).length} boards on the cable, ${boards.filter((b) => b.wireless).length} receiver entries, ${rowSets.length} key arrangements; ${left} left to AJAZZ's own web driver. Usages corrected: ${[...corrected].join(', ')}`,
);
