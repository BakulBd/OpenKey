/**
 * Fills the "is my keyboard supported?" part of README.md from the device catalogue and the adapter
 * registry, so its numbers never drift from the app. tests/platform/docs.test.ts checks both.
 */
import { CATALOG, OTHER_MAKERS, VIA_PROFILES } from '@openkey/devices/catalog';
import type { CatalogEntry } from '@openkey/devices/catalog';
import { ROYUAN_APP } from '@openkey/devices';
import { VIA_BOARDS } from '@openkey/devices/via-index';
import { SERIAL_PROTOCOLS, createDefaultRegistry, rkClassic } from '@openkey/protocols';
import { DEMO_KINDS } from '../../../apps/web/src/state/demo-kinds.js';

const FEATURES = [
  'Key map',
  'Lighting',
  'Per-key colour',
  'Macros',
  'Hall effect',
  'Screen',
] as const;

interface Group {
  keyboards: string;
  /** Which catalogue entries the row counts; a text when the catalogue does not list the boards. */
  count: ((e: CatalogEntry) => boolean) | string;
  /** One mark per feature: `●` yes, `◐` on some models, `·` no; written as ✓, some and nothing. */
  marks: string;
}

const brand =
  (...names: string[]) =>
  (e: CatalogEntry) =>
    names.includes(e.brand);
const mouse = (e: CatalogEntry) => e.family.includes('mouse');

/** Makers of boards with Sonix's Windows-driver or web-driver firmware that have no row of their own. */
const sonixMaker = (e: CatalogEntry) =>
  /^sonix-(aa55|feature)$/.test(e.family) &&
  !brand(
    'AJAZZ',
    'AULA',
    'RK',
    'Royal Kludge',
    'ENDORFY',
    'EVision (Redragon, Glorious, AJAZZ …)',
  )(e);
const SONIX_MAKERS = new Set(
  CATALOG.filter((e) => sonixMaker(e) && e.brand !== OTHER_MAKERS).map((e) => e.brand),
).size;

/** Makers in ROYUAN's app; a few hundred of its models are listed without one. */
const ROYUAN_MAKERS = new Set(ROYUAN_APP.flatMap((r) => r.brand || [])).size;

const thousands = (n: number) => n.toLocaleString('en-US');

const MARK: Record<string, string> = { '●': '✓', '◐': 'some', '·': '' };

