/**
 * Builds packages/protocols/src/families/sonix-aa55/web-boards.json and web-index.json, and the
 * catalogue's packages/devices/src/ajazz-web.json, from AJAZZ's own web driver bundle
 * (ajazz.driveall.cn, `assets/layout-classic-*.js`): every keyboard it can set up, over the cable
 * and through its 2.4 GHz receivers.
 *
 *   pnpm ajazz-web <path to the downloaded layout-classic-*.js>
 *
 * Facts only: USB identity and product name (the web driver's own key), the pages it offers, ranges,
 * lighting effects, screen size, settings, and the key rows (key number, HID usage, name, layout
 * class). The bundle is read as text; nothing in it is executed. Boards AJAZZ has since taken out of
 * its web driver are kept from the last run, marked `dropped`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { AjazzWebRow } from '../../../packages/devices/src/catalog.js';
import { PER_KEY_EFFECT } from '../../../packages/protocols/src/families/sonix-aa55/effects.js';
import { boardName } from '../../../packages/protocols/src/families/sonix-aa55/webboards.js';
import type {
  RawWebBoard,
  WebBoardFile,
  WebIndexRow,
} from '../../../packages/protocols/src/families/sonix-aa55/webboards.js';
import { readLiteral } from './literal.js';
import type { Literal } from './literal.js';

const DIR = 'packages/protocols/src/families/sonix-aa55';
const file = process.argv[2];
if (!file) {
  console.error('usage: pnpm ajazz-web <path to layout-classic-*.js>');
  process.exit(2);
}
const s = readFileSync(file, 'utf8');

type Obj = { [key: string]: Literal };
const obj = (v: Literal): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v: Literal): Literal[] => (Array.isArray(v) ? v : []);
const text = (v: Literal) => (typeof v === 'string' ? v : '');
const nums = (v: Literal) => list(v).filter((x): x is number => typeof x === 'number');
const texts = (v: Literal) => list(v).filter((x): x is string => typeof x === 'string');
const range = (o: Obj, name: string): [number, number] | undefined =>
  typeof o[`max${name}`] === 'number'
    ? [
        typeof o[`min${name}`] === 'number' ? (o[`min${name}`] as number) : 0,
        o[`max${name}`] as number,
      ]
    : undefined;

// The module table: "/src/config/keyboards/ajazz/<vid>-<pid>-<product name>[-<maker>-<product>].ts": variable
const at = s.indexOf('Object.assign({"/src/config/keyboards/');
if (at < 0) throw new Error('module table not found: the web driver bundle has changed');
const table = s.slice(at, s.indexOf('})', at));

const rowSets: string[] = [];
const boards: RawWebBoard[] = [];
for (const [, path, variable] of table.matchAll(
  /"\/src\/config\/keyboards\/[^/"]+\/([^"]+)\.ts":([\w$]+)/g,
)) {
  const v = variable!.replace(/\$/g, '\\$');
  const holder = new RegExp(`[,; ]${v}=[\\w$]+\\(\\{keyboardConfig:\\(\\)=>([\\w$]+)\\}\\)`).exec(
    s,
  );
  if (!holder) throw new Error(`${path}: module not found`);
  const start = s.indexOf(`${holder[1]}={vendorId:`, holder.index);
  if (start < 0) throw new Error(`${path}: configuration not found`);
  const b = obj(readLiteral(s, start + holder[1]!.length + 1).value);
  const [vendorId, productId] = [b.vendorId, b.productId] as number[];
  if (!vendorId || !productId) continue; // template entries

  const rows = list(b.keyList).map((row) =>
    list(row).map((k): [number, number, string, string] => {
      const o = obj(k);
      return [o.value as number, o.keyCode as number, text(o.name), text(o.className).trim()];
    }),
  );
  const packed = JSON.stringify(rows.filter((r) => r.length));
  if (packed === '[]') continue;
  if (!rowSets.includes(packed)) rowSets.push(packed);

  const light = obj(b.lightingConfig);
  const fn = obj(b.customKeysConfig);
  const settings = obj(b.settingsConfig);
  const trip = obj(b.performanceConfig);
  const tft = obj(b.tftConfig);
  const name = text(b.name);
  const wireless = b.connectType === '2.4G';
  // A receiver with a general name is told apart by the maker and product numbers it reports.
  const relayed = wireless
    ? /-(\d+)-(\d+)$/.exec(path!.slice(`${vendorId}-${productId}-${name}`.length))
    : null;
  const wheel = list(b.wheelKeys).map((k) => [text(obj(k).action), obj(k).value] as const);
  const brightness = range(light, 'Brightness');
  const speed = range(light, 'Speed');
  boards.push({
    vendorId,
    productId,
    name,
    ...(wireless ? { wireless: true } : {}),
    ...(relayed ? { relays: [Number(relayed[1]), Number(relayed[2])] as [number, number] } : {}),
    picture: text(b.keyboardImg).replace(/\.\w+$/, ''),
    ...(text(b.keyboardLang) ? { language: text(b.keyboardLang).slice(0, 2) } : {}),
    routes: texts(b.routesName),
    fn: fn.isShowFn === true,
    fnDisabled: nums(fn.fnDisabledKeyIds),
    ...(nums(fn.fnFuncIds).length ? { functions: [...new Set(nums(fn.fnFuncIds))] } : {}),
    ...(fn.isShowNormalFuncKeys === true ? { baseFunctions: true } : {}),
    ...(brightness ? { brightness } : {}),
    ...(speed ? { speed } : {}),
    ...(nums(light.customEffect).length ? { extraEffects: nums(light.customEffect) } : {}),
    ...(nums(light.hiddenDefaultEffect).length
      ? { hiddenEffects: nums(light.hiddenDefaultEffect) }
      : {}),
    ...(light.isShowLightBox === true ? { lightBox: nums(light.lightBoxList) } : {}),
    ...(texts(obj(b.advancedKeysConfig).advancedKeysList).length
      ? { advanced: texts(obj(b.advancedKeysConfig).advancedKeysList) }
      : {}),
    ...(settings.isShowReportRate === true ? { rates: nums(settings.reportRateList) } : {}),
    ...(settings.isShowKeyDelay === true ? { keyDelay: true } : {}),
    ...(typeof trip.maxTriggerTrip === 'number'
      ? {
          travel: [(trip.minTriggerTrip as number) ?? 0.1, trip.maxTriggerTrip] as [number, number],
        }
      : {}),
    ...(trip.isShowDeadZone === true ? { deadZone: true } : {}),
    ...(typeof tft.width === 'number'
      ? { screen: [tft.width, tft.height as number] as [number, number] }
      : {}),
    ...(wheel.length === 3
      ? { wheel: Object.fromEntries(wheel) as { left: number; right: number; center: number } }
      : {}),
    macroSpace: obj(b.macroConfig).isGetMaxMacroSpaceSize === true,
    rows: rowSets.indexOf(packed),
  });
}

const idOf = (b: RawWebBoard) => [b.vendorId, b.productId, b.name, ...(b.relays ?? [])].join(':');
const found = new Set(boards.map(idOf));
const target = `${DIR}/web-boards.json`;
let kept = 0;
if (existsSync(target)) {
  const old = JSON.parse(readFileSync(target, 'utf8')) as WebBoardFile;
  for (const b of old.boards ?? [])
    if (!found.has(idOf(b))) {
      const packed = JSON.stringify(old.rows[b.rows]);
      if (!rowSets.includes(packed)) rowSets.push(packed);
      boards.push({ ...b, rows: rowSets.indexOf(packed), dropped: true });
      kept++;
    }
}
boards.sort(
  (a, b) =>
    a.vendorId - b.vendorId ||
    a.productId - b.productId ||
    (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
    (a.relays?.[1] ?? 0) - (b.relays?.[1] ?? 0),
);

const out: WebBoardFile = { rows: rowSets.map((r) => JSON.parse(r)), boards };
writeFileSync(target, JSON.stringify(out) + '\n');
// The identities alone, small enough to load with the adapter (detection is synchronous).
const seen = new Set<string>();
const index: WebIndexRow[] = [];
for (const b of boards) {
  const key = `${b.vendorId}:${b.productId}:${b.name}`;
  if (seen.has(key)) continue;
  seen.add(key);
  index.push([b.vendorId, b.productId, b.name, b.wireless ? 1 : 0]);
}
writeFileSync(`${DIR}/web-index.json`, JSON.stringify(index) + '\n');

// The catalogue: one row for each USB identity and product name, with the models it can be.
const catalogue = index.map(([vendorId, productId, name, radio]): AjazzWebRow => {
  const all = boards.filter(
    (b) => b.vendorId === vendorId && b.productId === productId && b.name === name,
  );
  const has = (yes: (b: RawWebBoard) => boolean) => all.every(yes);
  const lights = (b: RawWebBoard) => b.routes.includes('lighting');
  return {
    vendorId,
    productId,
    productName: name,
    models: [...new Set(all.map((b) => boardName({ ...b, rows: out.rows[b.rows]! })))],
    ...(radio ? { receiver: true } : {}),
    hardware: {
      rgb: has(lights),
      ...(has((b) => lights(b) && !b.hiddenEffects?.includes(PER_KEY_EFFECT))
        ? { perKeyRgb: true }
        : {}),
      ...(has((b) => !!b.travel) ? { hallEffect: true } : {}),
      ...(has((b) => !!b.screen) ? { tft: true } : {}),
      ...(has((b) => !!b.wheel) ? { encoder: true } : {}),
    },
  };
});
writeFileSync('packages/devices/src/ajazz-web.json', JSON.stringify(catalogue, null, 2) + '\n');
console.log(
  `${boards.filter((b) => !b.wireless).length} boards on the cable, ${boards.filter((b) => b.wireless).length} receiver entries, ${rowSets.length} key arrangements (${kept} kept from the last run) → ${target}`,
);