const EDITORS: readonly Group[] = [
  { keyboards: '**Any QMK, VIA or Vial keyboard**', count: 'VIA', marks: '●◐·◐··' },
  { keyboards: '**Keychron, Lemokey**', count: brand('Keychron', 'Lemokey'), marks: '●●·●◐·' },
  {
    keyboards: '**AJAZZ** AK820, AK680, AK980, AK35i, ALUX …',
    count: (e) => e.brand === 'AJAZZ' && !mouse(e),
    marks: '◐●◐◐◐◐',
  },
  {
    keyboards: '**Royal Kludge** RK61 … RK104, R75, M87, C87 HE …',
    count: brand('RK', 'Royal Kludge'),
    marks: '◐●◐◐◐·',
  },
  {
    keyboards: '**Dareu** COOL 68, COOL 60, EK and CK series',
    count: brand('Dareu'),
    marks: '◐●◐◐◐·',
  },
  {
    keyboards: `**Akko, MonsGeek, Epomaker, Attack Shark, YUNZII, KiiBOOM, Gamakay, Keydous** and ${ROYUAN_MAKERS - 8} other makers: ${ROYUAN_APP.length} models on ROYUAN boards`,
    count: (e) => brand('Attack Shark')(e) || (e.family === 'royuan' && !brand('AJAZZ')(e)),
    marks: '●●●●◐·',
  },
  {
    keyboards: '**DrunkDeer** A75, A75 Pro, X60, G60, G65, G75',
    count: brand('DrunkDeer'),
    marks: '●●●◐●·',
  },
  {
    keyboards: '**MADLIONS** MAD60, MAD68, FIRE68, Z60 …',
    count: brand('MADLIONS'),
    marks: '●●●·●·',
  },
  {
    keyboards: '**NuPhy** Air, Halo, Field, Kick75 and Node: HE, web-app and VIA models',
    count: brand('NuPhy'),
    marks: '●●◐●◐·',
  },
  {
    keyboards: '**AULA** F75, F87, F99, F108, WIN60 HE, WIN 60 SE …',
    count: brand('AULA'),
    marks: '◐●◐◐◐◐',
  },
  {
    keyboards: '**MCHOSE** Ace 60, Ace 68, Ace 75, Jet 75, Mix 87, G75 V2, K99 V3 and more',
    count: brand('MCHOSE'),
    marks: '●●●●●·',
  },
  {
    keyboards: '**Redragon K721WRB**, Wraith W75',
    count: (e) => e.family === 'm484',
    marks: '●●·●●·',
  },
  {
    keyboards: '**HHKB** Studio, Professional Hybrid; Realforce RC1',
    count: brand('HHKB', 'Realforce'),
    marks: '●·····',
  },
  {
    keyboards:
      '**Redragon K617**, K614, K618, K530 Pro, K633, K641, K652 Pro, KS82-B; Machenike K500',
    count: '1',
    marks: '·●●···',
  },
  {
    keyboards: '**Skyloong** GK61, GK64, GK68, GK84, GK87, SK61 and all GK6X models',
    count: (e) => e.family === 'gk6x',
    marks: '●·●●··',
  },
  {
    keyboards: '**G-COME** Raven68 HE, Raven61 HE, ABT68; **Zuoya** and Epomaker HE30',
    count: (e) => e.family === 'raven68',
    marks: '●●●●●·',
  },
  {
    keyboards:
      '**Everglide** AE64 Max, AE64 Pro; **Wuque Studio** BABAO60 HE, BABAO80 HE, ZOOM TIGA HE',
    count: (e) => e.family === 'wuque',
    marks: '●●··●·',
  },
  {
    keyboards: '**Chilkey** Slice75 HE',
    count: (e) => e.brand === 'Chilkey' && e.family === 'sparklink',
    marks: '●●●·●·',
  },
  {
    keyboards: '**Razer Huntsman V3 Pro**, Pro TKL, Pro Mini, 8KHz',
    count: (e) => e.brand === 'Razer' && /^Huntsman V3 Pro/.test(e.model),
    marks: '·●●·●·',
  },
  {
    keyboards: '**AJAZZ AK680 V3** and other hub.xsyd.top keyboards',
    count: (e) => e.family === 'xsyd',
    marks: '●●●●●·',
  },
  {
    keyboards: '**NiZ** Atom66, Atom68, Micro82, Micro84',
    count: (e) => e.family === 'niz',
    marks: '●·●●··',
  },
  {
    keyboards: '**Redragon** K550, K552, K556, K582, K587, K589, Tecware Phantom, Glorious GMMK',
    count: (e) =>
      e.family === 'evision' &&
      /^0c45:(5004|5104|5204|652f)$/i.test(
        `${e.vendorId.toString(16).padStart(4, '0')}:${e.productId.toString(16)}`,
      ),
    marks: '●●●···',
  },
  {
    keyboards: '**Arbiter Studio** Polar 65, 65+, 65 PRO, 75 PRO, Nimbus 65',
    count: (e) => e.family === 'arbiter',
    marks: '●●··●·',
  },
  {
    keyboards: '**Lofree** Flow Lite 84',
    count: (e) => e.family === 'lofree-flow-lite',
    marks: '●●·●··',
  },
  {
    keyboards: '**be quiet!** Light Mount',
    count: (e) => e.family === 'bequiet',
    marks: '·●●···',
  },
  {
    keyboards: '**SDINNOVATION / G-LRA** macro pads: HCY-K006, K009, SD014-K007, SD-K4, k6_n1',
    count: (e) => e.family === 'sdcx-keypad',
    marks: '●●●●··',
  },
  {
    keyboards: '**Glorious** GMMK Pro, GMMK 2, GMMK 3, 3 Pro, GMBK 75%, Eternal 96%',
    count: (e) => e.family === 'glorious',
    marks: '●··●··',
  },
  {
    keyboards: '**ENDORFY** Thock, Thock Wireless, Thock V2, Omnis, Celeris; SPC Gear GK630K',
    count: brand('ENDORFY', 'SPC Gear'),
    marks: '●●●●··',
  },
  {
    keyboards: `**Epomaker, LEOBOG, Womier, Feker, Mechlands, GANSS, VTER, LANGTU, LATENPOW** and ${SONIX_MAKERS - 9} other makers`,
    count: sonixMaker,
    marks: '●●●●◐◐',
  },
  {
    keyboards: '**Keyboardio, Dygma** (Kaleidoscope)',
    count: brand('Keyboardio', 'Dygma'),
    marks: '●·····',
  },
  {
    keyboards: '**FL Esports MK870**, Pulsar PCMK',
    count: brand('FL Esports', 'Pulsar'),
    marks: '●●●●··',
  },
  { keyboards: '**Zuoya GMK87**', count: brand('Zuoya'), marks: '·●···●' },
  { keyboards: '**ZMK** keyboards with ZMK Studio', count: 'any', marks: '●·····' },
  { keyboards: '**libhmk** Hall-effect boards', count: 'any', marks: '●···●·' },
  { keyboards: '**AJAZZ mice** AJ139, AJ179', count: mouse, marks: '◐◐·◐··' },
];

/** Brands whose adapters set the lighting and paint keys; their other settings stay with the vendor. */
const LIGHTING: readonly [string, ...string[]][] = [
  ['Razer'],
  ['Corsair'],
  ['ASUS ROG and TUF', 'ASUS'],
  ['Cherry'],
  ['Logitech G', 'Logitech'],
  ['Cooler Master'],
  ['SteelSeries'],
  ['Roccat and Turtle Beach Vulcan', 'Roccat', 'Turtle Beach'],
  ['Wooting'],
  [
    'Redragon, Glorious and other EVision boards',
    'EVision (Redragon, Glorious, AJAZZ …)',
    'KeebMonkey',
    'BYGG',
  ],
  ['HyperX'],
  ['Kreo'],
  ['Fnatic'],
  ['Mountain'],
  ['Ducky'],
  ['NZXT'],
  ['Obinslab Anne Pro 2', 'Obinslab'],
  ['Alienware'],
  ['XPG'],
  ['HYTE'],
  ['MSI'],
  ['AOC'],
  ['Cougar'],
  ['EVGA'],
  ['Das Keyboard'],
  ['GaiZhongGai'],
  ['Lenovo Legion', 'Lenovo'],
  ['Red Square'],
  ['Skyloong'],
  ['A4Tech Bloody', 'A4Tech'],
];

const configurable = CATALOG.filter((e) => e.status !== 'research' && e.status !== 'unsupported');
const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');
const id = (e: { vendorId: number; productId: number }) => `${hex(e.vendorId)}:${hex(e.productId)}`;

/** Adapters in the registry plus the serial protocols (ZMK Studio, Kaleidoscope). */
export const PROTOCOL_FAMILIES = createDefaultRegistry().list().length + SERIAL_PROTOCOLS.length;
export const DEMOS = DEMO_KINDS.length + VIA_PROFILES.length;
const CLASSIC_IDS = rkClassic.RK_CLASSIC_MODELS.map(([productId]) =>
  id({ vendorId: 0x258a, productId }),
);
/** Every USB identity OpenKey knows how to configure, counted once. */
export const KNOWN_IDS = new Set([
  ...configurable.map(id),
  ...CLASSIC_IDS,
  ...VIA_BOARDS.map((b) => b.id),
]).size;

function rowCount(g: Group): string {
  if (g.count === 'VIA') return thousands(VIA_BOARDS.length);
  if (typeof g.count === 'string') return g.count;
  return String(
    new Set([
      ...configurable.filter(g.count).map(id),
      ...(g.keyboards.includes('Royal Kludge') ? CLASSIC_IDS : []),
    ]).size,
  );
}

/** Configurable catalogue entries that no row of the README mentions. */
export function missingFromReadme(): string[] {
  const lit = new Set(LIGHTING.flatMap(([name, ...brands]) => (brands.length ? brands : [name])));
  return configurable
    .filter(
      (e) => !lit.has(e.brand) && !EDITORS.some((g) => typeof g.count !== 'string' && g.count(e)),
    )
    .map((e) => `${e.brand} ${e.model}`);
}

const BLOCK = /(<!-- support:start[^>]*-->\n)[\s\S]*(<!-- support:end -->)/;

export function readmeMarkdown(current: string): string {
  const lighting = LIGHTING.map(([name, ...brands]) => ({
    name,
    n: new Set(
      configurable
        .filter((e) => (brands.length ? brands : [name]).includes(e.brand) && e.family !== 'royuan')
        .map(id),
    ).size,
  })).sort((a, b) => b.n - a.n);
  const text = [
    `OpenKey speaks **${PROTOCOL_FAMILIES} protocol families** and knows **${thousands(KNOWN_IDS)} USB IDs**.`,
    '',
    `| Keyboards | USB IDs | ${FEATURES.join(' | ')} |`,
    `| --- | ---: | ${FEATURES.map(() => ':---:').join(' | ')} |`,
    ...EDITORS.map(
      (g) =>
        `| ${g.keyboards} | ${rowCount(g)} | ${[...g.marks].map((m) => MARK[m]).join(' | ')} |`,
    ),
    '',
    '“some” means some of the models in that row. One model often has several USB IDs.',
    '',
    `**Lighting and per-key colours:** ${lighting.map((l) => `${l.name} (${l.n})`).join(' · ')} · any keyboard with Windows Dynamic Lighting.`,
  ].join('\n');
  if (!BLOCK.test(current)) throw new Error('README.md has no generated support block.');
  return current.replace(BLOCK, (_, start: string, end: string) => `${start}\n${text}\n\n${end}`);
}
