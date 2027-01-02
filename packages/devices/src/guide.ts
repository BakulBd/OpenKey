import { AJAZZ_WEB, MAKER_APP, OTHER_MAKERS } from './catalog.js';
import { ENDORFY_BOARDS } from './endorfy-boards.js';
import { ROYUAN_APP } from './royuan-app.js';
import type { RoyuanAppRow } from './royuan-app.js';
import { SONIX_BOARDS } from './sonix-boards.js';

/**
 * "Is my keyboard supported?" — popular models by name, with how OpenKey handles each. Unlike the
 * catalogue (exact USB identities with evidence), a model name often covers several hardware
 * revisions, so every entry says which revision works and why. Support is always decided by the
 * keyboard OpenKey detects, never by this list.
 *
 * Levels:
 * - verified: configuration verified on hardware.
 * - adapter: an OpenKey adapter configures it (experimental or community; see the adapter).
 * - via: works through the VIA adapter when the keyboard runs QMK/VIA or Vial firmware.
 * - depends: some revisions use a supported protocol, others do not.
 * - vendor-only: closed, model-specific protocol with no public documentation; OpenKey does not guess.
 * - nothing-to-configure: the keyboard has no configuration interface (settings are on the board).
 *
 * Every keyboard, supported or not, works in the Keyboard tester and Latency lab, and can be
 * inspected read-only and reported from the Device Lab.
 */
export type GuideLevel =
  'verified' | 'adapter' | 'via' | 'depends' | 'vendor-only' | 'nothing-to-configure';

/**
 * One hardware revision of a model. Vendors ship one model name on several controllers (the AK820
 * exists on Sonix, YiChip, SinoWealth and CRS chips), so support is stated per revision, and the
 * keyboard's own answers decide which one is connected.
 * - verified: OpenKey owner-tested on this revision.
 * - community: an adapter built from public sources configures it; not tested by OpenKey.
 * - read-only: OpenKey identifies it and reads settings; writes are not safe to send yet.
 * - research: the identity is known, the configuration protocol is not.
 * - none: nothing to configure on this revision or link.
 */
export type RevisionStatus = 'verified' | 'community' | 'read-only' | 'research' | 'none';

export interface ModelRevision {
  /** How the revision is called: "wired, screen", "magnetic (HE)", "BY edition". */
  name: string;
  /** Controller maker as public evidence shows it (Sonix, YiChip, SinoWealth, CRS, QMK firmware…). */
  chip: string;
  /** OpenKey adapter id, or null when none applies. */
  adapter: string | null;
  /** USB identities as VVVV:PPPP, when known. */
  ids: string[];
  status: RevisionStatus;
  /** How to tell this revision apart without tools (box, vendor app, product string). */
  tell?: string;
}

/** An open-source project about the model; used for facts only, never copied. */
export interface GuideSource {
  /** GitHub owner/name. */
  repo: string;
  /** SPDX licence as GitHub reports it; null when the repository declares none. */
  license: string | null;
  /** What it documents or does, in a few words. */
  covers: string;
}

export interface GuideEntry {
  brand: string;
  model: string;
  group: 'bangladesh' | 'asia' | 'via' | 'gaming' | 'enthusiast';
  level: GuideLevel;
  /** OpenKey adapters that can take it, by id. */
  adapters: string[];
  /** What works, or what to do instead. One or two sentences. */
  note: string;
  /** Known hardware revisions, when the model ships on more than one controller or link. */
  revisions?: ModelRevision[];
  /** Community projects found for the model (research inventory). */
  sources?: GuideSource[];
}

const VIA_NOTE =
  'QMK/VIA firmware supports keymaps, macros and lighting. If the layout does not load automatically, import the matching VIA definition.';
const VENDOR = (sw: string) =>
  `Closed, model-specific protocol (${sw}) with no public documentation; OpenKey does not send guessed commands. Typing works everywhere; use the tester, or inspect and report it.`;

/** USB IDs of the boards AJAZZ's web driver opens on the cable, by model name. */
const webIds = (model: RegExp): string[] => [
  ...new Set(
    AJAZZ_WEB.filter((r) => !r.receiver && r.models.some((m) => model.test(m))).map(
      (r) => `0C45:${r.productId.toString(16).toUpperCase().padStart(4, '0')}`,
    ),
  ),
];
const WEB_CHIP = 'Sonix web-driver firmware';
const WEB_FEATURES =
  'lighting, per-key colours, key maps on both layers, macros, keys with a tap and a hold action, and the settings its web driver shows for it';
const WEB_MAGNETIC =
  'switch point (0.1 mm upwards), Rapid Trigger, dead zones, opposing key pairs (SOCD) and 1000, 4000 or 8000 Hz polling';

const MAKER_TESTED =
  'Read from the maker’s own app and tested against a simulator, not yet on the keyboard by OpenKey, so changes ask for experimental writes.';

/** Colour and country versions of one model share its entry. */
const VERSION = /\s+(BL|WH|ICE|KR|JP|JIS|ISO|U)$/;
const plainName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

const CODE_ONLY = 'Keyboards sold under a model code only';

/** Adds a revision to the entry the model already has, or makes one for it. */
function addRevision(
  out: GuideEntry[],
  [brand, model]: readonly [brand: string, model: string],
  revision: ModelRevision & { adapter: string },
  note: string,
): void {
  const entry = out.find(
    (e) =>
      e.brand.toLowerCase() === brand.toLowerCase() &&
      e.model.split(' / ').some((m) => plainName(m) === plainName(model)),
  );
  if (!entry) {
    // Makers write their own names in several ways; the first spelling stays.
    const known = out.find((e) => e.brand.toLowerCase() === brand.toLowerCase());
    out.push({
      brand: known?.brand ?? brand,
      model,
      group: known?.group ?? 'enthusiast',
      level: 'adapter',
      adapters: [revision.adapter],
      note,
      revisions: [revision],
    });
    return;
  }
  entry.revisions = [...(entry.revisions ?? []), revision];
  if (!entry.adapters.includes(revision.adapter))
    entry.adapters = [...entry.adapters, revision.adapter];
}

/** What OpenKey changes on a board of ROYUAN's app. */
function royuanNote(r: RoyuanAppRow): string {
  const parts = [
    ...(r.light ? ['lighting effects'] : []),
    ...(r.perKey ? ['per-key colours'] : []),
    ...(r.edit ? ['key maps with the Fn layers', 'macros'] : []),
  ];
  const last = parts.pop() ?? 'its settings';
  const what = r.travel
    ? `${[...parts, last].join(', ')}, and the switch point and Rapid Trigger of its magnetic switches`
    : parts.length
      ? `${parts.join(', ')} and ${last}`
      : last;
  return `${what[0]!.toUpperCase()}${what.slice(1)}, with the keyboard’s own key drawing and the settings its maker’s app has for it.${r.edit ? '' : ' Its keys use other commands, which OpenKey does not know yet.'} ${MAKER_TESTED}`;
}

/**
 * Adds the boards of ROYUAN's app, which Akko, MonsGeek, Epomaker, Attack Shark and about 95 other
 * makers ship.
 */
function withRoyuanApp(entries: readonly GuideEntry[]): GuideEntry[] {
  const out = entries.map((e) => ({ ...e }));
  for (const r of ROYUAN_APP) {
    const revision = {
      name: `${r.model}, cable`,
      chip: `ROYUAN firmware${r.magnetic ? ' (magnetic)' : ''}`,
      adapter: 'royuan',
      ids: r.usb,
      status: 'community',
    } as const;
    addRevision(
      out,
      r.brand ? [r.brand, r.model] : [OTHER_MAKERS, CODE_ONLY],
      { ...revision, ids: [...revision.ids] },
      royuanNote(r),
    );
  }
  return out;
}

/**
 * Adds the boards of the app AULA, Epomaker, LEOBOG and about 40 other makers ship: to the entry the
 * model already has, or as an entry of its own. Boards without a known maker share the last one.
 */
function withMakerApp(entries: readonly GuideEntry[]): GuideEntry[] {
  const out = entries.map((e) => ({ ...e }));
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');
  const boards = new Map<
    string,
    { brand: string; name: string; rows: (typeof MAKER_APP)[number][] }
  >();
  for (const row of MAKER_APP)
    for (const model of row.models) {
      const name = row.brand ? model.replace(`${row.brand} `, '') : model;
      const key = `${row.brand}|${name}`;
      const board = boards.get(key) ?? { brand: row.brand, name, rows: [] };
      board.rows.push(row);
      boards.set(key, board);
    }
  const sorted = [...boards.values()].sort(
    (a, b) =>
      Number(!a.brand) - Number(!b.brand) ||
      a.brand.localeCompare(b.brand, 'en', { sensitivity: 'base' }) ||
      a.name.localeCompare(b.name, 'en', { numeric: true }),
  );
  for (const { brand, name, rows } of sorted) {
    const usb = [...new Set(rows.filter((r) => !r.receiver).map((r) => `“${r.productName}”`))];
    const radio = rows.some((r) => r.receiver);
    const link = usb.length ? (radio ? 'cable and 2.4 GHz' : 'cable') : '2.4 GHz receiver';
    const revision: ModelRevision & { adapter: string } = {
      name: `${name === brand ? '' : `${name}, `}${link}`,
      chip: WEB_CHIP,
      adapter: 'sonix-aa55',
      ids: [...new Set(rows.map((r) => `${hex(r.vendorId)}:${hex(r.productId)}`))].sort(),
      status: 'community',
      ...(usb.length ? { tell: `USB name ${usb.sort().join(' or ')}` } : {}),
    };
    const model = !brand
      ? CODE_ONLY
      : name === brand
        ? 'Wireless keyboards'
        : name.replace(VERSION, '');
    const magnetic = rows.some((r) => r.hardware.hallEffect);
    const screen = rows.some((r) => r.hardware.tft);
    addRevision(
      out,
      [brand || OTHER_MAKERS, model],
      revision,
      `Lighting, per-key colours, key maps on both layers${screen ? ', macros and the screen' : ' and macros'}, plus the settings the maker’s app shows for the board.${magnetic ? ' Magnetic switches: switch point, Rapid Trigger, opposing key pairs (SOCD) and, where the board has them, dynamic keystrokes.' : ''} ${MAKER_TESTED}`,
    );
  }
  return out;
}

/** The boards of the AJAZZ Windows-driver family with these ids, as guide revisions. */
const sonixRevisions = (...ids: string[]): ModelRevision[] =>
  ids.map((id) => {
    const b = SONIX_BOARDS.find((board) => board.id === id)!;
    const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');
    const names = b.names.map((n) => `“${n}”`).join(' or ');
    return {
      name: `${b.model}, USB cable`,
      chip: 'Sonix',
      adapter: 'sonix-feature',
      ids: [`${hex(b.vendorId)}:${hex(b.productId)}`],
      status: 'community',
      tell: b.ask
        ? `USB name ${names}, which other keyboards share: pick the model on the device page`
        : `USB name ${names}`,
    };
  });

/**
 * ENDORFY sells each shape in several languages and keycaps, each with its own USB ID; the guide
 * names the shape and lists the IDs.
 */
const endorfyRevision = (
  name: string,
  tell: string,
  {
    boards,
    ...how
  }: Pick<ModelRevision, 'chip'> & {
    adapter: string;
    boards: readonly { vendorId: number; productId: number; receiverId?: number }[];
  },
): ModelRevision => ({
  name,
  ...how,
  ids: boards
    .flatMap((b) =>
      [b.productId, ...(b.receiverId ? [b.receiverId] : [])].map((p) => [b.vendorId, p]),
    )
    .map((id) => id.map((n) => n!.toString(16).toUpperCase().padStart(4, '0')).join(':')),
  status: 'community',
  tell,
});
const THOCK_SHAPES = [
  ['full', 'full-size'],
  ['tkl', 'TKL'],
  ['75', '75%'],
  ['compact', 'Compact (65%)'],
] as const;
/** `model`: “Thock V2 TKL Wireless” … before the language. */
const evisionEndorfy = (name: string, model: RegExp, tell: string): ModelRevision =>
  endorfyRevision(name, tell, {
    chip: 'EVision, second generation',
    adapter: 'evision-v2',
    boards: ENDORFY_BOARDS.filter((b) => model.test(b.model)),
  });
const thockWireless = (shape: string, name: string): ModelRevision =>
  endorfyRevision(
    `${name}, USB cable`,
    `USB name “Thock${{ '75': ' 75% Wireless', tkl: ' TKL Wireless', compact: ' Compact', full: ' Wireless' }[shape]!} Keyboard”`,
    {
      chip: 'Sonix',
      adapter: 'sonix-feature',
      boards: SONIX_BOARDS.filter((b) => b.id.startsWith(`endorfy-thock-${shape}-`)),
    },
  );
const ENDORFY_TESTED =
  'Built from ENDORFY’s own programs and not yet tried on the keyboard by OpenKey, so changes ask for experimental writes.';

const SONIX_FEATURES =
  'lighting, per-key colours, key maps on both layers, macros, sleep time and key locks';
const SONIX_START = SONIX_FEATURES.replace('l', 'L');
const SONIX_CABLE =
  'Works over the cable; built from the maker’s own driver and not yet tried on the keyboard by OpenKey, so changes ask for experimental writes.';

const SRC_AKS068: GuideSource[] = [
  {
    repo: 'xero/aks068-via',
    license: 'CC0-1.0',
    covers: 'VIA definitions, wired and tri-mode/Pro',
  },
  {
    repo: 'artsyfriedchicken/aks068-pro-config',
    license: 'GPL-3.0',
    covers: 'AKS068 Pro configuration',
  },
];
const SRC_AK680: GuideSource[] = [
  {
    repo: 'somenever/not-ajazz-ak680-max-webhid',
    license: 'GPL-3.0',
    covers: 'AK680 MAX WebHID utility',
  },
  { repo: '10ishk/ak680-studio', license: 'Apache-2.0', covers: 'AK680 V2 profile inspector' },
  { repo: 'shorekeeper/ajazzdesktopify', license: null, covers: 'AK680 MAX magnetic, Windows' },
];
const SRC_AK992: GuideSource[] = [
  { repo: 'J0hnBloodborne/rea-jazz', license: 'MIT', covers: 'AK992 lighting and visualiser' },
];
const SRC_AK870: GuideSource[] = [
  { repo: 'dedikisme/node-ajazz-ak870max', license: null, covers: 'AK870 MAX Node tool' },
];
const SRC_AK35: GuideSource[] = [
  {
    repo: 'dantje/ajazz-ak35i-v3-max',
    license: 'MIT',
    covers: 'AK35i V3 MAX protocol reference and command line',
  },
  { repo: 'Ike-li/ak35i-v3-max-macos-control-center', license: 'MIT', covers: 'clock sync' },
  { repo: 'KyleBoyer/TFTTimeSync-node', license: null, covers: 'screen clock sync' },
];
const SRC_AK35_V4: GuideSource[] = [
  {
    repo: 'Delcado19/OpenKey',
    license: 'MIT',
    covers: 'AK35i V4 lighting captures and LED map (fork of OpenKey)',
  },
];
const SRC_KALEIDOSCOPE: GuideSource[] = [
  { repo: 'keyboardio/Kaleidoscope', license: 'GPL-3.0', covers: 'Focus commands and key codes' },
  { repo: 'Dygmalab/Bazecor', license: 'GPL-3.0', covers: 'Dygma boards and layouts' },
  { repo: 'keyboardio/Chrysalis', license: 'GPL-3.0', covers: 'Keyboardio boards and layouts' },
];
const SRC_AK33: GuideSource[] = [
  {
    repo: 'thanks4opensource/NotLinuxAjazzAK33RGB',
    license: 'GPL-3.0',
    covers: 'AK33 RGB utility',
  },
];
const SRC_F87: GuideSource[] = [
  { repo: 'marcoslor/Aula-F87-Controller', license: null, covers: 'F87 CLI and web app' },
  { repo: 'vndarkblue/aula-keybind', license: 'MIT', covers: 'Fn-layer remap' },
  { repo: 'Dylan-1107/aula-f87s-hid', license: 'MIT', covers: 'F87S 8K lighting, wired and 2.4G' },
];
const SRC_F108: GuideSource[] = [
  { repo: 'parsiya/f108-pro', license: 'MIT', covers: 'F108 Pro Go utility' },
  {
    repo: 'AuRoN89/AULA-F108-PRO-Reverse-Engineering',
    license: 'CC-BY-4.0',
    covers: 'F108 Pro protocol',
  },
  { repo: 'kidush/omarchy-aula-f108pro', license: 'MIT', covers: 'F108 Pro over 2.4 GHz' },
  { repo: 'Punkster81/AULA-F108-Driver', license: 'MIT', covers: 'F108 driver' },
];
const SRC_F65: GuideSource[] = [
  {
    repo: 'goyamamoto/F65-CustomFirmware',
    license: 'GPL-2.0',
    covers: 'F65 V1 open firmware (SH68F90)',
  },
  { repo: 'miracle1301/aula-f65', license: null, covers: 'F65 tool' },
];
const SRC_L99: GuideSource[] = [
  { repo: 'Salamor/aula-l99-open-widgets', license: null, covers: 'L99 touchscreen protocol' },
];
const SRC_R65: GuideSource[] = [
  { repo: 'iamdanielv/kb_rk_r65', license: 'GPL-3.0', covers: 'QMK firmware' },
  { repo: 'irfanjmdn/r65', license: null, covers: 'R65 wired files' },
  { repo: 'jmkl/rk65', license: null, covers: 'R65 wired VIA firmware' },
];
const SRC_M87: GuideSource[] = [
  { repo: 'ElXreno/rk-m87-sync', license: 'MIT', covers: 'M87 screen clock and volume sync' },
];

export const MODEL_GUIDE: readonly GuideEntry[] = withRoyuanApp(
  withMakerApp([
    // Bangladesh market
    {
      brand: 'Redragon',
      model: 'K552 Kumara',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['evision', 'royuan'],
      note: 'Most Redragon RGB boards (K552, K556, K530 …) run EVision firmware on a Sonix chip: if the USB ID is one of the EVision IDs, OpenKey sets their effects and per-key colours (from OpenRGB’s facts, experimental). On ANSI boards with 0C45:5004, 5104, 5204 or 652F you can also change the keys of the three profiles (a single key or a media key each) and the polling rate. The keyboard cannot report its key map, so the first change replaces what Redragon’s program stored; OpenKey asks you to confirm the ANSI layout first. Newer tri-mode boards (K736 PRO) are ROYUAN. Single-colour K552 boards have nothing to configure.',
      revisions: [
        {
          name: 'RGB (EVision firmware)',
          chip: 'Sonix (EVision)',
          adapter: 'evision',
          ids: ['0C45:5004', '0C45:5104', '0C45:5204'],
          status: 'community',
          tell: 'The Connection doctor shows one of these USB IDs',
        },
      ],
    },
    {
      brand: 'Redragon',
      model: 'K530 Draconic / K630 / K556 / K582',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['evision', 'royuan'],
      note: 'Budget best-selling Redragon RGB keyboards (K530 Draconic, K630 Dragonborn, K556 Devarajas, K582 Surara): wired RGB revisions with EVision USB IDs support 18 built-in effects, brightness, speed, direction and per-key RGB. On ANSI boards with 0C45:5004, 5104, 5204 or 652F you can also change the keys of the three profiles (a single key or a media key each) and the polling rate. The keyboard cannot report its key map, so the first change replaces what Redragon’s program stored; OpenKey asks you to confirm the ANSI layout first. Newer magnetic / tri-mode Redragon boards using ROYUAN are detected automatically.',
      revisions: [
        {
          name: 'RGB wired (EVision firmware)',
          chip: 'Sonix (EVision)',
          adapter: 'evision',
          ids: [
            '0C45:5004',
            '0C45:5104',
            '0C45:5204',
            '0C45:652F',
            '0C45:7672',
            '0C45:7698',
            '0C45:8520',
            '320F:5000',
            '320F:502A',
            '320F:5064',
            '320F:5078',
            '320F:5084',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Fantech',
      model: 'MAXFIT87',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['royuan'],
      note: 'Fantech’s MAXFIT 61, 67 and 81 are ROYUAN boards and are configured. The MAXFIT87 is not in ROYUAN’s app: if OpenKey identifies ROYUAN, lighting and the key map work. Otherwise inspection only.',
    },
    {
      brand: 'Fantech',
      model: 'ATOM MK874',
      group: 'bangladesh',
      level: 'vendor-only',
      adapters: [],
      note: VENDOR('Fantech software'),
    },
    {
      brand: 'A4Tech',
      model: 'Bloody B820R',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['bloody-b820r'],
      note: 'Solid and per-key colours in direct mode (09DA:FA10), from OpenRGB’s facts; the keyboard shows its own effects again when OpenKey gives the lighting back. Its stored effects stay in the Bloody software.',
      revisions: [
        {
          name: 'wired',
          chip: 'A4Tech',
          adapter: 'bloody-b820r',
          ids: ['09DA:FA10'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK820',
      group: 'bangladesh',
      level: 'adapter',
      adapters: [
        'sonix-feature',
        'sonix-aa55',
        'winbond-lighting',
        'crs-aa55cc33',
        'evision',
        'semico-lighting',
      ],
      note: `One name on many keyboards; OpenKey reads the USB ID to tell them apart. Pro with a screen: key map, lighting, macros, screen and settings. Boards AJAZZ’s web driver opens: ${WEB_FEATURES}; the magnetic MAX also ${WEB_MAGNETIC}. AJAZZ × NACODEX MAX: 21 effects, switch points, Rapid Trigger and key locks. Wired RGB with Moon switches: 18 effects and per-key colours. Wired with one backlight colour: 19 effects, brightness and speed.`,
      revisions: [
        {
          name: 'Pro (screen), wired',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['0C45:8009', '0C45:800A'],
          status: 'community',
          tell: 'USB product string "AK820"; AJAZZ driver with the TFT page',
        },
        {
          name: 'AK820 / Pro, web-driver firmware',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ AK820(?! MAX)/),
          status: 'community',
          tell: 'Opens in AJAZZ’s web driver (ajazz.driveall.cn)',
        },
        {
          name: 'MAX (magnetic), web-driver firmware',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ AK820 MAX/),
          status: 'community',
          tell: 'USB product string “AK820MAX”',
        },
        {
          name: 'MAX, AJAZZ × NACODEX (magnetic)',
          chip: 'Nuvoton M484',
          adapter: 'winbond-lighting',
          ids: ['0416:7372'],
          status: 'community',
        },
        {
          name: 'Max Plus (CRS)',
          chip: 'CRS',
          adapter: 'crs-aa55cc33',
          ids: ['1A2C:8FFF', '1A2C:A036'],
          tell: '8FFF is the shared 2.4 GHz receiver. A036 is wired USB.',
          status: 'community',
        },
        {
          name: 'wired RGB (Moon switches)',
          chip: 'Sonix (EVision firmware)',
          adapter: 'evision',
          ids: ['320F:505B'],
          status: 'community',
          tell: 'Wired only, RGB, volume knob; AJAZZ driver “AK820 有线RGB” (wired RGB)',
        },
        {
          name: 'wired, one backlight colour',
          chip: 'SEMICO',
          adapter: 'semico-lighting',
          ids: ['1A2C:9605'],
          status: 'community',
          tell: 'White or blue light only',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'Sonix',
          adapter: 'sonix-dongle',
          ids: ['0C45:FDFD', '05AC:024F'],
          status: 'research',
          tell: 'Use the USB cable for configuration',
        },
        {
          name: '2.4 GHz receiver of the web-driver boards',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: ['0C45:FEFA', '0C45:FEFC', '0C45:FEFD', '0C45:FEFE'],
          status: 'community',
          tell: 'Product string “2.4G Dongle”, “HS USB Dongle” or “AJAZZ AK820MAX”',
        },
        { name: 'Bluetooth', chip: 'Sonix', adapter: null, ids: ['0C45:FEFE'], status: 'none' },
      ],
      sources: [
        { repo: 'fpb/ajazz-ak820-pro', license: 'GPL-2.0', covers: 'QMK port for the Pro' },
        {
          repo: 'TaxMachine/ajazz-keyboard-software-linux',
          license: null,
          covers: 'Pro: lighting, screen',
        },
        {
          repo: 'gohv/EPOMAKER-Ajazz-AK820-Pro',
          license: null,
          covers: 'Pro: lighting, sleep, clock',
        },
        {
          repo: 'Beattrey/ajazz-ak820-config',
          license: 'MIT',
          covers: 'Pro: clock and screen upload (WebHID)',
        },
        { repo: 'wsclx/ak820pro-modder', license: 'MIT', covers: 'Pro: macOS control' },
        {
          repo: 'MemerGamer/AjazzAk820ProUnofficialWebdriver',
          license: 'MIT',
          covers: 'Pro: web driver',
        },
        { repo: 'kabelklaus/ajazz-ak820-pro', license: 'MIT', covers: 'Pro: screen framing' },
        { repo: 'gusleig/ajazz-ak820-pro-mac', license: 'MIT', covers: 'Pro: clock, RGB, sleep' },
        {
          repo: 'afonsusousa/mrworldwide-rs',
          license: null,
          covers: 'Pro: Linux tool, receiver FF60',
        },
        {
          repo: 'lawnninja/ajazz820ctl',
          license: 'MIT',
          covers: 'NACODEX MAX: lighting, switch points, Rapid Trigger',
        },
        { repo: 'garrythedude/AK820', license: 'MIT', covers: 'one-colour AK820: lighting' },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK820 MAX Plus',
      group: 'bangladesh',
      level: 'verified',
      adapters: ['sonix-feature', 'royuan', 'crs-aa55cc33', 'by-tech'],
      note: 'Sonix revision (0C45:8009): everything verified on hardware over USB. Magnetic YiChip revision (ROYUAN): lighting, per-key colours, key maps, macros, switch point and Rapid Trigger. CRS has a battery check, 19 experimental effects and live per-key colours. Confirm the paired model on the shared receiver. The "BY edition" has a community adapter.',
      revisions: [
        {
          name: 'Sonix, wired (screen)',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['0C45:8009'],
          status: 'verified',
          tell: 'USB product string "AK820 MAX"',
        },
        {
          name: 'Sonix, other PID',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['0C45:800A'],
          status: 'community',
        },
        {
          name: 'magnetic tri-mode screen',
          chip: 'YiChip',
          adapter: 'royuan',
          ids: ['3151:4015'],
          status: 'community',
          tell: 'Driver "AK820 MAX magnetic screen"',
        },
        {
          name: 'magnetic, receiver',
          chip: 'YiChip',
          adapter: 'royuan',
          ids: ['3151:4011'],
          status: 'research',
        },
        {
          name: 'BY edition, wired',
          chip: 'SinoWealth',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
          tell: 'BY Tech driver',
        },
        {
          name: 'BY edition, receiver',
          chip: 'SinoWealth',
          adapter: 'aula-receiver',
          ids: ['3554:FA09'],
          status: 'read-only',
        },
        {
          name: 'CRS',
          chip: 'CRS',
          adapter: 'crs-aa55cc33',
          ids: ['1A2C:8FFF', '1A2C:A036'],
          tell: '8FFF is the shared 2.4 GHz receiver. A036 is wired USB.',
          status: 'community',
        },
      ],
      sources: [
        {
          repo: 'uzuw/ajazz-ak820-max-software-for-linux',
          license: 'MIT',
          covers: 'MAX: Linux configurator',
        },
        {
          repo: 'arafatamim/OpenRGBAK820Plugin',
          license: 'GPL-2.0',
          covers: 'MAX Plus: per-key RGB (OpenRGB)',
        },
        { repo: 'NotAProton/ak820-go-drivers', license: 'MIT', covers: 'MAX Plus: per-key RGB' },
        {
          repo: 'swoop0147/just-another-ajazz-jailbreak',
          license: 'Unlicense',
          covers: 'MAX firmware study',
        },
        { repo: 'armoredvortex/ajazz-ak820-max-plus', license: null, covers: 'MAX Plus tool' },
      ],
    },
    {
      brand: 'Royal Kludge',
      model: 'RK C87 HE / C61 / C68 / C84 / C96 / C98 / X87 / M75 HE',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['sparklink'],
      note: 'Royal Kludge SparkLink KB2 Hall-effect magnetic lineup (27 models across drive.rkgaming.com and drive2.rkgaming.com, including RK C87 HE at 1CA2:1607): per-key & global actuation (0.05–3.50 mm in exact microns, avoiding the 10× scaling bug in RK’s own web driver), Rapid Trigger, 21 RGB effects, Per-Key RGB Pattern Studio, Base + Fn keymaps, 125–8000 Hz polling rate and 4 profiles over USB WebHID (Linux/macOS/Windows).',
      revisions: [
        {
          name: 'RK C87 HE / X87 HE (TKL Hall Effect)',
          chip: 'SparkLink KB2',
          adapter: 'sparklink',
          ids: ['1CA2:1607', '1CA2:160B'],
          status: 'community',
          tell: 'USB wired (0xFFA0/0x0001); 8000 Hz Hall-effect TKL',
        },
        {
          name: 'RK C61 / C68 / C84 / M75 HE & drive2 HE lineup (60–75% Hall Effect)',
          chip: 'SparkLink KB2',
          adapter: 'sparklink',
          ids: [
            '1CA2:1601',
            '1CA2:1602',
            '1CA2:1603',
            '1CA2:1605',
            '1CA2:1606',
            '1CA2:1609',
            '1CA2:160A',
            '1CA2:160C',
            '1CA2:160D',
            '1CA2:1612',
            '1CA2:1613',
            '1CA2:1614',
            '1CA2:1615',
            '1CA2:1616',
            '1CA2:1617',
            '1CA2:1618',
            '1CA2:1619',
            '1CA2:161A',
            '1CA2:161B',
          ],
          status: 'community',
          tell: 'USB wired (0xFFA0/0x0001); 60%, 65% and 75% HE boards from drive.rkgaming.com & drive2.rkgaming.com',
        },
        {
          name: 'RK C96 / C98 HE (Full-size Hall Effect)',
          chip: 'SparkLink KB2',
          adapter: 'sparklink',
          ids: ['1CA2:1604', '1CA2:160E', '1CA2:160F', '1CA2:1610', '1CA2:1611', '1CA2:1608'],
          status: 'community',
          tell: 'USB wired (0xFFA0/0x0001); 96% and 98% HE boards',
        },
      ],
    },
    {
      brand: 'Royal Kludge',
      model: 'RK61',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['rk-classic'],
      note: 'RK61, RK61 RGB, RK61 Plus, ISO and Bluetooth dual-mode models: lighting effect, colour, brightness, speed and sleep over USB, plus key maps and per-key colours (RGB models) on each model’s own layout from RK’s key table (classic RK protocol).',
      sources: [
        { repo: 'oddlyspaced/rkcu', license: null, covers: 'RK61 USB configuration' },
        {
          repo: 'rnayabed/rangoli',
          license: 'GPL-3.0',
          covers: 'classic RK protocol and model list',
        },
      ],
    },
    {
      brand: 'Royal Kludge',
      model: 'RK84',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['rk-classic'],
      note: 'RK84 N, RK84 Pro N and RK84 ISO: lighting, sleep, key maps and per-key colours (classic RK protocol). The first RK84RGB (258A:0059) and the newest RK84 web-software models are not supported yet.',
    },
    {
      brand: 'Royal Kludge',
      model: 'RK87',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['rk-classic', 'qmk-via'],
      note: 'RK87, RK87 RGB, RK87T, RK87 (882) and the wired R87: lighting, sleep, key maps and per-key colours on RGB models (classic RK protocol). R87 Pro: sources disagree (VIA, or a SinoWealth protocol at 258A:019F); connect it and OpenKey tries VIA.',
      revisions: [
        {
          name: 'RK87, RGB, RK87T, 882',
          chip: 'Sonix',
          adapter: 'rk-classic',
          ids: [],
          status: 'community',
          tell: 'Classic RK software',
        },
        {
          name: 'R87 Pro',
          chip: 'QMK firmware',
          adapter: 'qmk-via',
          ids: [],
          status: 'community',
          tell: 'Works in usevia.app',
        },
      ],
      sources: [
        {
          repo: 'NoRaincheck/kludgeknight-RK87',
          license: 'GPL-3.0',
          covers: 'RK87 browser software',
        },
        {
          repo: 'myxk1792/openrgb-rk-r87pro',
          license: 'GPL-2.0',
          covers: 'R87 Pro per-key RGB (258A:019F)',
        },
      ],
    },
    {
      brand: 'Royal Kludge',
      model: 'R75',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['by-tech'],
      note: 'R75 RGB wired (258A:015E): BY Tech protocol with its own 80-key picture and knob, and the effect list and controls from RK’s configuration for it. Lighting (named effects, colour, brightness, speed), key maps on the normal, FN1 and FN2 layers with RK’s factory functions, and per-key colours, all read from the keyboard and read back after each write (layout from RK’s own web driver). Macros are not supported yet.',
      revisions: [
        {
          name: 'RGB wired',
          chip: 'SinoWealth',
          adapter: 'by-tech',
          ids: ['258A:015E'],
          status: 'community',
          tell: 'USB product string "BY Tech Gaming Keyboard" (WebHID: "Gaming Keyboard")',
        },
        {
          name: 'web-software revision',
          chip: 'unknown',
          adapter: null,
          ids: [],
          status: 'research',
          tell: 'Configured at RK’s web driver site',
        },
      ],
      sources: [
        {
          repo: 'snakkarike/Royal-Kludge-R75',
          license: 'GPL-3.0',
          covers: 'QMK firmware, wired ANSI',
        },
        { repo: 'iamdanielv/kb_rk_r75', license: 'GPL-3.0', covers: 'QMK firmware' },
        { repo: 'howozz/kblight', license: null, covers: 'R75 lighting (342D:E484)' },
        {
          repo: 'samuelcomeau6/signalrgb-rk-r75-pro-via',
          license: null,
          covers: 'R75 Pro VIA over 2.4 GHz',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'F75',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['by-tech', 'aula-receiver', 'sonix-feature', 'semico-lighting'],
      note: 'Wired F75 (258A:010C, BY Tech): key maps on the normal and Fn layers, macros, lighting with exact colours, per-key colours, sleep and Win lock. 2.4 GHz receiver (3554:FA09) and Bluetooth 5.0 / 3.0 (3554:FA07 / FA08): ACK-verified RGB lighting & custom 24-bit palettes, Per-Key RGB Pattern Studio, Win lock, sleep timer, battery, and Base/Fn keymap inspection. The F75 Max uses AJAZZ’s Sonix protocol.',
      revisions: [
        {
          name: 'wired',
          chip: 'SinoWealth',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
          tell: 'Model code …00 CD',
        },
        {
          name: 'wired, one backlight colour',
          chip: 'SEMICO',
          adapter: 'semico-lighting',
          ids: ['1A2C:9407'],
          status: 'community',
          tell: 'Effects, brightness and speed only',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'SinoWealth',
          adapter: 'aula-receiver',
          ids: ['3554:FA09'],
          status: 'community',
        },
        {
          name: 'Bluetooth 5.0 / 3.0',
          chip: 'SinoWealth',
          adapter: 'aula-receiver',
          ids: ['3554:FA07', '3554:FA08'],
          status: 'community',
          tell: 'Product string “AULA-F75 5.0”; uses phase-shifted retries & ACK-per-packet writes',
        },
        {
          name: 'F75 Max (its own entry)',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['0C45:800A', '0C45:80B1'],
          status: 'community',
          tell: 'USB name “AULA F75Max”; has a screen',
        },
      ],
      sources: [
        {
          repo: 'leisiji/AulaSofwareLinux',
          license: 'MIT',
          covers: 'BY Tech protocol and model codes',
        },
        {
          repo: 'bakiakyol/aula-f75-hub',
          license: 'MIT',
          covers: 'CDev3632 2.4 GHz / Bluetooth report 0x13 protocol and macOS BLE behaviour',
        },
        {
          repo: 'whiskey00/lumen75',
          license: 'MIT',
          covers: 'AULA F75 2.4 GHz / Bluetooth 3554:FA07 & FA08 support',
        },
        { repo: 'not-ayan/openaula', license: null, covers: 'F75 web app' },
        { repo: 'Le-Maxime/Aula-F75-Web-Driver', license: null, covers: 'F75 web driver' },
        { repo: 'cloudglides/aula-f75-linux-drivers', license: null, covers: 'F75 WebHID app' },
        { repo: 'RustamSheoran/aula-f75', license: null, covers: 'F75 RGB, remap, sleep' },
        { repo: 'cvsqwe/OpenAula', license: null, covers: 'F75 browser tool' },
        { repo: 'SibteProf/keylux', license: 'Apache-2.0', covers: 'F75 per-key RGB' },
        {
          repo: 'trenbolone1122/aula-f75-linux',
          license: null,
          covers: 'F75 per-key RGB, remap, macros',
        },
        { repo: 'VitalyArt/Aula-F75-Max-Driver', license: 'MIT', covers: 'F75 Max (Sonix)' },
      ],
    },
    {
      brand: 'AULA',
      model: 'F99',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['by-tech', 'aula-receiver'],
      note: 'Cable (258A:010C, model code …00 A4): key maps on the normal and Fn layers, macros, lighting with exact colours, per-key colours, sleep and Win lock. 2.4 GHz receiver (3554:FA09) and Bluetooth 5.0 / 3.0 (3554:FA07 / FA08, “AULA-F99 5.0”): full ACK-verified RGB lighting & custom 24-bit palettes, Per-Key RGB Pattern Studio (99-key layout), Win lock, sleep timer, battery, and Base/Fn keymap inspection (keymap writes stay safely on the USB cable).',
      revisions: [
        {
          name: 'wired',
          chip: 'SinoWealth',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
          tell: 'Model code …00 A4',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'SinoWealth',
          adapter: 'aula-receiver',
          ids: ['3554:FA09'],
          status: 'community',
        },
        {
          name: 'Bluetooth 5.0 / 3.0',
          chip: 'SinoWealth',
          adapter: 'aula-receiver',
          ids: ['3554:FA07', '3554:FA08'],
          status: 'community',
          tell: 'Product string “AULA-F99 5.0”; CDev3632 ACK-verified wireless lighting, per-key RGB, sleep & Win lock',
        },
      ],
      sources: [
        {
          repo: 'pradyumnac/aula-f99-controller',
          license: 'MIT',
          covers: 'F99 vendor HID protocol',
        },
        { repo: 'scottmudge/aula-f99-tool', license: 'MIT', covers: 'F99 configuration tool' },
        {
          repo: 'bakiakyol/aula-f75-hub',
          license: 'MIT',
          covers:
            'CDev3632 report 0x13 2.4 GHz / Bluetooth protocol (0x4A, 0x44, packet reassembly)',
        },
        {
          repo: 'whiskey00/lumen75',
          license: 'MIT',
          covers: 'Bluetooth 3554:FA07 / FA08 report 0x13 wireless handling',
        },
        {
          repo: 'dnviti/aula-x99-pro-driver-linux',
          license: null,
          covers: 'F99 Pro receiver reads',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'F99 Pro',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['by-tech', 'aula-receiver'],
      note: 'Cable (258A:010C, model code …01 58): key maps on the normal and Fn layers, macros, lighting with exact colours, per-key colours, sleep and Win lock. 2.4 GHz receiver (3554:FA09) and Bluetooth 5.0 (3554:FA07, “AULA-F99Pro 5.0”): read-only identification, battery, lighting and settings.',
      revisions: [
        {
          name: 'wired',
          chip: 'SinoWealth',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
          tell: 'Model code …01 58',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'SinoWealth',
          adapter: 'aula-receiver',
          ids: ['3554:FA09'],
          status: 'read-only',
        },
        {
          name: 'Bluetooth 5.0 / 3.0',
          chip: 'SinoWealth',
          adapter: 'aula-receiver',
          ids: ['3554:FA07', '3554:FA08'],
          status: 'read-only',
          tell: 'Product string “AULA-F99Pro 5.0”',
        },
      ],
      sources: [
        {
          repo: 'witchbladeq/AULA-F99-PRO-OpenRGB',
          license: 'MIT',
          covers: 'F99 Pro OpenRGB bridge',
        },
        {
          repo: 'bakiakyol/aula-f75-hub',
          license: 'MIT',
          covers: 'CDev3632 wireless report 0x13 protocol',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'F99 Max',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['sonix-aa55'],
      note: `Not a BY Tech board like the other F99 models: lighting, per-key colours, key maps on both layers, macros and the 240 × 135 screen, over the cable or the 2.4 GHz receiver. ${MAKER_TESTED}`,
    },
    {
      brand: 'AULA',
      model: 'F87 Pro',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['by-tech'],
      note: 'Identified by its model code (BY Tech): key maps on the normal and Fn layers, macros, lighting with exact colours, per-key colours, sleep and Win lock over the cable. The F87 Pro V2 is a different board and has its own entry.',
      sources: [
        { repo: 'Ahorts/aula-f87pro', license: 'MIT', covers: 'F87 Pro RGB commands' },
        {
          repo: 'meursault03/aula-f87pro-linux',
          license: 'MIT',
          covers: 'F87 Pro RGB, remap, profiles',
        },
        { repo: 'HowardJoness/aula-f87pro-rgb', license: 'MIT', covers: 'F87 Pro RGB protocol' },
        { repo: 'vndarkblue/aula-keybind', license: 'MIT', covers: 'F87/F75 Fn-layer remap' },
        { repo: 'kmohammedsu/F87-Studio-macOS', license: null, covers: 'F87 2.4 GHz RGB' },
      ],
    },

    // Asia / custom keyboard market
    {
      brand: 'Keychron',
      model: 'K2',
      group: 'asia',
      level: 'depends',
      adapters: ['qmk-via'],
      note: 'K2 Pro, K2 Max and K2 HE run QMK/VIA: fully configurable through VIA. The original K2 (V1–V3) firmware has no configuration interface at all.',
      revisions: [
        {
          name: 'K2 Pro / Max / HE',
          chip: 'QMK firmware',
          adapter: 'qmk-via',
          ids: [],
          status: 'community',
          tell: 'Works in usevia.app or Keychron Launcher',
        },
        {
          name: 'K2 V1–V3',
          chip: 'Sonix',
          adapter: null,
          ids: [],
          status: 'none',
          tell: 'No configuration software exists',
        },
      ],
    },
    {
      brand: 'Keychron',
      model: 'K8',
      group: 'asia',
      level: 'depends',
      adapters: ['qmk-via'],
      note: 'K8 Pro and K8 Max: QMK/VIA, fully configurable. The original K8 has no configuration interface.',
    },
    {
      brand: 'Keychron',
      model: 'Q1 (all versions)',
      group: 'asia',
      level: 'via',
      adapters: ['qmk-via'],
      note: VIA_NOTE,
    },
    {
      brand: 'Akko',
      model: '5075B Plus',
      group: 'asia',
      level: 'adapter',
      adapters: ['royuan'],
      note: `Lighting effects, per-key colours, key maps with the Fn layer, macros, sleep and debounce time over USB. ${MAKER_TESTED}`,
      sources: [
        { repo: 'vaisajuh/viactl', license: 'MIT', covers: '5075B Plus-S over VIA' },
        { repo: 'rijojohn85/qmk_akko_5075Plus', license: null, covers: 'QMK board definition' },
        { repo: 'alejandro0619/akkontroler', license: null, covers: '5075B Plus Air lighting' },
      ],
    },
    {
      brand: 'AULA',
      model: 'WIN60 HE / WIN68 HE',
      group: 'asia',
      level: 'adapter',
      adapters: ['winbond-lighting'],
      note: 'Best-selling budget Hall-effect 60%/65% boards (2E3C:C365, hed.aulacn.com): 16 hardware lighting effects (read and written via 0x07), per-key RGB with full read-back (0x09), and per-key switch points (0.10–2.55 mm in 0.01 mm steps) with Rapid Trigger (0x21). The key-map and macro commands of these boards are not public, so OpenKey does not offer them. Newer win.aulacn.com revisions on different VIDs use a separate protocol: inspect and report if yours has a different USB ID.',
      revisions: [
        {
          name: 'WIN60 HE / WIN68 HE / KP-TE153 (hed.aulacn.com)',
          chip: 'Winbond / Nuvoton HE',
          adapter: 'winbond-lighting',
          ids: ['2E3C:C365'],
          status: 'community',
          tell: 'FF1B:0091 report ID 1 (63 B), product code SI2825*/SI2828*',
        },
      ],
      sources: [
        {
          repo: 'sgtflixy/AulaControl',
          license: 'Apache-2.0',
          covers: 'WIN60 HE / WIN68 HE protocol (0x07 lighting, 0x09 per-key, 0x21 actuation)',
        },
      ],
    },
    {
      brand: 'WOBKEY',
      model: 'Rainy 75 / Crush 80',
      group: 'asia',
      level: 'via',
      adapters: ['qmk-via'],
      note: VIA_NOTE,
    },
    {
      brand: 'Lemokey',
      model: 'P1 Pro / L3 / X1',
      group: 'asia',
      level: 'via',
      adapters: ['qmk-via'],
      note: VIA_NOTE,
    },
    {
      brand: 'ATK',
      model: 'ATK68 / EDGE 60 HE / RS6 / Hex80',
      group: 'asia',
      level: 'depends',
      adapters: ['qmk-via'],
      note: 'ATK mechanical QMK/VIA boards work through VIA. Hall-effect boards configured on hub.atk.pro (VID 373B — EDGE 60 HE, ATK68 V2/V3/RX, RS6, Hex80) use ATK’s proprietary BITYUAN/ARBITER/COMPX protocols (research in progress): use the tester, latency lab, or inspect and send a diagnostic.',
    },
    {
      brand: 'MADLIONS',
      model: 'MAD 60HE / MAD 68HE / MAD 68R / FIRE68 / NANO68 / TITAN68',
      group: 'asia',
      level: 'adapter',
      adapters: ['madlions', 'royuan'],
      note: '25 MADLIONS / FGG Hall-effect magnetic models (VID 373B on 0xFF60/0x0061): per-key actuation (0.06–3.40 mm), Rapid Trigger, dead zones, lighting effects, per-key colours, key maps, Win lock and Game mode over USB WebHID. Revisions using the ROYUAN controller also work automatically.',
      revisions: [
        {
          name: 'MAD60HE / MAD68HE / MAD68R / FIRE68 / MAG68 / Z60 / Z68 (373B)',
          chip: 'MADLIONS HE (VIA v9 + 0x96 vendor)',
          adapter: 'madlions',
          ids: [
            '373B:1053',
            '373B:1054',
            '373B:1055',
            '373B:1056',
            '373B:1057',
            '373B:1058',
            '373B:1059',
            '373B:105A',
            '373B:105D',
            '373B:10A3',
            '373B:10A4',
            '373B:10A7',
            '373B:10A9',
            '373B:10AA',
            '373B:10AB',
            '373B:10AD',
            '373B:10D6',
            '373B:10F6',
            '373B:110B',
            '373B:1120',
            '373B:1123',
            '373B:112A',
            '373B:1136',
            '373B:1139',
            '373B:1144',
          ],
          status: 'community',
          tell: 'USB wired (0xFF60/0x0061); 60–68% magnetic HE series',
        },
      ],
      sources: [
        {
          repo: 'NasirA1991/madlions-control',
          license: 'MIT',
          covers:
            'MADLIONS HE VID/PID table, 0x96 Hall-effect actuation, RT, RGB, per-key and keymap commands',
        },
      ],
    },
    {
      brand: 'Zuoya',
      model: 'GMK87',
      group: 'asia',
      level: 'adapter',
      adapters: ['gmk87'],
      note: 'Zuoya GMK87 barebones TKL with 240×135 TFT LCD screen (320F:5055 wired & 320F:5088 2.4 GHz on 0xFF1C report 0x04): animated GIF/still screen upload (up to 36 frames, RGB565BE), BCD clock sync, 19 underglow RGB effects (brightness/speed 0–9) and Win lock. Unsafe read commands (0x03/0x05) are blocked.',
      revisions: [
        {
          name: 'wired',
          chip: 'Sonix / GMK87',
          adapter: 'gmk87',
          ids: ['320F:5055'],
          status: 'community',
          tell: 'USB wired (0xFF1C, report ID 0x04)',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'Sonix / GMK87',
          adapter: 'gmk87',
          ids: ['320F:5088'],
          status: 'community',
          tell: '2.4 GHz USB receiver (0xFF1C, report ID 0x04)',
        },
      ],
      sources: [
        {
          repo: 'misaid/gmk87-tauri-app',
          license: 'MIT',
          covers: 'GMK87 240×135 RGB565BE LCD framing, BCD clock sync, underglow RGB and Win lock',
        },
      ],
    },
    {
      brand: 'MCHOSE',
      model: 'GX87',
      group: 'asia',
      level: 'depends',
      adapters: ['royuan', 'qmk-via'],
      note: 'QMK/VIA revisions work through VIA and ROYUAN revisions through the ROYUAN adapter.',
    },
    {
      brand: 'MonsGeek',
      model: 'M1',
      group: 'asia',
      level: 'adapter',
      adapters: ['royuan', 'qmk-via'],
      note: `ROYUAN editions: lighting effects, per-key colours, key maps with the Fn layers and macros. M1 boards running QMK/VIA firmware are configured through VIA. ${MAKER_TESTED}`,
    },
    {
      brand: 'WOBKEY',
      model: 'Rainy75 / Crush80',
      group: 'asia',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'Popular CNC aluminum mechanical keyboards running QMK/VIA firmware: full layer keymaps, macros, RGB Matrix lighting, layout options, and custom menus directly in the browser over USB WebHID.',
    },
    {
      brand: 'Shortcut Studio',
      model: 'Bridge75',
      group: 'asia',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'Popular ball-catch CNC 75% mechanical keyboard running QMK/VIA firmware: full layer keymaps, macros, RGB lighting, and layout options over USB WebHID.',
    },
    {
      brand: 'Keychron',
      model: 'Q1 HE / Q5 HE',
      group: 'asia',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'Wireless aluminum Hall-effect keyboards running Keychron QMK/VIA firmware: keymaps, layers, rotary encoder, macros, RGB, and custom menus over USB WebHID (magnetic actuation menus where exposed via VIA custom channels).',
    },
    {
      brand: 'MelGeek',
      model: 'MADE68 / MADE68 Pro / MADE84 Pro',
      group: 'asia',
      level: 'vendor-only',
      adapters: [],
      note: 'Hall-effect keyboards configured by MelGeek Hive. OpenKey inspects descriptors read-only in Device Lab and never sends speculative writes until the wire protocol is independently verified.',
    },
    {
      brand: 'Keyboardio',
      model: 'Model 100 / Model 01 / Atreus',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['kaleidoscope-focus'],
      note: 'Keymaps on every custom layer over USB serial (Web Serial, Chrome or Edge): choose “Connect a serial keyboard”. OpenKey reads the whole keymap before a change and verifies every key after it. Lighting and macros stay in Chrysalis.',
      revisions: [
        {
          name: 'Kaleidoscope firmware (USB cable)',
          chip: 'ATmega32U4 / GD32F303',
          adapter: 'kaleidoscope-focus',
          ids: ['1209:2301', '3496:0006', '1209:2303'],
          status: 'community',
        },
      ],
      sources: SRC_KALEIDOSCOPE,
    },
    {
      brand: 'Dygma',
      model: 'Raise / Raise 2 / Defy',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['kaleidoscope-focus'],
      note: 'Keymaps on every custom layer over the USB cable (Web Serial, Chrome or Edge): choose “Connect a serial keyboard”. Superkeys and other Dygma-only keys are kept exactly as they are. Lighting, macros and superkeys stay in Bazecor.',
      revisions: [
        {
          name: 'Kaleidoscope firmware (USB cable)',
          chip: 'SAMD21 / RP2040',
          adapter: 'kaleidoscope-focus',
          ids: ['1209:2201', '35EF:0021', '35EF:0010', '35EF:0012'],
          status: 'community',
        },
      ],
      sources: SRC_KALEIDOSCOPE,
    },
    {
      brand: 'LEOBOG',
      model: 'Hi75',
      group: 'asia',
      level: 'depends',
      adapters: ['qmk-via'],
      note: 'If the firmware exposes VIA, OpenKey configures it through VIA; otherwise inspect it and report it.',
    },
    {
      brand: 'VGN',
      model: 'V87',
      group: 'asia',
      level: 'depends',
      adapters: ['royuan'],
      note: 'Several VGN boards use the ROYUAN protocol; if OpenKey identifies ROYUAN, lighting and the key map work. Otherwise inspection only.',
    },
    {
      brand: 'Dareu',
      model: 'COOL 68',
      group: 'asia',
      level: 'adapter',
      adapters: ['by-tech-v3'],
      note: 'Wired Hall-effect 65% board (372E:1083, 372E:10E1) using Dareu’s BY Tech v3 protocol on report 9: 19 built-in lighting effects (including Off) with colour, rainbow mode, brightness 0–20 and speed 0–4; per-key RGB for all 68 keys; Base, FN1 and FN2 key maps; macros; 1000–8000 Hz polling rate; Win key lock and Windows/Mac OS mode; and per-key magnetic actuation and Rapid Trigger. Everything but macros is read directly from the keyboard and verified by read-back after every write.',
      revisions: [
        {
          name: 'wired (COOL 68)',
          chip: 'BY Tech v3 (ARM32 HE)',
          adapter: 'by-tech-v3',
          ids: ['372E:1083', '372E:10E1'],
          status: 'community',
          tell: 'Report ID 9 input + output (63 B), answers GET_INFO (82 01) with 6-byte UUID',
        },
      ],
    },
    {
      brand: 'Dareu',
      model: 'COOL 60 / EK60 HE',
      group: 'asia',
      level: 'adapter',
      adapters: ['dareu-tg'],
      note: 'Wired Hall-effect 60% boards on Dareu’s TG WebHID protocol (VID 260D, 64-byte feature reports on 0x0C:0x01): built-in lighting effects read directly from the keyboard’s capability table (colour, rainbow mode, brightness, speed, wave direction), polling rate (up to 8000 Hz on high-speed models), sleep timer and battery read, all verified by read-back.',
      revisions: [
        {
          name: 'COOL 60 / EK60 HE',
          chip: 'Dareu TG (Hall-effect)',
          adapter: 'dareu-tg',
          ids: [
            '260D:0117',
            '260D:0119',
            '260D:0123',
            '260D:0127',
            '260D:0198',
            '260D:0199',
            '260D:0214',
            '260D:0229',
          ],
          status: 'community',
          tell: 'Feature report 0 (64 B) on 0x0C:0x01 + 0xFF00:0x01 input report 4',
        },
      ],
    },
    {
      brand: 'Dareu',
      model: 'EK75 / EK75 RT',
      group: 'asia',
      level: 'adapter',
      adapters: ['dareu-tg'],
      note: 'Wired mechanical (EK75) and Hall-effect (EK75 RT) 75% boards on Dareu’s TG protocol: dynamic hardware lighting effects, polling rate, sleep timer and battery read with read-back verification.',
      revisions: [
        {
          name: 'EK75 / EK75 RT',
          chip: 'Dareu TG',
          adapter: 'dareu-tg',
          ids: ['260D:0101', '260D:0107', '260D:0115', '260D:0131', '260D:0132'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Dareu',
      model: 'COOL 98 / COOL 98 HE',
      group: 'asia',
      level: 'adapter',
      adapters: ['dareu-tg'],
      note: 'Full-size 98% mechanical (COOL 98) and Hall-effect (COOL 98 HE) boards on Dareu’s TG protocol: lighting effects, polling rate, sleep timer and battery read with read-back verification.',
      revisions: [
        {
          name: 'COOL 98 / COOL 98 HE',
          chip: 'Dareu TG',
          adapter: 'dareu-tg',
          ids: ['260D:0161', '260D:0191'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Dareu',
      model: 'CK75 / CK75 PRO',
      group: 'asia',
      level: 'adapter',
      adapters: ['dareu-tg'],
      note: 'Hall-effect 75% boards on Dareu’s TG protocol: dynamic hardware lighting effects, polling rate (up to 8000 Hz) and sleep timer with read-back verification.',
      revisions: [
        {
          name: 'CK75 / CK75 PRO',
          chip: 'Dareu TG (Hall-effect)',
          adapter: 'dareu-tg',
          ids: [
            '260D:0124',
            '260D:0129',
            '260D:0152',
            '260D:0174',
            '260D:0187',
            '260D:0192',
            '260D:0193',
            '260D:0201',
            '260D:0223',
            '260D:0230',
            '260D:0232',
            '260D:0249',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Dareu',
      model: 'CK87 MAX / CK98 / CK100',
      group: 'asia',
      level: 'adapter',
      adapters: ['dareu-tg'],
      note: 'TKL and 98%/100% Hall-effect boards (CK87 MAX, CK98 MAX, CK98 Ultra, CK100, CK108 HE) on Dareu’s TG protocol: lighting effects, polling rate and sleep timer with read-back verification.',
      revisions: [
        {
          name: 'CK87 / CK98 / CK100 / CK108',
          chip: 'Dareu TG (Hall-effect)',
          adapter: 'dareu-tg',
          ids: [
            '260D:0103',
            '260D:0139',
            '260D:0140',
            '260D:0164',
            '260D:0165',
            '260D:0166',
            '260D:0169',
            '260D:0194',
            '260D:0195',
            '260D:0196',
            '260D:0205',
            '260D:0208',
            '260D:0209',
            '260D:0216',
            '260D:0224',
            '260D:0241',
            '260D:0252',
            '260D:0253',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Dareu',
      model: 'EK87RT / EK108 RT / FLEX / A68',
      group: 'asia',
      level: 'adapter',
      adapters: ['dareu-tg'],
      note: 'Dareu TG and HS series keyboards (EK87RT WP, EK108 RT, A68, FLEX 75 / 75 HE / 87 / 98): dynamic hardware lighting effects, polling rate, sleep timer and battery read with read-back verification.',
      revisions: [
        {
          name: 'TG wired / RT',
          chip: 'Dareu TG',
          adapter: 'dareu-tg',
          ids: [
            '260D:0105',
            '260D:0106',
            '260D:0175',
            '260D:0179',
            '260D:0180',
            '260D:0202',
            '260D:0234',
            '260D:0237',
            '260D:0238',
            '260D:0261',
          ],
          status: 'community',
        },
        {
          name: 'FLEX 87 / Flex 98 (HS)',
          chip: 'Dareu HS (HiSilicon)',
          adapter: 'dareu-tg',
          ids: ['260D:0210', '260D:0233'],
          status: 'community',
          tell: 'Feature report 10 (64 B) on 0x0C:0x01',
        },
      ],
    },
    {
      brand: 'Dareu',
      model: 'A98',
      group: 'asia',
      level: 'depends',
      adapters: ['dareu-tg'],
      note: 'A98 RT (260D:0136) uses Dareu’s TG WebHID protocol: lighting effects, polling rate and sleep timer with read-back verification. Older non-RT A98 revisions use Dareu’s desktop software.',
      revisions: [
        {
          name: 'A98 RT',
          chip: 'Dareu TG (Hall-effect)',
          adapter: 'dareu-tg',
          ids: ['260D:0136'],
          status: 'community',
        },
        {
          name: 'A98 (older desktop-driver revision)',
          chip: 'unknown',
          adapter: null,
          ids: [],
          status: 'research',
        },
      ],
    },
    {
      brand: 'Royal Kludge',
      model: 'C60 / C61 HE',
      group: 'asia',
      level: 'adapter',
      adapters: ['by-tech-v3'],
      note: 'Wired 60% Hall-effect board (372E:1058, 372E:1042, 093A:522C) sharing the BY Tech v3 ARM32 protocol on report 9: 19 built-in lighting effects, per-key RGB for all 61 keys, Base/FN1/FN2 key maps, macros, 1000–8000 Hz polling rate, Win lock, Windows/Mac OS mode, and per-key actuation and Rapid Trigger.',
      revisions: [
        {
          name: 'C60 / C61 HE wired',
          chip: 'BY Tech v3 (ARM32 HE)',
          adapter: 'by-tech-v3',
          ids: ['372E:1058', '372E:1042', '093A:522C'],
          status: 'community',
          tell: 'Report ID 9 input + output (63 B), answers GET_INFO (82 01) with 6-byte UUID',
        },
      ],
    },
    {
      brand: 'MCHOSE',
      model: 'G75 Pro',
      group: 'asia',
      level: 'depends',
      adapters: ['royuan'],
      note: 'Some G75 boards report the ROYUAN protocol; if identified, lighting and the key map work. Otherwise inspection only.',
    },
    {
      brand: 'Xinmeng',
      model: 'M75',
      group: 'asia',
      level: 'depends',
      adapters: ['royuan'],
      note: 'Xinmeng boards commonly use ROYUAN gen2; if identified, lighting and the key map work.',
    },

    // Global gaming
    {
      brand: 'Wooting',
      model: '80HE',
      group: 'gaming',
      level: 'adapter',
      adapters: ['wooting-rgb'],
      note: 'Lighting through Wooting’s own open RGB SDK protocol: per-key and solid colours, and back to the profile lighting (not stored by the keyboard). Analog, actuation, Rapid Trigger and profiles stay in Wootility (also in the browser).',
    },
    {
      brand: 'Wooting',
      model: '60HE',
      group: 'gaming',
      level: 'adapter',
      adapters: ['wooting-rgb'],
      note: 'Lighting through Wooting’s own open RGB SDK protocol: per-key and solid colours, and back to the profile lighting (not stored by the keyboard). Analog, actuation, Rapid Trigger and profiles stay in Wootility (also in the browser).',
    },
    {
      brand: 'Wooting',
      model: '60HE V2',
      group: 'gaming',
      level: 'adapter',
      adapters: ['wooting-rgb'],
      note: 'Lighting through Wooting’s own open RGB SDK protocol: per-key and solid colours, and back to the profile lighting (not stored by the keyboard). Analog, actuation, Rapid Trigger and profiles stay in Wootility (also in the browser).',
    },
    {
      brand: 'Razer',
      model: 'Huntsman V3 Pro TKL',
      group: 'gaming',
      level: 'adapter',
      adapters: ['razer-chroma'],
      note: 'Lighting effects stored in the keyboard, brightness read back, and a colour for each key. The switches too: actuation and Rapid Trigger for each key and one Snap Tap pair, until you unplug the keyboard (experimental). Quit Synapse first. Key maps and macros stay in Synapse.',
    },
    {
      brand: 'Razer',
      model: 'BlackWidow V4',
      group: 'gaming',
      level: 'adapter',
      adapters: ['razer-chroma'],
      note: 'Built-in effects (static, breathing, spectrum, wave, reactive, starlight) stored in the keyboard, brightness read back, and per-key colours on the LED matrix, from openrazer and OpenRGB facts (experimental). Quit Synapse first. Key maps and macros stay in Synapse.',
    },
    {
      brand: 'Logitech',
      model: 'G Pro X TKL',
      group: 'gaming',
      level: 'depends',
      adapters: ['logitech-hidpp'],
      note: 'OpenKey speaks HID++ 2.0 to every Logitech keyboard and enables per-key and solid colours when the keyboard has the per-key lighting feature (0x8081); it then hands the lighting back to the on-board profile on request. Its USB ID is not in OpenRGB’s list yet: connect it to see. G-keys and profiles stay in G HUB.',
    },
    {
      brand: 'Logitech',
      model: 'G915',
      group: 'gaming',
      level: 'adapter',
      adapters: ['logitech-hidpp'],
      note: 'Per-key and solid colours over HID++ 2.0 (cable or Lightspeed receiver), battery, and back to the on-board lighting, from Solaar and OpenRGB facts (experimental). G-keys and profiles stay in G HUB.',
      revisions: [
        {
          name: 'G915 cable',
          chip: 'Logitech',
          adapter: 'logitech-hidpp',
          ids: ['046D:C33E'],
          status: 'community',
        },
        {
          name: 'G915 TKL cable',
          chip: 'Logitech',
          adapter: 'logitech-hidpp',
          ids: ['046D:C343'],
          status: 'community',
        },
        {
          name: 'Lightspeed receiver',
          chip: 'Logitech',
          adapter: 'logitech-hidpp',
          ids: ['046D:C541', '046D:C545', '046D:C547'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'SteelSeries',
      model: 'Apex Pro TKL',
      group: 'gaming',
      level: 'adapter',
      adapters: ['steelseries-apex'],
      note: 'Per-key and solid colours in direct mode, and back to the keyboard’s own lighting, for every generation (picked from the firmware version), from OpenRGB facts (experimental). On the wired 2023 and Gen 3 models also the actuation point and Rapid Trigger for each key until you unplug the keyboard; nobody has tried that on a real TKL yet. OLED and profiles stay in SteelSeries GG.',
      revisions: [
        {
          name: 'original',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex',
          ids: ['1038:1614'],
          status: 'community',
        },
        {
          name: '2023 (wired)',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex',
          ids: ['1038:1628'],
          status: 'community',
        },
        {
          name: 'Gen 3 (wired)',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex',
          ids: ['1038:1642'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Corsair',
      model: 'K70',
      group: 'gaming',
      level: 'adapter',
      adapters: ['corsair-cue', 'corsair-bragi'],
      note: 'K70 RGB, LUX, Rapidfire, MK.2, MK.2 LP, PRO, Core, TKL and PRO MINI Wireless: direct solid and per-key RGB lighting over Corsair CUE (0xFFC2) or Bragi V2 (0xFF42) with automatic 25 s keep-alive and clean hardware-mode restore on disconnect.',
      revisions: [
        {
          name: 'K70 RGB / LUX / Rapidfire / MK.2 (CUE)',
          chip: 'Corsair Legacy CUE',
          adapter: 'corsair-cue',
          ids: [
            '1B1C:1B13',
            '1B1C:1B33',
            '1B1C:1B36',
            '1B1C:1B38',
            '1B1C:1B49',
            '1B1C:1B6B',
            '1B1C:1B55',
            '1B1C:1BC6',
          ],
          status: 'community',
        },
        {
          name: 'K70 RGB PRO / Core / TKL / PRO MINI (Bragi V2)',
          chip: 'Corsair Bragi V2 / AXON',
          adapter: 'corsair-bragi',
          ids: [
            '1B1C:1BC4',
            '1B1C:1BB3',
            '1B1C:1BD4',
            '1B1C:1BFD',
            '1B1C:2B01',
            '1B1C:1B73',
            '1B1C:1BB9',
            '1B1C:1BB6',
            '1B1C:1BD3',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Corsair',
      model: 'K100',
      group: 'gaming',
      level: 'adapter',
      adapters: ['corsair-bragi'],
      note: 'K100 RGB Optical (V1/V2) and K100 MX Red: direct solid and per-key RGB over Corsair Bragi V2 (0xFF42, lighting endpoint 0x22) with automatic 25 s keep-alive and hardware-mode restore on disconnect.',
      revisions: [
        {
          name: 'K100 RGB Optical / MX Red',
          chip: 'Corsair Bragi V2 / AXON',
          adapter: 'corsair-bragi',
          ids: ['1B1C:1B7C', '1B1C:1BC5', '1B1C:1B7D'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Corsair',
      model: 'K95 / K65 / K68 / K60 / Strafe / K55',
      group: 'gaming',
      level: 'adapter',
      adapters: ['corsair-cue', 'corsair-bragi'],
      note: 'Direct solid and per-key RGB lighting over Corsair Legacy CUE (0xFFC2: K95/Platinum, K65, K68, Strafe, K55) or Bragi V2 (0xFF42: K95 Platinum XT, K65 Mini, K60 PRO/TKL, K55 PRO, K57).',
      revisions: [
        {
          name: 'K95 / K65 / K68 / Strafe / K55 (CUE)',
          chip: 'Corsair Legacy CUE',
          adapter: 'corsair-cue',
          ids: [
            '1B1C:1B11',
            '1B1C:1B2D',
            '1B1C:1B82',
            '1B1C:1B17',
            '1B1C:1B37',
            '1B1C:1B39',
            '1B1C:1B4F',
            '1B1C:1B3F',
            '1B1C:1BA5',
            '1B1C:1B20',
            '1B1C:1B44',
            '1B1C:1B48',
            '1B1C:1B3D',
          ],
          status: 'community',
        },
        {
          name: 'K95 Platinum XT / K65 Mini / K60 PRO / K55 PRO / K57 (Bragi V2)',
          chip: 'Corsair Bragi V2',
          adapter: 'corsair-bragi',
          ids: [
            '1B1C:1B89',
            '1B1C:1BAF',
            '1B1C:1BA0',
            '1B1C:1B8D',
            '1B1C:1BAD',
            '1B1C:1BC7',
            '1B1C:1BED',
            '1B1C:1BA4',
            '1B1C:1B6E',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Alloy Origins',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-alloy-origins'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. The keyboard drops back to its own lighting when OpenKey stops sending, so the tab has to stay open. Effects stay in NGENUITY.',
      revisions: [
        {
          name: 'HyperX',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-origins',
          ids: ['0951:16E5'],
          status: 'community',
        },
        {
          name: 'HP',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-origins',
          ids: ['03F0:0591'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Alloy Origins 60',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-alloy-origins-60'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. The keyboard drops back to its own lighting when OpenKey stops sending, so the tab has to stay open. Effects stay in NGENUITY.',
      revisions: [
        {
          name: 'HyperX',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-origins-60',
          ids: ['0951:1734'],
          status: 'community',
        },
        {
          name: 'HP',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-origins-60',
          ids: ['03F0:0C8E'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Alloy Origins 65',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-alloy-origins-60'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. The keyboard drops back to its own lighting when OpenKey stops sending, so the tab has to stay open. Effects stay in NGENUITY.',
      revisions: [
        {
          name: 'HP',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-origins-60',
          ids: ['03F0:038F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Origins 2 65',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-origins-2-65'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. The keyboard drops back to its own lighting when OpenKey stops sending, so the tab has to stay open. Effects stay in NGENUITY.',
      revisions: [
        {
          name: 'HP',
          chip: 'HyperX',
          adapter: 'hyperx-origins-2-65',
          ids: ['03F0:0CC2'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Alloy Origins Core',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-alloy-origins-core'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. The keyboard drops back to its own lighting when OpenKey stops sending, so the tab has to stay open. Effects stay in NGENUITY.',
      revisions: [
        {
          name: 'HyperX',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-origins-core',
          ids: ['0951:16E6'],
          status: 'community',
        },
        {
          name: 'HP',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-origins-core',
          ids: ['03F0:098F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Alloy Elite 2',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-alloy-elite-2'],
      note: 'Solid and per-key colours in direct mode, light strip included in solid colours, from OpenRGB facts. The keyboard drops back to its own lighting when OpenKey stops sending, so the tab has to stay open. Effects stay in NGENUITY.',
      revisions: [
        {
          name: 'HyperX',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-elite-2',
          ids: ['0951:1711'],
          status: 'community',
        },
        {
          name: 'HP',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-elite-2',
          ids: ['03F0:058F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Alloy FPS RGB',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-alloy-fps'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. The keyboard drops back to its own lighting when OpenKey stops sending, so the tab has to stay open. Effects stay in NGENUITY.',
      revisions: [
        {
          name: 'HyperX',
          chip: 'HyperX',
          adapter: 'hyperx-alloy-fps',
          ids: ['0951:16DC'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Cooler Master',
      model: 'MasterKeys Pro L / Pro S',
      group: 'gaming',
      level: 'adapter',
      adapters: ['cooler-master'],
      note: 'Solid and per-key colours in direct mode over USB, from OpenRGB facts, and the keyboard gets its own lighting back when you disconnect. The firmware tells ANSI from ISO. Key maps and macros stay in MasterPlus.',
      revisions: [
        {
          name: 'MasterKeys Pro L RGB',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:003B'],
          status: 'community',
        },
        {
          name: 'MasterKeys Pro S RGB',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:003C'],
          status: 'community',
        },
        {
          name: 'MasterKeys Pro L White',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0047'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Cooler Master',
      model: 'MK730 / MK750 / MK850',
      group: 'gaming',
      level: 'adapter',
      adapters: ['cooler-master'],
      note: 'Solid and per-key colours in direct mode over USB, from OpenRGB facts, and the keyboard gets its own lighting back when you disconnect. Edge lights follow the solid colour. Key maps and macros stay in MasterPlus.',
      revisions: [
        {
          name: 'MK850',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0069'],
          status: 'community',
        },
        {
          name: 'MK750',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0067'],
          status: 'community',
        },
        {
          name: 'MK730',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:008F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Cooler Master',
      model: 'CK530 / CK550 / CK552',
      group: 'gaming',
      level: 'adapter',
      adapters: ['cooler-master'],
      note: 'Solid and per-key colours in direct mode over USB, from OpenRGB facts, and the keyboard gets its own lighting back when you disconnect. Key maps and macros stay in MasterPlus.',
      revisions: [
        {
          name: 'CK530',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:009F'],
          status: 'community',
        },
        {
          name: 'CK530 V2',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0147'],
          status: 'community',
        },
        {
          name: 'CK550 V2',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0145'],
          status: 'community',
        },
        {
          name: 'CK550 V1 / CK552',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:007F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Cooler Master',
      model: 'SK620 / SK622 / SK630 / SK650 / SK652 / SK653',
      group: 'gaming',
      level: 'adapter',
      adapters: ['cooler-master'],
      note: 'Solid and per-key colours in direct mode over USB, from OpenRGB facts, and the keyboard gets its own lighting back when you disconnect. Use the cable: Bluetooth carries no lighting commands. Key maps and macros stay in MasterPlus.',
      revisions: [
        {
          name: 'SK620',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0157'],
          status: 'community',
        },
        {
          name: 'SK620',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0159'],
          status: 'community',
        },
        {
          name: 'SK622',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0149'],
          status: 'community',
        },
        {
          name: 'SK622',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:014B'],
          status: 'community',
        },
        {
          name: 'SK630',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:0089'],
          status: 'community',
        },
        {
          name: 'SK650',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:008D'],
          status: 'community',
        },
        {
          name: 'SK652',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:015D'],
          status: 'community',
        },
        {
          name: 'SK653',
          chip: 'Cooler Master',
          adapter: 'cooler-master',
          ids: ['2516:01AB'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'XPG',
      model: 'Summoner',
      group: 'gaming',
      level: 'adapter',
      adapters: ['xpg-summoner'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. There is no command to give the lighting back: unplug the keyboard to see its stored effects again.',
      revisions: [
        {
          name: 'Summoner',
          chip: 'XPG',
          adapter: 'xpg-summoner',
          ids: ['125F:9418'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HYTE',
      model: 'Keeb TKL',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyte-keeb-tkl'],
      note: 'Solid and per-key colours in direct mode, from OpenRGB facts. The surround light and the media keys follow the solid colour. There is no command to give the lighting back: unplug the keyboard to see its stored effects again.',
      revisions: [
        {
          name: 'Keeb TKL',
          chip: 'HYTE',
          adapter: 'hyte-keeb-tkl',
          ids: ['3402:0300'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'ASUS',
      model: 'ROG Azoth',
      group: 'gaming',
      level: 'adapter',
      adapters: ['asus-rog', 'hid-lamparray'],
      note: 'ROG Azoth (USB 0B05:1A83 and 2.4 GHz 0B05:1A85): 10 hardware Aura lighting effects saved to onboard memory (0x51 0x2C + 0x50 0x55) plus direct per-key RGB (0xC0 0x81). Also works via Windows Dynamic Lighting (HID LampArray) when enabled.',
      revisions: [
        {
          name: 'ROG Azoth USB / 2.4 GHz',
          chip: 'ASUS Aura USB',
          adapter: 'asus-rog',
          ids: ['0B05:1A83', '0B05:1A85'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'ASUS',
      model: 'ROG Falchion / Strix Scope / Flare / Claymore / TUF',
      group: 'gaming',
      level: 'adapter',
      adapters: ['asus-rog'],
      note: 'ASUS ROG and TUF Aura USB keyboards: 10 onboard Aura effects saved to flash plus direct per-key RGB on per-LED boards (ROG Falchion, Strix Scope / Scope II / 96, Strix Flare / II, Claymore, TUF K1/K3/K5/K7).',
      revisions: [
        {
          name: 'ROG Falchion / Scope / Flare / Claymore / TUF',
          chip: 'ASUS Aura USB',
          adapter: 'asus-rog',
          ids: [
            '0B05:193C',
            '0B05:193E',
            '0B05:18F8',
            '0B05:190C',
            '0B05:1954',
            '0B05:19D0',
            '0B05:1951',
            '0B05:1B12',
            '0B05:1A05',
            '0B05:19F6',
            '0B05:19F8',
            '0B05:1AB3',
            '0B05:1AB5',
            '0B05:1AAE',
            '0B05:1B78',
            '0B05:1875',
            '0B05:18CF',
            '0B05:18AF',
            '0B05:19FE',
            '0B05:19FC',
            '0B05:184D',
            '0B05:1945',
            '0B05:194B',
            '0B05:1B30',
            '0B05:1C5E',
            '0B05:1899',
            '0B05:18AA',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Roccat',
      model: 'Vulcan 100 / 120 / TKL / Pro / II / Mini / Max / Pyro / Magma',
      group: 'gaming',
      level: 'adapter',
      adapters: ['roccat-vulcan'],
      note: 'Popular German/European gaming keyboards (VID 1E7D): reads firmware version and hardware region layout (US ANSI, DE/UK/FR/Nordic ISO, JP JIS), sets onboard Static/Wave/Default lighting, and streams direct per-key RGB (hardware lighting restored automatically on disconnect).',
      revisions: [
        {
          name: 'Vulcan 100 / 120 / 121 / 122 AIMO & TKL (v1)',
          chip: 'Roccat Vulcan v1',
          adapter: 'roccat-vulcan',
          ids: ['1E7D:307A', '1E7D:3098', '1E7D:2FEE'],
          status: 'community',
        },
        {
          name: 'Vulcan Pro / TKL Pro / II / II Mini / II Max / Pyro / Magma (v2)',
          chip: 'Roccat Vulcan v2',
          adapter: 'roccat-vulcan',
          ids: [
            '1E7D:30F7',
            '1E7D:311A',
            '1E7D:2F4E',
            '1E7D:2F09',
            '1E7D:2EE2',
            '1E7D:314C',
            '1E7D:3124',
            '1E7D:69A0',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Turtle Beach',
      model: 'Vulcan II / Vulcan II TKL / TKL Pro',
      group: 'gaming',
      level: 'adapter',
      adapters: ['roccat-vulcan'],
      note: 'Rebranded Roccat Vulcan II series (VID 10F5): reads firmware and region layout (ANSI/ISO), sets onboard Static/Wave/Default lighting, and streams direct per-key RGB with clean hardware-mode restore on disconnect.',
      revisions: [
        {
          name: 'Vulcan II / TKL / TKL Pro',
          chip: 'Roccat Vulcan HID',
          adapter: 'roccat-vulcan',
          ids: ['10F5:501B', '10F5:5023', '10F5:5001'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Fnatic',
      model: 'Streak / miniSTREAK / Streak65',
      group: 'gaming',
      level: 'adapter',
      adapters: ['fnatic-streak'],
      note: 'European esports keyboards (VID 2F0E): 8 lighting effects saved to the onboard profile (Pulse, Wave, Reactive, Ripple, Rain, Gradient, Fade) plus direct per-key RGB on Streak (124 LEDs) and miniSTREAK (106 LEDs), restoring the onboard profile cleanly on disconnect.',
      revisions: [
        {
          name: 'Streak / miniSTREAK / Streak65',
          chip: 'Fnatic Streak HID',
          adapter: 'fnatic-streak',
          ids: ['2F0E:0101', '2F0E:0102', '2F0E:0105'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'ENDORFY',
      model: 'Thock Wireless, Thock 75% Wireless, Thock TKL Wireless, Thock Compact Wireless',
      group: 'gaming',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `Over the cable: 19 lighting effects, per-key colours, key map, macros, Win lock, N-key rollover, WASD and arrow swap, and polling rate up to 1000 Hz. The receiver and Bluetooth only type. An owner confirmed key changes and lighting effects on the Italian Thock 75% Wireless. The rest is built from ENDORFY’s own program and not yet tried on a keyboard, so it asks for experimental writes.`,
      revisions: THOCK_SHAPES.map(([shape, name]) => thockWireless(shape, name)),
    },
    {
      brand: 'ENDORFY',
      model: 'Thock V2, Thock V2 75%, Thock V2 TKL, Thock V2 Compact (wired and Wireless)',
      group: 'gaming',
      level: 'adapter',
      adapters: ['evision-v2'],
      note: `By cable or through the 2.4 GHz receiver: 20 lighting effects, per-key colours, key maps for Windows and Mac with their Fn layers, macros, Win lock, N-key rollover, WASD and arrow swap, battery level. The keyboard itself says where its keys are. ${ENDORFY_TESTED}`,
      revisions: THOCK_SHAPES.map(([shape, name]) =>
        evisionEndorfy(
          name,
          {
            full: /^Thock V2( Wireless)? \(/,
            tkl: /^Thock V2 TKL/,
            '75': /^Thock V2 75%/,
            compact: /^Thock V2 Compact/,
          }[shape],
          'Configured with ENDORFY’s web page software.endorfy.com/thock-v2',
        ),
      ),
    },
    {
      brand: 'ENDORFY',
      model: 'Thock, Thock 75%, Thock TKL, Thock Compact (wired)',
      group: 'gaming',
      level: 'adapter',
      adapters: ['evision-v2'],
      note: `19 lighting effects, per-key colours, key map, macros, Win lock, N-key rollover, WASD and arrow swap, and polling rate up to 1000 Hz. The keyboard itself says where its keys are. ${ENDORFY_TESTED}`,
      revisions: THOCK_SHAPES.map(([shape, name]) =>
        evisionEndorfy(
          name,
          { full: /^Thock \(/, tkl: /^Thock TKL/, '75': /^Thock 75%/, compact: /^Thock Compact/ }[
            shape
          ],
          'Configured with the program “Endorfy Wired Keyboards”',
        ),
      ),
    },
    {
      brand: 'ENDORFY',
      model: 'Omnis',
      group: 'gaming',
      level: 'adapter',
      adapters: ['evision-v2'],
      note: `19 lighting effects, per-key colours, key map, macros, Win lock, N-key rollover, WASD and arrow swap, and polling rate up to 1000 Hz. The edge lights keep their settings. ${ENDORFY_TESTED}`,
      revisions: [
        evisionEndorfy('wired', /^Omnis/, 'Configured with the program “Endorfy Wired Keyboards”'),
      ],
    },
    {
      brand: 'ENDORFY',
      model: 'Celeris 1800',
      group: 'gaming',
      level: 'adapter',
      adapters: ['evision-v2'],
      note: `By cable or through the 2.4 GHz receiver: 20 lighting effects, per-key colours, key maps for Windows and Mac with their Fn layers, macros, Win lock, N-key rollover, WASD and arrow swap, battery level. ${ENDORFY_TESTED}`,
      revisions: [
        evisionEndorfy(
          '96%, with a volume wheel',
          /^Celeris/,
          'Configured with ENDORFY’s web page software.endorfy.com/celeris-us',
        ),
      ],
    },
    {
      brand: 'SPC Gear',
      model: 'GK630K Tournament',
      group: 'gaming',
      level: 'adapter',
      adapters: ['evision-v2'],
      note: 'The older name of ENDORFY. Lighting effects from a public reverse-engineering project; per-key colours, key map and macros when the keyboard says where its keys are, as the wired Thock does. Not yet tried on the keyboard by OpenKey, so changes ask for experimental writes. Other GK models have USB IDs nobody has published: please send their diagnostics.',
      revisions: [evisionEndorfy('wired', /^GK630K/, 'USB vendor 3299')],
      sources: [
        {
          repo: 'cocoKoniQ/signalrgb-spc-gear',
          license: 'MIT',
          covers: 'Live colours and lighting settings of the GK630K',
        },
      ],
    },
    {
      brand: 'KeebMonkey',
      model: 'WK870',
      group: 'asia',
      level: 'adapter',
      adapters: ['evision-v2'],
      note: '19 lighting effects and per-key colours for 82 keys, stored by the keyboard and read back (OpenRGB facts, experimental). The Icelandic BYGG CSB-ICL01 (320F:5041) works the same way.',
      revisions: [
        {
          name: 'wired',
          chip: 'EVision, second generation',
          adapter: 'evision-v2',
          ids: ['320F:50F6'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Endgame Gear',
      model: 'KB65HE',
      group: 'gaming',
      level: 'vendor-only',
      adapters: [],
      note: VENDOR('Endgame Gear KB65HE Configurator'),
    },
    {
      brand: 'Cherry',
      model: 'MX Board 3.0S / 2.0S / 1.0 / 8.0 / 10.0N & G80-3000N',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['cherry-rgb'],
      note: '25 German/European (ISO) and US/Korean Cherry RGB & backlit models (VID 046A): 17 onboard hardware lighting effects, brightness 0–4, speed 0–4, per-key RGB on RGB editions, and 125–1000 Hz polling rate over 0xFF1C report 4.',
      revisions: [
        {
          name: 'MX Board 3.0S / 2.0S / 1.0 / 8.0 / 10.0N / G80-3000N (EU ISO & US)',
          chip: 'Cherry 0xFF1C',
          adapter: 'cherry-rgb',
          ids: [
            '046A:0077',
            '046A:0079',
            '046A:0083',
            '046A:00AB',
            '046A:00AC',
            '046A:00B7',
            '046A:00BB',
            '046A:00C3',
            '046A:01A6',
            '046A:00C4',
            '046A:00CE',
            '046A:00C5',
            '046A:00C7',
            '046A:00C9',
            '046A:00CA',
            '046A:00CB',
            '046A:00CD',
            '046A:00D2',
            '046A:00D3',
            '046A:00DD',
            '046A:00E0',
            '046A:00DE',
            '046A:00E1',
            '046A:00DF',
            '046A:00E2',
          ],
          status: 'community',
        },
      ],
      sources: [
        {
          repo: 'skraus-dev/cherryrgb-rs',
          license: 'MIT',
          covers: 'Cherry 0xFF1C lighting & per-key protocol',
        },
      ],
    },
    {
      brand: 'Mountain',
      model: 'Everest Core / Max / Everest 60 (ANSI & ISO)',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['mountain-everest'],
      note: 'German modular enthusiast keyboards (VID 3282): 8 onboard lighting modes saved to flash (Static, Wave, Tornado, Breathing, Reactive, Matrix, Custom, Off) and per-key RGB on both Everest Core/Max (3282:0001) and Everest 60 ANSI/ISO (3282:0005, 3282:0006).',
      revisions: [
        {
          name: 'Everest Core / Max',
          chip: 'Mountain Everest HID',
          adapter: 'mountain-everest',
          ids: ['3282:0001'],
          status: 'community',
        },
        {
          name: 'Everest 60 (ANSI & EU ISO)',
          chip: 'Mountain Everest 60 HID',
          adapter: 'mountain-everest',
          ids: ['3282:0005', '3282:0006'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Sharkoon',
      model: 'Skiller SGK50 S2 / S3 / S4',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: VIA_NOTE,
    },
    {
      brand: 'DrunkDeer',
      model: 'A75 Pro / A75 Ultra / A75 Master / A75 Air / X60',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['drunkdeer'],
      note: 'Switch point, Rapid Trigger and dead zones for each key, SOCD, tap-hold, toggle and several actions per key, key maps on every layer, macros, effects, per-key colours, polling rate and Win lock, for the profile the keyboard is on. Everything is read from the keyboard and read back after saving. An owner of an A75 Pro confirmed key changes and lighting; the rest is built from the maker’s web app and tested on a simulated keyboard.',
      revisions: [
        {
          name: '19F5 series',
          chip: 'DrunkDeer (magnetic switches)',
          adapter: 'drunkdeer',
          ids: [
            '19F5:FB5C',
            '19F5:FB63',
            '19F5:FB3E',
            '19F5:FB5E',
            '19F5:FB7B',
            '19F5:FB50',
            '19F5:FB42',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'DrunkDeer',
      model: 'A75 / G75 / G65 / G60 (first series)',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['drunkdeer-classic'],
      note: 'Switch point and Rapid Trigger for each key, key maps, effects, per-key colours and, on newer firmware, key pairs. The keyboard says itself which model it is. Older firmware cannot report its settings: OpenKey then shows what it wrote last (maker’s web app facts, tested on a simulated keyboard).',
      revisions: [
        {
          name: '352D / 1A81',
          chip: 'DrunkDeer first series',
          adapter: 'drunkdeer-classic',
          ids: [
            '352D:2382',
            '352D:2383',
            '352D:2384',
            '352D:2386',
            '352D:2387',
            '352D:238F',
            '352D:2390',
            '352D:2391',
            '352D:2394',
            '352D:23B3',
            '352D:23B4',
            '352D:23B5',
            '352D:23B6',
            '1A81:2094',
          ],
          status: 'community',
        },
      ],
    },

    // Global typing / enthusiast
    {
      brand: 'Ducky',
      model: 'One 3',
      group: 'enthusiast',
      level: 'vendor-only',
      adapters: [],
      note:
        VENDOR('DuckyHub') +
        ' Boards flashed with community QMK/VIA firmware work through VIA. The older One 2 RGB is supported (see its entry).',
    },
    {
      brand: 'Ducky',
      model: 'One 2 RGB / Shine 7',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['ducky-rgb'],
      note: 'Solid and per-key colours in direct mode (04D9:0348, TKL 04D9:0356), from OpenRGB facts. There is no command to give the lighting back: unplug to see the stored effects again.',
      revisions: [
        {
          name: 'full size',
          chip: 'Holtek',
          adapter: 'ducky-rgb',
          ids: ['04D9:0348'],
          status: 'community',
        },
        {
          name: 'TKL',
          chip: 'Holtek',
          adapter: 'ducky-rgb',
          ids: ['04D9:0356'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Leopold',
      model: 'FC750R',
      group: 'enthusiast',
      level: 'nothing-to-configure',
      adapters: [],
      note: 'No configuration software exists: layout options are DIP switches on the board. The tester and latency lab work.',
    },
    {
      brand: 'HHKB',
      model: 'Professional Hybrid',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['topre'],
      note: 'Over the cable. Japanese layout: key maps of the normal and Fn layers, read back after every change; another project did the same on a real keyboard. US layout: OpenKey shows the model, firmware and DIP switches, but cannot change keys yet because the key grid is not known. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'Japanese layout',
          chip: 'PFU',
          adapter: 'topre',
          ids: ['04FE:0022'],
          status: 'community',
        },
        {
          name: 'other layouts',
          chip: 'PFU',
          adapter: 'topre',
          ids: ['04FE:0020', '04FE:0021'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Keychron',
      model: 'V1',
      group: 'enthusiast',
      level: 'via',
      adapters: ['qmk-via'],
      note: VIA_NOTE,
    },
    {
      brand: 'NuPhy',
      model: 'Air60 HE / Air75 HE / Field75 HE / Halo65 HE',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['drunkdeer'],
      note: 'All NuPhy keyboards with magnetic switches (also Field75 HE V2, Halo65 HE Pro, Gem80 HE, BH65 HE, WH80, Type 2nd): switch point, Rapid Trigger, dead zones, SOCD, tap-hold, key maps, macros, effects, per-key colours, side lights, sleep and polling rate for the profile the keyboard is on, read back after saving (maker’s web app facts, tested on a simulated keyboard).',
      revisions: [
        {
          name: 'HE series (wired)',
          chip: 'NuPhy HE (magnetic switches)',
          adapter: 'drunkdeer',
          ids: [
            '19F5:FEE0',
            '19F5:6120',
            '19F5:FE70',
            '19F5:6132',
            '19F5:6112',
            '19F5:6113',
            '19F5:6100',
            '19F5:6130',
            '19F5:A011',
            '19F5:6131',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'NuPhy',
      model: 'Kick75 / Air V3 / Halo Lite / Node75 / Node100',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['nuphy-u1'],
      note: 'The keyboards NuPhy sets up in its web app, not in VIA: four layers for Windows and four for Mac, macros, SOCD, tap-hold and toggle keys, effects, side lights, sleep and, where the firmware has them, per-key colours. Connect the cable; the receiver is not supported (maker’s web app facts, tested on a simulated keyboard).',
      revisions: [
        {
          name: 'Kick75',
          chip: 'NuPhy U1',
          adapter: 'nuphy-u1',
          ids: ['19F5:1026', '19F5:1027'],
          status: 'community',
        },
        {
          name: 'Air65 / Air75 / Air100 V3',
          chip: 'NuPhy U1',
          adapter: 'nuphy-u1',
          ids: [
            '19F5:1028',
            '19F5:102A',
            '19F5:1029',
            '19F5:102B',
            '19F5:1040',
            '19F5:1042',
            '19F5:102D',
            '19F5:1039',
            '19F5:103F',
          ],
          status: 'community',
        },
        {
          name: 'Halo Lite, Halo V2 ISO',
          chip: 'NuPhy U1',
          adapter: 'nuphy-u1',
          ids: ['19F5:102F', '19F5:102C', '19F5:102E', '19F5:1043', '19F5:1044'],
          status: 'community',
        },
        {
          name: 'Node75 / Node100',
          chip: 'NuPhy U1',
          adapter: 'nuphy-u1',
          ids: [
            '19F5:1030',
            '19F5:1031',
            '19F5:1034',
            '19F5:1035',
            '19F5:1032',
            '19F5:1033',
            '19F5:1037',
            '19F5:1036',
            '19F5:103B',
            '19F5:1038',
            '19F5:103C',
            '19F5:103A',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'NuPhy',
      model: 'Halo75',
      group: 'enthusiast',
      level: 'depends',
      adapters: ['qmk-via'],
      note: 'Halo75 V2 runs QMK/VIA: configurable through VIA. The original Halo75 uses NuPhy Console (closed).',
    },
    {
      brand: 'Lingbao',
      model: 'MK75',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['royuan', 'by-tech', 'qmk-via'],
      note: 'No public protocol documentation. Tri-mode boards like this usually speak ROYUAN, BY Tech or VIA, all of which OpenKey detects: connect it, and OpenKey configures it if it answers one of them; otherwise inspect it and send the diagnostic so it can be added.',
    },
    {
      brand: 'AULA',
      model: 'F75 Max',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `Uses AJAZZ’s Sonix protocol, unlike the plain F75: ${SONIX_FEATURES}, clock and the 128 × 128 screen. ANSI and German ISO. ${SONIX_CABLE}`,
      revisions: sonixRevisions('aula-f75-max', 'aula-f75-max-iso-de'),
      sources: [
        {
          repo: 'VitalyArt/Aula-F75-Max-Driver',
          license: 'MIT',
          covers: 'wired and 2.4 GHz endpoints and packets',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'F2088',
      group: 'bangladesh',
      level: 'vendor-only',
      adapters: [],
      note: 'Older AULA generation on different silicon (not the BY Tech platform); no open protocol documentation.',
    },
    {
      brand: 'AJAZZ',
      model: 'AKS075',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}, clock and the 128 × 128 screen (up to 255 frames). ${SONIX_CABLE}`,
      revisions: [
        ...sonixRevisions('ajazz-aks075'),
        {
          name: '2.4 GHz receiver',
          chip: 'Sonix',
          adapter: null,
          ids: ['0C45:FEFE'],
          status: 'research',
        },
      ],
      sources: [
        { repo: 'aar-rafi/aks075-linux', license: 'MIT', covers: 'screen image and GIF upload' },
      ],
    },
    {
      brand: 'Royal Kludge',
      model: 'M75',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['rk-classic', 'by-tech', 'qmk-via'],
      note: 'The wired M75 with RK’s newer software (258A:0163) is a BY Tech board: OpenKey identifies it (asked first) and reads its settings page; once you teach it the lighting layout with the keyboard’s shortcuts, lighting is configurable. Live per-key colour streaming (it fades after a second) is not offered. Some revisions use VIA.',
      revisions: [
        {
          name: 'classic RK software',
          chip: 'Sonix',
          adapter: 'rk-classic',
          ids: [],
          status: 'research',
        },
        {
          name: 'RK web software (BY Tech platform)',
          chip: 'SinoWealth',
          adapter: 'by-tech',
          ids: ['258A:0163'],
          status: 'read-only',
          tell: 'USB ID 258A:0163; teach OpenKey its lighting layout with the keyboard’s own shortcuts',
        },
        {
          name: 'VIA',
          chip: 'QMK firmware',
          adapter: 'qmk-via',
          ids: [],
          status: 'research',
          tell: 'Works in usevia.app',
        },
      ],
      sources: [{ repo: 'Lightning-13/rk-m75', license: 'MIT', covers: 'M75 RGB library' }],
    },
    {
      brand: 'Fantech',
      model: 'ATOM61 / MK211, MK614, MK914',
      group: 'bangladesh',
      level: 'vendor-only',
      adapters: [],
      note: 'No open protocol documentation for these Fantech models; OpenKey does not guess. Tester and inspection work.',
    },
    {
      brand: 'Havit',
      model: 'gaming keyboards',
      group: 'gaming',
      level: 'vendor-only',
      adapters: [],
      note: 'No open protocol documentation; models differ. Inspect and report a specific model.',
    },
    {
      brand: 'T-WOLF',
      model: 'T20',
      group: 'gaming',
      level: 'nothing-to-configure',
      adapters: [],
      note: 'Budget keyboard without configuration software; lighting is switched on the keyboard.',
    },
    {
      brand: 'Jedel',
      model: 'KL69',
      group: 'gaming',
      level: 'vendor-only',
      adapters: [],
      note: 'No open protocol documentation.',
    },
    {
      brand: 'Rapoo',
      model: 'V500 Pro',
      group: 'gaming',
      level: 'vendor-only',
      adapters: [],
      note: 'Rapoo’s own software only; no open protocol documentation.',
    },
    {
      brand: 'Dareu',
      model: 'EK815',
      group: 'gaming',
      level: 'depends',
      adapters: ['dareu-tg'],
      note: 'EK815 MAX (260D:0170) uses Dareu’s TG WebHID protocol: lighting effects, polling rate and sleep timer with read-back verification. Older EK815 mechanical revisions use Dareu’s desktop software.',
      revisions: [
        {
          name: 'EK815 MAX',
          chip: 'Dareu TG',
          adapter: 'dareu-tg',
          ids: ['260D:0170'],
          status: 'community',
        },
        {
          name: 'EK815 (classic)',
          chip: 'unknown',
          adapter: null,
          ids: [],
          status: 'research',
        },
      ],
    },
    {
      brand: 'Keychron',
      model: 'Q series (Q0–Q12, Q60, Q65, Q9 Plus …)',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: VIA_NOTE,
    },
    {
      brand: 'Keychron',
      model: 'V series (V1–V10)',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: VIA_NOTE,
    },
    {
      brand: 'Keychron',
      model: 'C1 / C2 / C3 Pro (incl. V2)',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA firmware: keymaps on every layer, macros and lighting. OpenKey downloads the layout from VIA with one click (or load the file).',
    },
    {
      brand: 'Keychron',
      model: 'S1',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA firmware: keymaps on every layer, macros and lighting. OpenKey downloads the layout from VIA with one click (or load the file).',
    },
    {
      brand: 'Akko',
      model: '5108, ACR87, Top40 (VIA editions)',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via', 'royuan'],
      note: 'The VIA-listed editions are configured through VIA. Most other Akko boards are ROYUAN and have entries of their own.',
    },
    {
      brand: 'MonsGeek',
      model: 'M1, M5, M6 (VIA editions)',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via', 'royuan'],
      note: 'VIA-listed editions through VIA; the ROYUAN boards have entries of their own.',
    },
    {
      brand: 'Glorious',
      model: 'GMMK Pro, GMMK V2 65/96, GMMK Numpad (VIA firmware)',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA firmware: keymaps on every layer, macros and lighting. OpenKey downloads the layout from VIA with one click (or load the file).',
    },
    {
      brand: 'Redragon',
      model: 'K667',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA-listed. This does not apply to other Redragon models such as the K552.',
    },
    {
      brand: 'MelGeek',
      model: 'Mach80, MJ61/63/64/65, MoJo68, MOJO75, Tegic, Z70 Ultra',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA firmware: keymaps on every layer, macros and lighting. OpenKey downloads the layout from VIA with one click (or load the file).',
    },
    {
      brand: 'IDOBAO',
      model: 'ID42, ID61, ID63, ID67, ID75, ID80 (v3, ISO), ID87 (v2), ID96',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA firmware: keymaps on every layer, macros and lighting. OpenKey downloads the layout from VIA with one click (or load the file).',
    },
    {
      brand: 'KPrepublic',
      model: 'BM40, BM60, BM68, BM80, BM980, JJ40, JJ50, XD75',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA firmware: keymaps on every layer, macros and lighting. OpenKey downloads the layout from VIA with one click (or load the file).',
    },
    {
      brand: 'KBDfans',
      model: 'KBD67, KBD75, KBD8X families',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'VIA firmware: keymaps on every layer, macros and lighting. OpenKey downloads the layout from VIA with one click (or load the file).',
    },
    // Research inventory (owner-supplied list, October 2026): found on GitHub, protocol not in OpenKey.
    {
      brand: 'AJAZZ',
      model: 'AKS068',
      group: 'asia',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'The wired and tri-mode/Pro AKS068 speak VIA, but their layout is not in VIA’s catalogue: load the community VIA file (xero/aks068-via, CC0) once in Keymap, then keymaps and lighting work.',
      sources: SRC_AKS068,
    },
    {
      brand: 'AJAZZ',
      model: 'AK680 / AK680 MAX',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['sonix-aa55', 'royuan'],
      note: `Magnetic 65% boards. The ones AJAZZ’s web driver opens: ${WEB_FEATURES}, ${WEB_MAGNETIC}. The ROYUAN AK680 MAX has lighting, per-key colours, key maps, macros and switch points too.`,
      revisions: [
        {
          name: 'AK680 V2',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ AK680 V2/),
          status: 'community',
        },
        {
          name: 'AK680 MAX',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ AK680 MAX/),
          status: 'community',
        },
      ],
      sources: SRC_AK680,
    },
    {
      brand: 'AJAZZ',
      model: 'AK992',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['evision-v2', 'semico-lighting'],
      note: 'Three-mode RGB (320F:50C2 cable, 320F:50C3 2.4 GHz receiver; EVision v2, experimental): 19 lighting effects, per-key RGB across all 99 keys, polling rate, NKRO, Win lock, arrow swap, battery, keymap and macros (wired lighting, per-key RGB, settings and battery owner-tested on hardware; writes stay behind the experimental switch). Wired single-colour AK992 (1A2C:9C00, SEMICO firmware): 19 built-in effects and the Fn-recorded preset, brightness and speed, sent at most once a second.',
      revisions: [
        {
          name: 'RGB (wired)',
          chip: 'EVision v2 (nRF52833 / Telink)',
          adapter: 'evision-v2',
          ids: ['320F:50C2'],
          status: 'community',
        },
        {
          name: 'RGB (2.4 GHz receiver)',
          chip: 'EVision v2 (Telink)',
          adapter: 'evision-v2',
          ids: ['320F:50C3'],
          status: 'community',
        },
        {
          name: 'wired, single colour',
          chip: 'SEMICO',
          adapter: 'semico-lighting',
          ids: ['1A2C:9C00'],
          status: 'community',
        },
      ],
      sources: SRC_AK992,
    },
    {
      brand: 'AJAZZ',
      model: 'AK870 / AK873 / AK966',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['sonix-aa55', 'sonix-feature', 'by-tech', 'semico-lighting', 'royuan'],
      note: `AK870MC: ${WEB_FEATURES}. AK870 V2, with or without a screen: ${SONIX_FEATURES}. AK870 V2 for the cable only (BY Tech): key maps, macros, lighting and per-key colours. AK870 with fixed mixed colours: effects, brightness and speed. Other AK870 MAX, AK873 and AK966 boards use Sonix, ROYUAN or SinoWealth chips: connect yours and OpenKey finds its family.`,
      revisions: [
        {
          name: 'AK870MC (web-driver USB)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/AK870MC/),
          status: 'community',
        },
        ...sonixRevisions('ajazz-ak870-v2', 'ajazz-ak870-v2-screen'),
        {
          name: 'AK870 V2, cable only',
          chip: 'SinoWealth',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
        },
        {
          name: 'AK870, cable only, fixed mixed colours',
          chip: 'SEMICO',
          adapter: 'semico-lighting',
          ids: ['1A2C:980A'],
          status: 'community',
        },
      ],
      sources: SRC_AK870,
    },
    {
      brand: 'AJAZZ',
      model: 'AK980 Pro / AK980 MAX / AK980 V2 Pro',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-aa55', 'royuan'],
      note: `96% boards. Opened by AJAZZ’s web driver: ${WEB_FEATURES}; the magnetic AK980 MAX also ${WEB_MAGNETIC}, and the Pro and V2 Pro a 240 × 135 screen. The ROYUAN AK980 MAX has lighting, per-key colours, key maps, macros and switch points.`,
      revisions: [
        {
          name: 'AK980 Pro (screen)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ AK980 PRO/),
          status: 'community',
        },
        {
          name: 'AK980 V2 Pro (screen)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ AK980 V2 PRO/),
          status: 'community',
        },
        {
          name: 'AK980 MAX (magnetic)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ AK980 MAX/),
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK980 V2',
      group: 'asia',
      level: 'depends',
      adapters: ['sonix-feature'],
      note: 'Speaks the same protocol as the AK820 MAX with a 240 × 135 screen: lighting, per-key colours, key maps on both layers, macros, settings, clock and screen, with its own 97-key map. Its USB name is not published, so choose “AK980 V2” on the device page after connecting.',
      revisions: [
        {
          name: 'USB cable',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['0C45:8009'],
          status: 'community',
          tell: '97 keys, knob, 240 × 135 screen; AJAZZ Windows driver',
        },
      ],
      sources: [
        {
          repo: 'donglover69/sonix-keyboard-studio',
          license: 'MIT',
          covers: 'AK980 V2 and AULA F108 Pro: model data and key layout',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK650 / AK650 Pro',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}, clock and the 128 × 128 screen (up to 192 frames). ${SONIX_CABLE}`,
      revisions: [
        {
          name: 'USB cable',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['05AC:024F'],
          status: 'community',
          tell: 'USB product string “AK650”',
        },
      ],
      sources: [
        { repo: 'Wint3rNight/ak650-linux', license: null, covers: 'lighting, clock and screen' },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK832 (white backlight)',
      group: 'asia',
      level: 'adapter',
      adapters: ['semico-lighting'],
      note: 'Over the cable (1A2C:7701, SEMICO firmware): 19 effects, brightness and speed. The keyboard cannot report its settings, so OpenKey shows what it wrote last. The 2.4 GHz receiver is not covered.',
      revisions: [
        {
          name: 'USB cable',
          chip: 'SEMICO',
          adapter: 'semico-lighting',
          ids: ['1A2C:7701'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK832 Pro',
      group: 'asia',
      level: 'depends',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}, clock and the 160 × 96 screen (up to 255 frames). Its USB name “Gaming Keyboard” is shared with other keyboards, so choose “AK832 Pro” on the device page after connecting. ${SONIX_CABLE}`,
      revisions: [
        {
          name: 'USB cable',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['05AC:024F'],
          status: 'community',
          tell: 'USB name “Gaming Keyboard”; uses Apple’s USB vendor ID, like many receivers',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'EA75 MAX',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}, clock and the upright 135 × 240 screen (up to 141 frames). ${SONIX_CABLE}`,
      revisions: sonixRevisions('aula-ea75-max'),
    },
    {
      brand: 'Epomaker',
      model: 'EA75',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}. No screen. ${SONIX_CABLE}`,
      revisions: sonixRevisions('epomaker-ea75'),
    },
    {
      brand: 'Epomaker',
      model: 'EK68',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}. American and British layout. ${SONIX_CABLE}`,
      revisions: sonixRevisions('epomaker-ek68', 'epomaker-ek68-iso'),
    },
    {
      brand: 'Epomaker',
      model: 'G84 Pro',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}, clock and the 320 × 170 screen (up to 75 frames). ${SONIX_CABLE}`,
      revisions: sonixRevisions('epomaker-g84-pro'),
    },
    {
      brand: 'Epomaker',
      model: 'HE75 Tri',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}. ${SONIX_CABLE}`,
      revisions: sonixRevisions('epomaker-he75-tri'),
    },
    {
      brand: 'Epomaker',
      model: 'TH99 / TH108',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}. The TH99 comes in American and German layout. ${SONIX_CABLE}`,
      revisions: sonixRevisions('epomaker-th99', 'epomaker-th99-iso-de', 'epomaker-th108'),
    },
    {
      brand: 'Feker',
      model: 'Alice60',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}. Each half and the number pad is a keyboard of its own: connect and set them one by one. ${SONIX_CABLE}`,
      revisions: sonixRevisions('feker-alice60-left', 'feker-alice60-right', 'feker-alice60-pad'),
    },
    {
      brand: 'Feker',
      model: 'Galaxy70 / Galaxy80 / Galaxy100',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}. ${SONIX_CABLE}`,
      revisions: sonixRevisions('feker-galaxy70', 'feker-galaxy80', 'feker-galaxy100'),
    },
    {
      brand: 'Infiverse',
      model: 'INFI75',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}, clock and the upright 135 × 240 screen (up to 141 frames). ${SONIX_CABLE}`,
      revisions: sonixRevisions('infiverse-infi75'),
    },
    {
      brand: 'Mechlands',
      model: 'Vibe75 / Vibe99',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}, clock and the screen: 128 × 128 on the Vibe75, upright 96 × 160 on the Vibe99. ${SONIX_CABLE}`,
      revisions: sonixRevisions('mechlands-vibe75', 'mechlands-vibe99'),
    },
    {
      brand: 'RECCAZR',
      model: 'KW75',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: `${SONIX_START}. ${SONIX_CABLE}`,
      revisions: sonixRevisions('reccazr-kw75'),
    },
    {
      brand: 'AJAZZ',
      model: 'MK87 / QS87',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-aa55'],
      note: `87-key boards of AJAZZ’s web driver: ${WEB_FEATURES}. The MK87 has a 240 × 135 screen; the magnetic QS87 also ${WEB_MAGNETIC}.`,
      revisions: [
        {
          name: 'MK87 (screen)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ MK87/),
          status: 'community',
        },
        {
          name: 'QS87 (magnetic)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/^AJAZZ QS87/),
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'ALUX75 Pro / ALUX68 / ALUX60',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-aa55', 'royuan'],
      note: `Magnetic aluminium boards. ALUX75 Pro: ${WEB_FEATURES}, ${WEB_MAGNETIC}. The ALUX60 and ALUX68 are ROYUAN boards: lighting, per-key colours, key maps, macros and switch points.`,
      revisions: [
        {
          name: 'ALUX75 Pro',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/ALUX75/),
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK029 / AK029 Ultra / AK039 / SK98',
      group: 'asia',
      level: 'adapter',
      adapters: ['sonix-aa55'],
      note: `Boards of AJAZZ’s web driver: ${WEB_FEATURES}. The magnetic AK029 and AK039 also ${WEB_MAGNETIC}. The SK98 has mechanical switches and a wheel.`,
      revisions: [
        {
          name: 'AK029 / AK029 Ultra (magnetic)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/AK029/),
          status: 'community',
        },
        {
          name: 'AK039 (magnetic)',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/AK039/),
          status: 'community',
        },
        {
          name: 'SK98',
          chip: WEB_CHIP,
          adapter: 'sonix-aa55',
          ids: webIds(/SK98/),
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AC081 / AK40S',
      group: 'asia',
      level: 'adapter',
      adapters: ['royuan'],
      note: 'ROYUAN boards that ROYUAN’s own app does not list: lighting effects and key maps over USB, with the keys labelled by what they type.',
      revisions: [
        {
          name: 'wired',
          chip: 'ROYUAN',
          adapter: 'royuan',
          ids: ['0461:4002', '0461:4003'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK35i V3 MAX',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['sonix-feature'],
      note: 'Uses the AJAZZ Windows-driver protocol (0C45:8009) but reports the generic name “USB KEYBOARD”, so OpenKey asks before the handshake. Then choose the 240 × 135 screen size in the screen studio (it holds 141 frames). The back switch must be on USB.',
      revisions: [
        {
          name: 'USB (switch on USB)',
          chip: 'Sonix (SN32F290)',
          adapter: 'sonix-feature',
          ids: [],
          status: 'community',
          tell: 'Product string “USB KEYBOARD”, manufacturer “SONiX”',
        },
      ],
      sources: SRC_AK35,
    },
    {
      brand: 'AJAZZ',
      model: 'AK35i V4 (ISO)',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['sonix-feature'],
      note: 'Also reports the generic name “USB KEYBOARD” (0C45:8009), so name the model on the device page: OpenKey then uses its 105-key German layout and sends global and per-key lighting exactly as the vendor software does. Keymap, macros, settings, clock and screen stay blocked until they are captured too.',
      revisions: [
        {
          name: 'USB cable',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: [],
          status: 'community',
          tell: 'Product string “USB KEYBOARD”, bcdDevice 1.09, 105 keys',
        },
      ],
      sources: SRC_AK35_V4,
    },
    {
      brand: 'AJAZZ',
      model: 'AK33',
      group: 'bangladesh',
      level: 'depends',
      adapters: [],
      note: 'An old community utility (2019, GPL-3.0) documents the AK33 RGB, but its USB identity and descriptors are not published, so OpenKey cannot tell it apart safely yet: connect it and send the diagnostic. The single-colour AK33 has nothing to configure.',
      sources: SRC_AK33,
    },
    {
      brand: 'AULA',
      model: 'F87',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['by-tech'],
      note: 'Wired F87 (258A:010C, model code …00 8F, BY Tech): key maps on the normal and Fn layers, macros, lighting with exact colours, per-key colours, sleep and Win lock.',
      sources: SRC_F87,
    },
    {
      brand: 'AULA',
      model: 'F108',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['by-tech'],
      note: 'The F108 without a screen, over the cable (258A:010C, BY Tech): key maps on the normal and Fn layers, macros, lighting with exact colours, per-key colours, sleep and Win lock. The F108 Pro and the F108 V2 are different boards with their own entries.',
    },
    {
      brand: 'AULA',
      model: 'WIN 60 SE',
      group: 'asia',
      level: 'adapter',
      adapters: ['photonlink'],
      note: 'AULA’s A HUB protocol (38A6:291A), over the cable: key maps on the normal layer and the Fn layers, macros, dynamic keystroke, tap or hold, on/off keys, key pairs (SOCD), lighting with two colours, per-key colours, actuation, Rapid Trigger, dead zones, polling rate, sleep and Win lock. The keyboard cannot report single key colours. The WIN60 V2 and WIN60 V2 SE (291B, 2920) use the same protocol but are not offered yet, because their factory key table is not known.',
      revisions: [
        {
          name: 'wired',
          chip: 'PhotonLink (magnetic switches)',
          adapter: 'photonlink',
          ids: ['38A6:291A'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Glorious',
      model: 'GMMK Pro, GMMK 2, GMMK Numpad (Glorious CORE firmware)',
      group: 'gaming',
      level: 'adapter',
      adapters: ['glorious'],
      note: 'With the original firmware, over the cable: key maps on three layers with shortcuts, media and mouse keys, 10 macros (not on the Numpad) and the polling rate. The keyboard cannot report its settings, so OpenKey shows what it last sent, and the first save replaces the whole layer that Glorious CORE stored on profile 1. Nobody has tried these commands on a real keyboard yet; they were read from Glorious CORE. Simulator-tested by OpenKey. Lighting stays in Glorious CORE. Keyboards with QMK or VIA firmware are recognised as VIA.',
      revisions: [
        {
          name: 'GMMK Pro',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['320F:5044', '320F:5046', '320F:5092', '320F:5093'],
          status: 'community',
        },
        {
          name: 'GMMK 2',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['320F:5045', '320F:504A', '320F:504B', '320F:505A'],
          status: 'community',
        },
        {
          name: 'GMMK Numpad',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['320F:5088'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Glorious',
      model: 'GMMK 3, GMMK 3 Pro, GMMK 3 Pro Wireless',
      group: 'gaming',
      level: 'adapter',
      adapters: ['glorious'],
      note: 'The versions with ordinary switches, over the cable: key maps on three layers with shortcuts, media and mouse keys, and 10 macros. The keyboard cannot report its settings, so OpenKey shows what it last sent, and the first save replaces the whole layer that Glorious CORE stored on profile 1. Nobody has tried these commands on a real keyboard yet; they were read from Glorious CORE. Simulator-tested by OpenKey. Lighting stays in Glorious CORE.',
      revisions: [
        {
          name: 'GMMK 3',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['342D:E3C8', '342D:E3D1', '342D:E3C9', '342D:E3D2', '342D:E3CA', '342D:E3D3'],
          status: 'community',
        },
        {
          name: 'GMMK 3 Pro',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['342D:E3C5', '342D:E3CE', '342D:E3C6', '342D:E3CF', '342D:E3C7', '342D:E3D0'],
          status: 'community',
        },
        {
          name: 'GMMK 3 Pro Wireless',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['342D:E3CB', '342D:E3D4', '342D:E3CC', '342D:E3D5', '342D:E3CD', '342D:E3D6'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Glorious',
      model: 'GMBK 75%, GMMK Eternal 96%',
      group: 'gaming',
      level: 'adapter',
      adapters: ['glorious'],
      note: 'Over the cable: key maps on three layers. The Eternal also takes the polling rate, the debounce time and the light timeout, and gets only the keys you change. The keyboard cannot report its settings, so OpenKey shows what it last sent, and the first save replaces the whole layer that Glorious CORE stored on profile 1. Nobody has tried these commands on a real keyboard yet; they were read from Glorious CORE. Simulator-tested by OpenKey. Lighting stays in Glorious CORE.',
      revisions: [
        {
          name: 'GMBK 75%',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['3794:B000', '3794:B001'],
          status: 'community',
        },
        {
          name: 'GMMK Eternal 96%',
          chip: 'unknown',
          adapter: 'glorious',
          ids: ['3794:B010', '3794:B011'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'SDINNOVATION',
      model: 'HCY-K006, K009, SD014-K007, SD-K4 macro pads',
      group: 'asia',
      level: 'adapter',
      adapters: ['sdcx-keypad'],
      note: 'Small RGB macro pads sold without a brand on AliExpress, Amazon and Temu: 6 keys and a knob (HCY-K006), 9 keys and two knobs (K009), 12 keys and two knobs (SD014-K007), or 4 keys (SD-K4, case marked HCY-004). Over the cable: key maps for every key and knob on all layers, 16 macros, lighting effects, a colour for each key and the sleep time. Everything is read back. Another project tested the commands on these four pads; simulator-tested by OpenKey. Other SDCX pads have other USB numbers and are not included yet.',
      revisions: [
        {
          name: 'HCY-K006',
          chip: 'SDCX 951',
          adapter: 'sdcx-keypad',
          ids: ['0816:246F'],
          status: 'community',
        },
        {
          name: 'K009',
          chip: 'SDCX 951',
          adapter: 'sdcx-keypad',
          ids: ['0816:2471'],
          status: 'community',
        },
        {
          name: 'SD014-K007',
          chip: 'SDCX 951',
          adapter: 'sdcx-keypad',
          ids: ['0816:2473'],
          status: 'community',
        },
        {
          name: 'SD-K4',
          chip: 'SDCX 9800',
          adapter: 'sdcx-keypad',
          ids: ['7DFA:DCFD'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'G-LRA',
      model: 'k6_n1 macro pad',
      group: 'asia',
      level: 'adapter',
      adapters: ['sdcx-keypad'],
      note: '6 keys and a knob, in the same case as the HCY-K006 but with another chip and 12 lighting effects. Over the cable: key maps for every key and knob on all layers, 16 macros, lighting effects, a colour for each key and the sleep time. Everything is read back. The layout comes from the maker’s own file, and nobody has tried it on this pad yet: check which way the knob turns. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'USB cable',
          chip: 'SDCX 9520',
          adapter: 'sdcx-keypad',
          ids: ['36AE:246F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'be quiet!',
      model: 'Light Mount',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['bequiet'],
      note: 'Lighting over the cable: a colour for each key, the light strips and the knob, and one solid colour with brightness that the keyboard keeps. Colours for single lights are gone after unplugging. The commands were tested by another project on a Light Mount with firmware 02 00 01 01 00 00 03 02; OpenKey writes to that version only. Key maps and macros stay in IO Center. Choose ISO French or ANSI US. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'USB cable',
          chip: 'unknown',
          adapter: 'bequiet',
          ids: ['373F:0002'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Glorious',
      model: 'GMMK 3 HE, GMMK 3 Pro HE',
      group: 'gaming',
      level: 'depends',
      adapters: ['royuan'],
      note: 'These magnetic keyboards use the same kind of commands as ROYUAN keyboards. Connect the cable and let OpenKey identify the keyboard: if it answers as a ROYUAN board, you get key maps, macros, lighting and switch settings. If it does not answer, nothing is written; please send the diagnostics so we can add it. Not tested on a real GMMK 3 HE yet.',
      revisions: [
        {
          name: 'USB cable (wired and wireless models)',
          chip: 'ROYUAN-type (magnetic)',
          adapter: 'royuan',
          ids: [
            '342D:E3D7',
            '342D:E3D8',
            '342D:E3D9',
            '342D:E3DA',
            '342D:E3DB',
            '342D:E3DC',
            '342D:E3DD',
            '342D:E3DE',
            '342D:E3DF',
            '342D:E3EC',
            '342D:E3ED',
            '342D:E3EE',
            '342D:E3EF',
            '342D:E3F0',
            '342D:E3F1',
            '342D:E3F2',
            '342D:E3F3',
            '342D:E3F4',
            '3794:B300',
            '3794:B301',
            '3794:B302',
            '3794:B303',
            '3794:B304',
            '3794:B305',
            '3794:B306',
            '3794:B307',
            '3794:B308',
            '3794:B310',
            '3794:B311',
            '3794:B312',
            '3794:B313',
            '3794:B315',
            '3794:B317',
            '3794:B319',
            '3794:B31A',
            '3794:B31B',
            '3794:B320',
            '3794:B321',
            '3794:B322',
            '3794:B323',
            '3794:B324',
            '3794:B325',
            '3794:B326',
            '3794:B327',
            '3794:B328',
            '3794:B330',
            '3794:B331',
            '3794:B332',
            '3794:B333',
            '3794:B335',
            '3794:B337',
            '3794:B339',
            '3794:B33A',
            '3794:B33B',
          ],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'HERO 68 HE, HERO 68 XS',
      group: 'gaming',
      level: 'adapter',
      adapters: ['by-tech-v3'],
      note: 'Magnetic keyboard over the cable: actuation and Rapid Trigger for each key, key maps on three layers, macros, 19 lighting effects, a colour for each key and for the side light, polling rate from 125 to 8000 Hz, Win key lock. Everything but macros is read back. The keyboard leaves USB for a moment when you change the polling rate. The 2.4 GHz receiver does not work with OpenKey yet, and dead zones and advanced keys stay in AULA’s web page. Another project tested these commands on a real HERO 68; simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'USB cable',
          chip: 'BY Tech v3 (ARM32 HE)',
          adapter: 'by-tech-v3',
          ids: ['372E:103E'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Lofree',
      model: 'Flow Lite 84',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['lofree-flow-lite'],
      note: 'Over the cable, with firmware v1.66: separate key maps for Windows and Mac with their Fn layers, shortcuts and macros on any key, nine effects of the white backlight, polling rate, Fn lock and backlight timeout. Every change is read back. The keyboard shares its USB number with many others, so OpenKey asks before it identifies it. Other firmware versions, Bluetooth and the receiver do not work yet. Another project tested these commands on a real Flow Lite 84; simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'USB cable, firmware v1.66',
          chip: 'Compx',
          adapter: 'lofree-flow-lite',
          ids: ['05AC:024F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Arbiter Studio',
      model: 'Polar 65, Polar 65+, Polar 65 PRO, Polar 75 PRO, Nimbus 65',
      group: 'gaming',
      level: 'adapter',
      adapters: ['arbiter'],
      note: 'Magnetic keyboards over the cable: key map (two layers on the PRO and + models), actuation and Rapid Trigger distance for each key, and sixteen lighting effects with brightness and speed. Every change is read back. Rapid Trigger has one distance for both directions and cannot be switched off. SuperTap and the lighting colours stay in Arbiter’s web app. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'Polar 65',
          chip: 'Arbiter',
          adapter: 'arbiter',
          ids: ['1A81:2072', '1A81:208E', '371C:A005'],
          status: 'community',
        },
        {
          name: 'Polar 65 (ISO)',
          chip: 'Arbiter',
          adapter: 'arbiter',
          ids: ['371C:A006'],
          status: 'community',
        },
        {
          name: 'Nimbus 65',
          chip: 'Arbiter',
          adapter: 'arbiter',
          ids: ['1A81:2077'],
          status: 'community',
        },
        {
          name: 'Polar 65 PRO',
          chip: 'Arbiter',
          adapter: 'arbiter',
          ids: ['371C:A003'],
          status: 'community',
        },
        {
          name: 'Polar 65+',
          chip: 'Arbiter',
          adapter: 'arbiter',
          ids: ['371C:A009'],
          status: 'community',
        },
        {
          name: 'Polar 75 PRO',
          chip: 'Arbiter',
          adapter: 'arbiter',
          ids: ['371C:A001'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'NiZ',
      model: 'Atom66, Atom68, Micro82, Micro84',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['niz'],
      note: 'Electro-capacitive keyboards over the cable: key maps of the normal, right Fn and left Fn layers with key combinations, a macro on any key, press counters, and a colour for each key on the RGB versions. Every change is read back. Each edit rewrites the whole key map, so make a backup first. Another project used the same commands on a real Atom66; nobody has tried the other models. Actuation and calibration stay in NiZ’s program. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'Atom66',
          chip: 'NiZ EC firmware',
          adapter: 'niz',
          ids: ['0483:502A', '0483:512A', '0483:522A', '0483:542A'],
          status: 'community',
        },
        {
          name: 'Atom68',
          chip: 'NiZ EC firmware',
          adapter: 'niz',
          ids: ['0483:5032', '0483:5132', '0483:5232', '0483:5332'],
          status: 'community',
        },
        {
          name: 'Micro82',
          chip: 'NiZ EC firmware',
          adapter: 'niz',
          ids: ['0483:502F', '0483:512F', '0483:522F', '0483:532F'],
          status: 'community',
        },
        {
          name: 'Micro84',
          chip: 'NiZ EC firmware',
          adapter: 'niz',
          ids: ['0483:5029', '0483:5129', '0483:5229'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'NZXT',
      model: 'Function, Function TKL, Function MiniTKL',
      group: 'gaming',
      level: 'adapter',
      adapters: ['nzxt-function'],
      note: 'A colour for each of the eight or ten zones from left to right, or one colour for all. The keyboard cannot report its colours, so OpenKey shows what it sent last; unplug the keyboard to get its own effect back. Quit NZXT CAM first. Key maps and macros stay in CAM. The Function 2 is another keyboard and does not work yet. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'Function',
          chip: 'NZXT',
          adapter: 'nzxt-function',
          ids: ['1E71:2103', '1E71:2106'],
          status: 'community',
        },
        {
          name: 'Function TKL',
          chip: 'NZXT',
          adapter: 'nzxt-function',
          ids: ['1E71:2104'],
          status: 'community',
        },
        {
          name: 'Function TKL (ISO)',
          chip: 'NZXT',
          adapter: 'nzxt-function',
          ids: ['1E71:2107'],
          status: 'community',
        },
        {
          name: 'Function MiniTKL',
          chip: 'NZXT',
          adapter: 'nzxt-function',
          ids: ['1E71:2105', '1E71:2108'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Obinslab',
      model: 'Anne Pro 2',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['annepro2'],
      note: 'With the stock firmware, over the cable: a colour for each key, or one colour for all. The keyboard cannot report its colours, so OpenKey shows what it sent last; unplug the keyboard to get its own effect back. Quit ObinsKit first. Key maps and macros stay in ObinsKit. With a QMK build that has VIA, the VIA pages of OpenKey work instead. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'stock firmware',
          chip: 'Obins',
          adapter: 'annepro2',
          ids: ['04D9:8008', '04D9:A292', '04D9:A293', '3311:A297'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AK680 V3',
      group: 'asia',
      level: 'adapter',
      adapters: ['xsyd'],
      note: 'The magnetic AK680 V3 over the cable (1CA6:5407): key maps on four layers with key combinations, media and mouse keys, macros, dynamic keystroke, tap or hold, on/off keys, key pairs (SOCD), 19 lighting effects, per-key colours, actuation, Rapid Trigger, dead zones and polling rate, all read back after a change. OpenKey draws the keys where the keyboard says they are. Boards that report six modes for Decorative1 have separate side lighting controls under Light zones. The same driver opens other keyboards that use the maker’s web page hub.xsyd.top, by the name they give over USB. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'magnetic, wired',
          chip: 'XSYD Hub',
          adapter: 'xsyd',
          ids: ['1CA6:5407'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Chilkey',
      model: 'Slice75 HE',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['sparklink'],
      note: 'Over the cable: key maps on four layers with media, mouse, tap or hold and on/off keys, 20 lighting effects, per-key colours, actuation and Rapid Trigger from 0.10 to 4.00 mm for each key, dead zones, polling rate up to 8000 Hz and the four profiles, all read back after a change. Macros, dynamic keystroke and key pairs stay in Chilkey’s own page. Other keyboards use the same USB numbers, so OpenKey opens it only when the keyboard answers with the layout of the Slice75. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'Slice75 HE',
          chip: 'SparkLink KB2',
          adapter: 'sparklink',
          ids: ['1CA3:0701', '1CA3:0703', '1CA3:0D01', '1CA5:0701'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Razer',
      model: 'Huntsman V3 Pro, V3 Pro Mini, V3 Pro 8KHz, V3 Pro TKL 8KHz',
      group: 'gaming',
      level: 'adapter',
      adapters: ['razer-chroma'],
      note: 'Lighting effects, brightness and a colour for each key by its name, and the switches: actuation from 0.1 to 4.0 mm and Rapid Trigger for each key, and one Snap Tap pair. The switch settings last until you unplug the keyboard; the profiles that Synapse saved in it are never touched. Actuation is read back, Rapid Trigger and Snap Tap cannot be. Quit Synapse first. Key maps and macros stay in Synapse. Simulator-tested by OpenKey; other tools use the same commands on a real V3 Pro and V3 Pro TKL 8KHz.',
      revisions: [
        {
          name: 'Huntsman V3 Pro',
          chip: 'Razer Chroma',
          adapter: 'razer-chroma',
          ids: ['1532:02A6', '1532:02CF'],
          status: 'community',
        },
        {
          name: 'V3 Pro TKL 8KHz',
          chip: 'Razer Chroma',
          adapter: 'razer-chroma',
          ids: ['1532:02D0'],
          status: 'community',
        },
        {
          name: 'V3 Pro Mini',
          chip: 'Razer Chroma',
          adapter: 'razer-chroma',
          ids: ['1532:02B0'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Skyloong',
      model: 'GK61, GK64, GK68, GK73, GK84, GK87, GK96, GK98, GK108',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['gk6x'],
      note: 'Every keyboard made for the GK6X program, over the cable: a key map for the base layer and three more, Fn keys for those three, two macros and a colour for each key. The keyboard tells its model, and OpenKey knows 283 of them, with the X and XS versions with optical switches. It confirms a change but cannot be asked what it holds, so the first change of a layer replaces what the GK6X program stored there. Sold as Skyloong, HK Gaming, Epomaker and others. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'GK series',
          chip: 'GK6X keyboard firmware',
          adapter: 'gk6x',
          ids: ['1EA7:0907'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Skyloong',
      model: 'SK61, SK64, SK66, SK68, SK70, SK71, SK73, SK84, SK87, SK96',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['gk6x'],
      note: 'The SK keyboards, S and X versions included, for the GK6X program, over the cable: key maps on four layers, two macros and a colour for each key. The keyboard confirms a change but cannot be asked what it holds. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'SK series',
          chip: 'GK6X keyboard firmware',
          adapter: 'gk6x',
          ids: ['1EA7:0907'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Dierya',
      model: 'DK61, DK66',
      group: 'asia',
      level: 'adapter',
      adapters: ['gk6x'],
      note: 'The 60 % and 65 % keyboards for the GK6X program, over the cable: key maps on four layers, two macros and a colour for each key. OpenKey recognises them by the model number the keyboard gives; one of another make with the same name needs its own program. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'DK61, DK66',
          chip: 'GK6X keyboard firmware',
          adapter: 'gk6x',
          ids: ['1EA7:0907'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Zuoya',
      model: 'HE30 (also Epomaker HE30)',
      group: 'gaming',
      level: 'adapter',
      adapters: ['raven68'],
      note: 'The small keyboard for one hand, with magnetic switches, over the cable: key maps on four layers, 32 macros, dynamic keystroke, tap or hold, on/off keys, lighting, per-key colours, actuation, Rapid Trigger and polling rate, read back after every change. It keeps three profiles; OpenKey changes the one that is active, and you switch with Fn + Q, W or E. Another project tried the same commands on a real Zuoya HE30. The Epomaker HE30 speaks the same protocol, but nobody has tried it. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'Zuoya HE30',
          chip: 'magnetic switches',
          adapter: 'raven68',
          ids: ['19F5:FD50'],
          status: 'community',
        },
        {
          name: 'Epomaker HE30',
          chip: 'magnetic switches',
          adapter: 'raven68',
          ids: ['19F5:FB27', '19F5:FB4C'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'MCHOSE',
      model: 'Ace 60 / Ace 68 / Ace 75 / Jet 75 / Mix 87 / G75 V2 / K99 V3',
      group: 'asia',
      level: 'adapter',
      adapters: ['mchose'],
      note: 'The M HUB protocol, over the cable: key maps, actuation, Rapid Trigger and a colour for each key, read back after every change. OpenKey finds each key in the factory key list that the keyboard itself holds; if the keys do not fit the picture, it only shows information. Another project tried the commands on a real Jet 75 II. The other models come from the maker’s own model list and nobody has tried them yet, so please report how yours does. Simulator-tested by OpenKey. Lighting effects, macros and the polling rate stay in M HUB, and the 2.4 GHz receiver is not supported.',
      revisions: [
        {
          name: 'Ace 60',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2101'],
          status: 'community',
        },
        {
          name: 'Ace 60 Pro',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2103'],
          status: 'community',
        },
        {
          name: 'Ace 60 Pro Nordic',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:3002'],
          status: 'community',
        },
        {
          name: 'Ace 60X (Esports)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2112'],
          status: 'community',
        },
        {
          name: 'Ace 60X',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2126'],
          status: 'community',
        },
        {
          name: 'Ace 68',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2114'],
          status: 'community',
        },
        {
          name: 'Ace 68 Pro',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2116'],
          status: 'community',
        },
        {
          name: 'Ace 68 (Super)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:3003'],
          status: 'community',
        },
        {
          name: 'Ace 68 Air (Esports)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2120'],
          status: 'community',
        },
        {
          name: 'Ace 68 Air 2',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:300A'],
          status: 'community',
        },
        {
          name: 'Ace 68 GT',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:3007'],
          status: 'community',
        },
        {
          name: 'Ace 68 Turbo (16K)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:3026'],
          status: 'community',
        },
        {
          name: 'Ace 68 Turbo (8K)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:3028'],
          status: 'community',
        },
        {
          name: 'Ace 75',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:303C'],
          status: 'community',
        },
        {
          name: 'G75 V2 (8K)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:2021'],
          status: 'community',
        },
        {
          name: 'G87 V2 (8K)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:2015'],
          status: 'community',
        },
        {
          name: 'Jet 75',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2118'],
          status: 'community',
        },
        {
          name: 'Jet 75 (Esports)',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:211A'],
          status: 'community',
        },
        {
          name: 'K87S',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:200E'],
          status: 'community',
        },
        {
          name: 'K99 V3',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['3837:2020'],
          status: 'community',
        },
        {
          name: 'Mix 87',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:2122'],
          status: 'community',
        },
        {
          name: 'ZERO 75X',
          chip: 'magnetic switches',
          adapter: 'mchose',
          ids: ['41E4:211C'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Kreo',
      model: 'Hive 75',
      group: 'asia',
      level: 'adapter',
      adapters: ['evision-v2'],
      note: 'Over the cable: 19 lighting effects with brightness, speed and direction, and a colour for each key, read back after every change. Another project uses the same commands on a real Hive 75. Simulator-tested by OpenKey. It has the same USB number as the Zuoya GMK87, so OpenKey tells them apart by the name “Kreo”. Key maps and macros are not public.',
      revisions: [
        {
          name: 'wired',
          chip: 'EVision',
          adapter: 'evision-v2',
          ids: ['320F:5055'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Everglide',
      model: 'AE64 Max / AE64 Pro',
      group: 'asia',
      level: 'adapter',
      adapters: ['wuque'],
      note: 'Magnetic switches, over the cable: key maps on four layers, actuation, Rapid Trigger distances, dead zones, and the lighting effect with brightness and speed, read back after every change. Another project uses the same commands on both real keyboards. Simulator-tested by OpenKey. Macros, colours and the edge strip stay in AEcontrol.',
      revisions: [
        {
          name: 'AE64 Max',
          chip: 'magnetic switches',
          adapter: 'wuque',
          ids: ['1CA6:300D'],
          status: 'community',
        },
        {
          name: 'AE64 Pro',
          chip: 'magnetic switches',
          adapter: 'wuque',
          ids: ['1CA6:300A'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Wuque Studio',
      model: 'BABAO60 HE / BABAO80 HE / ZOOM TIGA HE',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['wuque'],
      note: 'Magnetic switches, over the cable. BABAO60 HE: key maps on four layers, actuation, Rapid Trigger distances, dead zones, polling rate, and brightness and speed of the current effect; the answers of a real one are known. BABAO80 HE and ZOOM TIGA HE: the same settings are shown, not changed, until their board numbers are known. Simulator-tested.',
      revisions: [
        {
          name: 'BABAO60 HE',
          chip: 'magnetic switches',
          adapter: 'wuque',
          ids: ['1CA6:1B10'],
          status: 'community',
        },
        {
          name: 'BABAO80 HE',
          chip: 'magnetic switches',
          adapter: 'wuque',
          ids: ['36B5:75D4'],
          status: 'community',
        },
        {
          name: 'ZOOM TIGA HE',
          chip: 'magnetic switches',
          adapter: 'wuque',
          ids: ['1CA6:1B09'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'SteelSeries',
      model: 'Apex Pro Mini',
      group: 'gaming',
      level: 'adapter',
      adapters: ['steelseries-apex'],
      note: 'Per-key and solid colours. On the wired Mini also the actuation point and one Rapid Trigger distance for each key: OpenKey reads the first profile, writes it back with your change, compares it and puts the old one back if that fails, so keep the cable plugged in. Another project did this on a real keyboard. Simulator-tested by OpenKey. Rapid Trigger with two different distances and macros stay in SteelSeries GG.',
      revisions: [
        {
          name: 'wired',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex',
          ids: ['1038:161E'],
          status: 'community',
        },
        {
          name: 'wireless model on its cable',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex',
          ids: ['1038:1626'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'G-COME',
      model: 'Raven68 HE / Raven61 HE / ABT68',
      group: 'asia',
      level: 'adapter',
      adapters: ['raven68'],
      note: 'Magnetic switches, over the cable: key maps on four layers, macros, dynamic keystroke, tap or hold, on/off keys, key pairs (SOCD), lighting, per-key colours, actuation, Rapid Trigger and polling rate, read back after every change. Another project tried the same commands on a real Raven68 HE. The Raven61 HE and the ABT68 use the same maker’s driver, but nobody has tried them. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'Raven68 HE',
          chip: 'magnetic switches',
          adapter: 'raven68',
          ids: ['19F5:FE20'],
          status: 'community',
        },
        {
          name: 'Raven61 HE',
          chip: 'magnetic switches',
          adapter: 'raven68',
          ids: ['19F5:FED0'],
          status: 'community',
        },
        {
          name: 'ABT68',
          chip: 'magnetic switches',
          adapter: 'raven68',
          ids: ['19F5:FEB1'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Realforce',
      model: 'RC1',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['topre'],
      note: 'Over the cable, OpenKey shows the model and firmware. Its keys cannot be shown or changed yet because the key grid is not known; use REALFORCE CONNECT for that. Simulator-tested.',
      revisions: [
        {
          name: 'Japanese and US layout',
          chip: 'Topre',
          adapter: 'topre',
          ids: ['0853:031A', '0853:031B'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Redragon',
      model: 'K617, K614, K618, K530 Pro, K633, K641, K652 Pro, KS82-B',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['sinowealth-pages'],
      note: 'Boards with the USB number 258A:0049, over the cable: 21 lighting effects with brightness, speed and exact colours, read back after each change. They cannot say which model they are, so choose the picture of yours for colours on single keys (K617 or KS82-B so far). Key maps and macros of these boards are not known. Another project used the same commands on a real K617; the other names are from its list. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'SinoWealth (pages)',
          chip: 'SinoWealth 8051',
          adapter: 'sinowealth-pages',
          ids: ['258A:0049'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Machenike',
      model: 'K500-B94',
      group: 'asia',
      level: 'adapter',
      adapters: ['sinowealth-pages'],
      note: 'Over the cable: live colours for the whole keyboard and for single keys, while OpenKey is open. The keyboard stores nothing and cannot report its colours. Other projects used the same report on a real K500-B94. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: 'SinoWealth (live)',
          chip: 'SinoWealth 8051',
          adapter: 'sinowealth-pages',
          ids: ['258A:0049'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HHKB',
      model: 'Studio',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['hhkb-studio'],
      note: 'US layout, over the cable: key maps on all four layers of each of the four profiles, read back after every change. The Japanese model is recognised, but its keys cannot be changed yet because its key grid is not known. The keyboard has no lights. Simulator-tested.',
      revisions: [
        {
          name: 'US layout',
          chip: 'PFU',
          adapter: 'hhkb-studio',
          ids: ['04FE:0016'],
          status: 'community',
        },
        {
          name: 'Japanese layout',
          chip: 'PFU',
          adapter: 'hhkb-studio',
          ids: ['04FE:0015'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Kreo',
      model: 'Swarm',
      group: 'asia',
      level: 'adapter',
      adapters: ['by-tech'],
      note: 'On the cable (258A:010C), the platform of the AULA F75: OpenKey recognises the key picture from the keys the keyboard holds, then offers key maps, macros and per-key colours. Lighting effects need one step first: Lighting → Teach OpenKey. Simulator-tested.',
      revisions: [
        {
          name: 'wired',
          chip: 'BY Tech (SinoWealth)',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Kreo',
      model: 'Hive 65',
      group: 'asia',
      level: 'adapter',
      adapters: ['by-tech'],
      note: 'On the cable (258A:010C), the platform of the AULA F75. OpenKey shows its keys. Lighting works after Lighting → Teach OpenKey; changing keys is not offered, because nobody has shown how this model stores them. Simulator-tested.',
      revisions: [
        {
          name: 'wired',
          chip: 'BY Tech (SinoWealth)',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'LEOBOG',
      model: 'Hi75C Pro',
      group: 'asia',
      level: 'adapter',
      adapters: ['by-tech'],
      note: 'On the cable (258A:010C), the platform of the AULA F75: key maps, macros and per-key colours once OpenKey has recognised the key picture. Lighting effects need Lighting → Teach OpenKey. Simulator-tested.',
      revisions: [
        {
          name: 'wired',
          chip: 'BY Tech (SinoWealth)',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Redragon',
      model: 'K686 Eisa Pro',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['aula-receiver', 'by-tech'],
      note: 'Through its 2.4 GHz receiver: 17 lighting effects and a steady colour, brightness, speed and seven preset colours, read back after every change. Another project proved the same steps on a real K686. On the cable OpenKey only reads the keyboard: a real one did not keep a change of its lighting there and had to be unplugged. Simulator-tested by OpenKey.',
      revisions: [
        {
          name: '2.4 GHz receiver',
          chip: 'BY Tech receiver',
          adapter: 'aula-receiver',
          ids: ['3554:FA09'],
          status: 'community',
        },
        {
          name: 'wired',
          chip: 'BY Tech (SinoWealth)',
          adapter: 'by-tech',
          ids: ['258A:010C'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'MCHOSE',
      model: 'Ace 68 Air III / Ace 68 V2 III / Mix 87 III',
      group: 'asia',
      level: 'adapter',
      adapters: ['mchose'],
      note: 'MCHOSE’s M HUB protocol, over the cable: key maps, macros, dynamic keystroke, tap or hold, on/off keys, key pairs (SOCD), lighting, per-key colours, actuation, Rapid Trigger, polling rate and the keyboard’s profiles. The facts come from a project that tried them on these keyboards; OpenKey’s own adapter has only been tested with a simulator, so writing stays behind the experimental switch.',
      revisions: [
        {
          name: 'Ace 68 Air III',
          chip: 'GL8KH-PRO',
          adapter: 'mchose',
          ids: ['41E4:2132'],
          status: 'community',
        },
        {
          name: 'Ace 68 V2 III',
          chip: 'GL8KH-PRO',
          adapter: 'mchose',
          ids: ['3837:3024'],
          status: 'community',
        },
        {
          name: 'Mix 87 III',
          chip: 'GL8KH-PRO',
          adapter: 'mchose',
          ids: ['3837:300D'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Redragon',
      model: 'K721WRB',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['m484'],
      note: 'Magnetic switches, over the cable: actuation and Rapid Trigger per key, lighting effects, polling rate and, with your confirmation, a whole new key map. The keyboard cannot report its key map or macros, so OpenKey keeps a copy on your computer. Only the firmware the facts were proven on (V1_13_00) accepts changes. Simulator-tested.',
      revisions: [
        {
          name: 'magnetic',
          chip: 'Nuvoton M484',
          adapter: 'm484',
          ids: ['0416:7372'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Wraith',
      model: 'W75 V1',
      group: 'gaming',
      level: 'adapter',
      adapters: ['m484'],
      note: 'The same platform as the Redragon K721WRB, over the cable: actuation and Rapid Trigger per key, lighting effects, polling rate and, with your confirmation, a whole new key map. Only the firmware the facts were proven on (V1.13.12) accepts changes. Simulator-tested.',
      revisions: [
        {
          name: 'magnetic',
          chip: 'Nuvoton M484',
          adapter: 'm484',
          ids: ['0416:7372'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'F2067',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['semico-lighting'],
      note: 'Also sold as Aegis 2067usb. Over the cable: 20 lighting effects with brightness and speed. The keyboard cannot report its lighting, so OpenKey remembers what it last sent. Its USB number is known from one owner’s notes. Simulator-tested.',
      revisions: [
        {
          name: 'wired',
          chip: 'SEMICO',
          adapter: 'semico-lighting',
          ids: ['1A2C:9CF4'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'F87S 8K',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['hub-aa55'],
      note: 'AULA’s web-driver protocol (38A6:2908; receiver 0C45:FEF9): effect, colour, brightness, speed and per-key colours on all 87 keys, the knob-ring and side-light colours, and key maps on the normal and Fn layers, all read from the keyboard and read back after each change. Through the receiver, OpenKey first checks that it relays an F87S.',
      revisions: [
        {
          name: 'wired',
          chip: 'AULA web-driver firmware',
          adapter: 'hub-aa55',
          ids: ['38A6:2908'],
          status: 'community',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'AULA web-driver firmware',
          adapter: 'hub-aa55',
          ids: ['0C45:FEF9'],
          status: 'community',
        },
      ],
      sources: [
        {
          repo: 'Dylan-1107/aula-f87s-hid',
          license: 'MIT',
          covers: 'F87S 8K protocol and LED map, wired and 2.4G',
        },
      ],
    },
    {
      brand: 'AULA',
      model: 'F108 Pro',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['sonix-feature'],
      note: 'The cable (0C45:800A, “AULA F108Pro”) speaks the AJAZZ Windows-driver protocol: lighting, per-key colours, key maps, clock and the 240 × 135 screen, which OpenKey caps at the vendor’s 141 frames (more overwrites the keyboard’s own screens). Writes are experimental. The H108 is a different board (BY Tech).',
      revisions: [
        {
          name: 'wired (USB cable)',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['0C45:800A'],
          status: 'community',
          tell: 'Product string “AULA F108Pro”',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'unknown',
          adapter: null,
          ids: ['05AC:024F'],
          status: 'research',
          tell: 'Product string “F108Pro Dongle”',
        },
      ],
      sources: SRC_F108,
    },
    {
      brand: 'AULA',
      model: 'F65',
      group: 'bangladesh',
      level: 'depends',
      adapters: [],
      note: 'The newer F65 and F65M (USB name “AULA F65”) have their own entry with the other AULA boards. The F65 V1 is SinoWealth (SH68F90). Connect it: if it answers as BY Tech, OpenKey configures lighting; otherwise send the diagnostic.',
      sources: SRC_F65,
    },
    {
      brand: 'AULA',
      model: 'L99 / S75',
      group: 'bangladesh',
      level: 'depends',
      adapters: [],
      note: 'The L99 touchscreen protocol has been studied by the community, not its configuration. Connect it to see what OpenKey detects.',
      sources: SRC_L99,
    },
    {
      brand: 'Royal Kludge',
      model: 'R65',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['qmk-via'],
      note: 'Wired R65 boards flashed with the community QMK firmware work through VIA. Stock firmware: connect it to see what OpenKey detects.',
      sources: SRC_R65,
    },
    {
      brand: 'Royal Kludge',
      model: 'M87 / S98',
      group: 'bangladesh',
      level: 'depends',
      adapters: ['by-tech'],
      note: 'The wired M87 (258A:01A2) is a BY Tech board: OpenKey identifies it by its model code (asked first) and sets the screen clock, which the keyboard loses at every power-up. Lighting needs its layout taught once. Its 2.4 GHz receiver (258A:0150) sets the screen clock too. Picture upload is not supported yet.',
      revisions: [
        {
          name: 'M87 wired',
          chip: 'SinoWealth SH68F90A',
          adapter: 'by-tech',
          ids: ['258A:01A2'],
          status: 'community',
        },
        {
          name: 'M87 receiver',
          chip: 'SinoWealth SH68F90A',
          adapter: null,
          ids: ['258A:0150'],
          status: 'research',
        },
      ],
      sources: SRC_M87,
    },
    {
      brand: 'Akko',
      model: '5075S',
      group: 'asia',
      level: 'adapter',
      adapters: ['royuan', 'qmk-via'],
      note: 'Akko 5075S / 3068B Plus / 5087B Plus / 5108B Plus / MOD007 with the older USB IDs (0461:4003, 3151:4003) use the ROYUAN protocol: lighting and key maps. The country versions of the 5075S have entries of their own. QMK/VIA editions are configured through VIA.',
      revisions: [
        {
          name: 'ROYUAN (wired)',
          chip: 'ROYUAN',
          adapter: 'royuan',
          ids: ['0461:4003', '3151:4003'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'ZMK',
      model: 'Corne, Sofle, Lily58 and other ZMK boards',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['zmk-studio'],
      note: 'ZMK firmware built with Studio: keymaps on every layer over the USB cable (Web Serial, Chrome or Edge). Press the board’s Studio unlock key when asked.',
      sources: [
        { repo: 'zmkfirmware/zmk-studio-messages', license: 'MIT', covers: 'Studio RPC messages' },
        { repo: 'zmkfirmware/zmk-studio-ts-client', license: 'MIT', covers: 'serial framing' },
      ],
    },
    {
      brand: 'libhmk',
      model: 'Hall-effect boards running libhmk',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['hmk'],
      note: 'Keymaps on every layer and per-key actuation and Rapid Trigger, with the layout read from the keyboard. Calibration and advanced keys stay in hmkconf.',
      sources: [
        { repo: 'peppapighs/libhmk', license: 'GPL-3.0', covers: 'firmware commands and keycodes' },
        { repo: 'peppapighs/hmkconf', license: 'GPL-3.0', covers: 'metadata and layout' },
      ],
    },
    {
      brand: 'Vial',
      model: 'boards running Vial firmware',
      group: 'via',
      level: 'via',
      adapters: ['qmk-via'],
      note: 'The layout is read from the keyboard itself (no file), and QMK settings, tap dance, combos and key overrides are editable, besides keymaps, macros and lighting.',
      sources: [
        { repo: 'vial-kb/vial-qmk', license: 'GPL-2.0', covers: 'Vial protocol (facts only)' },
      ],
    },
    {
      brand: 'AULA',
      model: 'NOVA75',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['sonix-feature', 'sonix-dongle'],
      note: 'Over the USB cable (0C45:800A, “AULA-NOVA75”) it speaks the AJAZZ Windows-driver protocol: lighting with 7 brightness and speed steps, per-key colours, key maps, macros, settings, clock and the 240 × 135 screen, capped at the official 107 frames. Over the 2.4 GHz receiver OpenKey offers lighting, battery, sleep, key response and game mode; the official driver has no screen there, and per-key colours and macros need the cable. Writes are experimental. On macOS the browser may see only the receiver’s typing and media keys: allow the browser under Input Monitoring and reconnect, or use the cable.',
      revisions: [
        {
          name: 'wired (USB cable)',
          chip: 'Sonix',
          adapter: 'sonix-feature',
          ids: ['0C45:800A'],
          status: 'community',
          tell: 'Product string “AULA-NOVA75”',
        },
        {
          name: '2.4 GHz receiver',
          chip: 'AJAZZ/AULA 2.4 GHz receiver',
          adapter: 'sonix-dongle',
          ids: ['05AC:024F'],
          status: 'community',
          tell: 'Product string “AULA-NOVA75-2” or “2.4G Dongle”; needs its FF60 endpoint visible',
        },
      ],
      sources: [
        {
          repo: 'VitalyArt/Aula-F75-Max-Driver',
          license: 'MIT',
          covers: 'F75 Max wired and 2.4 GHz endpoints and packets',
        },
        {
          repo: 'Ghost-CR/F75_Initializer',
          license: null,
          covers: 'F75 Max cable and receiver protocol notes, captures',
        },
        { repo: 'not-ayan/openaula', license: null, covers: 'AULA F75 WebHID configurator' },
        {
          repo: 'sgtflixy/AulaControl',
          license: 'Apache-2.0',
          covers: 'AULA WIN60HE/WIN75HE research (other platform)',
        },
      ],
    },
    {
      brand: 'FL Esports',
      model: 'MK870',
      group: 'asia',
      level: 'adapter',
      adapters: ['winbond-lighting'],
      note: 'Wired board on a Nuvoton controller (0416:C345), configured with the official FL Esports driver’s own commands: 15 lighting effects (all checked against an owner’s USB captures) with two colours, rainbow, brightness, speed and eight directions; per-key colours; the default layer’s key map (any key, keys with up to two modifiers, nine media keys, macros, disabled, restore defaults); 10 macros stored on the keyboard; sleep time. The lighting is read back when the keyboard answers the official lighting query; the other settings cannot be read, so OpenKey shows what it last wrote. The FN layers wait for the keyboard’s model code (Device Lab → Report → Run all checks). Device Lab → Report runs a read-only protocol check for support requests.',
      revisions: [
        {
          name: 'wired',
          chip: 'Winbond / Nuvoton',
          adapter: 'winbond-lighting',
          ids: ['0416:C345'],
          status: 'community',
          tell: 'USB product string “Gaming Keyboard”, vendor collection FF1B:0091',
        },
      ],
      sources: [
        {
          repo: 'Mqlvin/keyboard-colour',
          license: 'MIT',
          covers: 'Winbond lighting packet, effects and directions (Linux app)',
        },
        {
          repo: 'brainrom/winbond-kbdbl',
          license: 'MIT',
          covers: 'Older Winbond generation (0416:A0F8, 06 BE commands): per-key backlight',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AJ139 V2 MC (mouse)',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['yjx-mouse'],
      note: 'Gaming mouse: debounce, polling rate (125–2000 Hz), six DPI levels, sleep, wake-up and scroll direction, read from the mouse and read back after changes, over the cable or the receiver (each keeps its own settings). Other AJ139 versions may use another chip; OpenKey checks the mouse’s answer.',
      revisions: [
        {
          name: 'V2 MC, cable',
          chip: 'YJX',
          adapter: 'yjx-mouse',
          ids: ['A8A4:2255'],
          status: 'community',
        },
        {
          name: 'V2 MC, 2.4 GHz receiver',
          chip: 'YJX',
          adapter: 'yjx-mouse',
          ids: ['A8A5:2255'],
          status: 'community',
        },
      ],
      sources: [
        {
          repo: 'Ripariav/Ajazz-AJ139V2MC-Linux-Driver',
          license: 'MIT',
          covers: 'AJ139 V2 MC protocol and driver',
        },
        { repo: 'nico2525nn/AjazzAJ139V2', license: null, covers: 'AJ139 V2 control tool' },
        {
          repo: 'cheesyserg/ajazz-aj139-v2-mc-driver',
          license: 'GPL-3.0',
          covers: 'AJ139 V2 MC driver',
        },
      ],
    },
    {
      brand: 'AJAZZ',
      model: 'AJ179 (mouse)',
      group: 'bangladesh',
      level: 'adapter',
      adapters: ['aj179-mouse'],
      note: 'Polling rate (125–1000 Hz), six DPI levels, lift-off, Motion Sync, Angle Snap, sleep, wake-on-move, debounce (0–20 ms) and lighting, read from the mouse and read back after changes, over the cable or the receiver (they share one set of settings). Button mapping and macros are written too (experimental: the mouse cannot report them back; the left button stays a click).',
      revisions: [
        {
          name: 'receiver',
          chip: 'AJAZZ Driver (X)',
          adapter: 'aj179-mouse',
          ids: ['249A:5C2F'],
          status: 'community',
        },
        {
          name: 'cable',
          chip: 'AJAZZ Driver (X)',
          adapter: 'aj179-mouse',
          ids: ['248A:5C2E', '248A:5D2E', '248A:5E2E'],
          status: 'community',
        },
      ],
      sources: [
        {
          repo: 'Rockeyxx/aj179-linux',
          license: 'MIT',
          covers: 'AJ179 receiver and cable protocol',
        },
      ],
    },
    {
      brand: 'Windows Dynamic Lighting',
      model: 'any keyboard with HID LampArray',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hid-lamparray'],
      note: 'Keyboards that work with Windows 11 Dynamic Lighting implement the public HID LampArray standard. OpenKey reads the lamp layout from the keyboard itself and sets per-key or solid colours, or gives the lighting back. Turn off “Use Dynamic Lighting on my devices” in Windows while using OpenKey.',
    },
    {
      brand: 'EVision',
      model: 'Sonix boards with EVision firmware (Redragon, Glorious, AJAZZ …)',
      group: 'asia',
      level: 'adapter',
      adapters: ['evision'],
      note: 'Boards with USB IDs 0C45:5004/5104/5204/652F/7672/7698/8513/8520 or 320F:5000/502A/505B/5064/5078/5084: 18 named effects, brightness, speed, direction and per-key colours, stored by the keyboard (OpenRGB facts, experimental).',
    },
    {
      brand: 'Razer',
      model: 'other Chroma keyboards (BlackWidow, Huntsman, Ornata, Cynosa, DeathStalker, Joro)',
      group: 'gaming',
      level: 'adapter',
      adapters: ['razer-chroma'],
      note: '68 models, from the BlackWidow Ultimate 2016 to the Huntsman V3 Pro 8KHz: built-in effects and brightness stored in the keyboard, per-key colours on the LED matrix. Quit Synapse first.',
    },
    {
      brand: 'Logitech',
      model: 'G213 / G410 / G413 / G512 / G513 / G610 / G810 / G910 / G Pro (Wired)',
      group: 'gaming',
      level: 'adapter',
      adapters: ['logitech-gled'],
      note: '12 classic wired Logitech G-series RGB/LED keyboards (046D:C32B–C342): hardware RGB effects (static, breathing, cycle, waves) and Per-Key RGB Pattern Studio over USB WebHID, based on g810-led protocol facts. Quit G HUB first.',
      revisions: [
        {
          name: 'G810 / G910 / G512 / G513 / G410 / G413 / G610 / G213 / G Pro (wired)',
          chip: 'Logitech G-LED',
          adapter: 'logitech-gled',
          ids: [
            '046D:C32B',
            '046D:C330',
            '046D:C331',
            '046D:C333',
            '046D:C335',
            '046D:C336',
            '046D:C337',
            '046D:C338',
            '046D:C339',
            '046D:C33A',
            '046D:C33C',
            '046D:C342',
          ],
          status: 'community',
          tell: 'Wired Logitech G gaming keyboards (vendor interface 0xFF43)',
        },
      ],
      sources: [
        {
          repo: 'MatMoul/g810-led',
          license: 'GPL-3.0',
          covers:
            'Wired Logitech G-series USB IDs, effect packets and per-key LED addressing (facts only)',
        },
      ],
    },
    {
      brand: 'Alienware',
      model: 'AW410K / AW510K',
      group: 'gaming',
      level: 'adapter',
      adapters: ['alienware-rgb'],
      note: 'Alienware AW410K (04F2:1968) and AW510K (04F2:1830) wired RGB gaming keyboards: hardware lighting effects (static, pulse, morph, wave, reactive) and Per-Key RGB Pattern Studio over USB WebHID, based on k-rgb protocol facts.',
      revisions: [
        {
          name: 'AW410K / AW510K wired',
          chip: 'Chicony / Alienware RGB',
          adapter: 'alienware-rgb',
          ids: ['04F2:1968', '04F2:1830'],
          status: 'community',
          tell: 'USB wired (64-byte vendor HID interface)',
        },
      ],
      sources: [
        {
          repo: 'BusyBeaverSoftware/k-rgb',
          license: 'GPL-2.0',
          covers: 'AW410K/AW510K USB IDs, 64B effect packets and per-key LED matrix (facts only)',
        },
      ],
    },
    {
      brand: 'SteelSeries',
      model: 'Apex 5 / 7 / 9 / Pro',
      group: 'gaming',
      level: 'adapter',
      adapters: ['steelseries-apex'],
      note: 'Per-key and solid colours in direct mode, and back to the keyboard’s own lighting (OpenRGB facts, experimental).',
    },
    {
      brand: 'SteelSeries',
      model: 'Apex 3 / Apex 3 TKL / Apex 350 / Apex OG',
      group: 'gaming',
      level: 'adapter',
      adapters: ['steelseries-apex3', 'steelseries-apex3-tkl', 'steelseries-apex-og'],
      note: 'These light up in zones: one colour per zone or one for all, brightness, and Rainbow Wave on the Apex 3 TKL (OpenRGB facts, experimental). Key maps and macros stay in SteelSeries GG.',
      revisions: [
        {
          name: 'Apex 3',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex3',
          ids: ['1038:161A'],
          status: 'community',
        },
        {
          name: 'Apex 3 TKL',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex3-tkl',
          ids: ['1038:1622'],
          status: 'community',
        },
        {
          name: 'Apex 350, Apex OG / Fnatic',
          chip: 'SteelSeries',
          adapter: 'steelseries-apex-og',
          ids: ['1038:1206', '1038:1202'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'SteelSeries',
      model: 'Apex M750',
      group: 'gaming',
      level: 'adapter',
      adapters: ['steelseries-m750'],
      note: 'One colour or a colour for each key, sent directly (OpenRGB facts, experimental). Unplug the keyboard to get its own lighting back.',
      revisions: [
        {
          name: 'M750',
          chip: 'SteelSeries',
          adapter: 'steelseries-m750',
          ids: ['1038:0616'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'HyperX',
      model: 'Alloy Elite RGB',
      group: 'gaming',
      level: 'adapter',
      adapters: ['hyperx-elite-rgb'],
      note: 'Static, wave and breathing in the keyboard, plus a colour for each key while the tab is open. The light strip follows the solid colour (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'HyperX',
          chip: 'HyperX',
          adapter: 'hyperx-elite-rgb',
          ids: ['0951:16BE'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'MSI',
      model: 'Vigor GK30',
      group: 'gaming',
      level: 'adapter',
      adapters: ['msi-gk30'],
      note: 'Seven effects with brightness, speed and direction, and six zones in seven fixed colours (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'GK30',
          chip: 'MSI',
          adapter: 'msi-gk30',
          ids: ['0DB0:0B30'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Corsair',
      model: 'K55 RGB PRO XT',
      group: 'gaming',
      level: 'adapter',
      adapters: ['corsair-k55-xt'],
      note: 'Eleven effects that run in the keyboard, a colour for each key and the six G keys, and back to the keyboard’s own lighting (OpenRGB facts, experimental). Quit iCUE first.',
      revisions: [
        {
          name: 'K55 RGB PRO XT',
          chip: 'Corsair',
          adapter: 'corsair-k55-xt',
          ids: ['1B1C:1BA1'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'AOC',
      model: 'GK500',
      group: 'gaming',
      level: 'adapter',
      adapters: ['aoc-gk500'],
      note: 'Twelve effects with brightness, speed and direction, and a colour for each key (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'GK500',
          chip: 'AOC',
          adapter: 'aoc-gk500',
          ids: ['3938:1178', '3938:1229'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Cougar',
      model: '700K EVO',
      group: 'gaming',
      level: 'adapter',
      adapters: ['cougar-700k'],
      note: 'All effects with brightness, speed and direction, and a colour for each key, the G keys included (OpenRGB facts, experimental). The profile in the keyboard is not changed.',
      revisions: [
        {
          name: '700K EVO',
          chip: 'Cougar',
          adapter: 'cougar-700k',
          ids: ['060B:7010'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Cooler Master',
      model: 'MK721 / CK721 / CK721 LINE / CK351',
      group: 'gaming',
      level: 'adapter',
      adapters: ['cooler-master-v3'],
      note: 'All effects of the keyboard with colours, brightness, speed and direction, and a colour for each key, on the cable and through the receiver (OpenRGB facts, experimental). Changes go to the profile the keyboard is on. Key maps and macros stay in MasterPlus.',
      revisions: [
        {
          name: 'MK721',
          chip: 'Cooler Master',
          adapter: 'cooler-master-v3',
          ids: ['2516:016F', '2516:01C3'],
          status: 'community',
        },
        {
          name: 'CK721',
          chip: 'Cooler Master',
          adapter: 'cooler-master-v3',
          ids: ['2516:016D', '2516:0183'],
          status: 'community',
        },
        {
          name: 'CK721 LINE',
          chip: 'Cooler Master',
          adapter: 'cooler-master-v3',
          ids: ['2516:01EE', '2516:01F2'],
          status: 'community',
        },
        {
          name: 'CK351',
          chip: 'Cooler Master',
          adapter: 'cooler-master-v3',
          ids: ['2516:014F'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Das Keyboard',
      model: '4Q / 5Q / 5QS RGB',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['das-keyboard-rgb'],
      note: 'A colour for each key, flashing, breathing and spectrum, media keys included (OpenRGB facts, experimental). The keyboard says itself whether it is a US or an EU board. Browsers block the channel the 4Q uses, so set the 4Q with the OpenKey command line.',
      revisions: [
        {
          name: '4Q RGB (command line only)',
          chip: 'Das Keyboard',
          adapter: 'das-keyboard-rgb',
          ids: ['24F0:2037'],
          status: 'community',
        },
        {
          name: '5Q RGB, 5QS RGB',
          chip: 'Das Keyboard',
          adapter: 'das-keyboard-rgb',
          ids: ['24F0:2020', '24F0:209A'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Red Square',
      model: 'Keyrox TKL',
      group: 'gaming',
      level: 'adapter',
      adapters: ['red-square-keyrox'],
      note: 'Thirteen effects with brightness, speed and direction, and a colour for each key (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'Keyrox TKL, TKL V2',
          chip: 'Red Square',
          adapter: 'red-square-keyrox',
          ids: ['1A2C:1511', '1A2C:2511'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'EVGA',
      model: 'Z15 / Z20',
      group: 'gaming',
      level: 'adapter',
      adapters: ['evga-z'],
      note: 'Nine effects with colours, brightness, speed and direction, a colour for each key, and back to the keyboard’s own lighting. On the Z20 also the macro keys; its light bars follow the solid colour (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'Z15',
          chip: 'EVGA',
          adapter: 'evga-z',
          ids: ['3842:2608', '3842:260E'],
          status: 'community',
        },
        {
          name: 'Z20',
          chip: 'EVGA',
          adapter: 'evga-z',
          ids: ['3842:260A', '3842:2610'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Lenovo',
      model: 'Legion K500 / K510 Mini Pro',
      group: 'gaming',
      level: 'adapter',
      adapters: ['lenovo-k500', 'lenovo-k510'],
      note: 'The effects of the keyboard with brightness and speed. The K500 can also light the keys you choose, all in one colour; the K510 has effects for the whole keyboard only (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'K500',
          chip: 'Lenovo',
          adapter: 'lenovo-k500',
          ids: ['17EF:60D5'],
          status: 'community',
        },
        {
          name: 'K510 Mini Pro',
          chip: 'Lenovo',
          adapter: 'lenovo-k510',
          ids: ['17EF:619A'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'Skyloong',
      model: 'GK104 Pro',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['skyloong-gk104'],
      note: 'One colour or a colour for each key, sent directly, and back to the keyboard’s own lighting when you disconnect (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'GK104 Pro',
          chip: 'Skyloong',
          adapter: 'skyloong-gk104',
          ids: ['1EA7:0907'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'ASUS',
      model: 'Sagaris GK1100',
      group: 'gaming',
      level: 'adapter',
      adapters: ['asus-sagaris'],
      note: 'Eight effects for the whole keyboard with brightness and speed, in one colour or seven (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'GK1100',
          chip: 'ASUS',
          adapter: 'asus-sagaris',
          ids: ['0B05:1835'],
          status: 'community',
        },
      ],
    },
    {
      brand: 'GaiZhongGai',
      model: '68+4 PRO / 42 PRO / 17 and 20 PRO keypads',
      group: 'enthusiast',
      level: 'adapter',
      adapters: ['gaizhonggai'],
      note: 'One colour or a colour for each key, sent directly, and back to the keyboard’s own lighting when you disconnect. The light strips of the keypads follow the solid colour (OpenRGB facts, experimental).',
      revisions: [
        {
          name: 'Keyboards',
          chip: 'GaiZhongGai',
          adapter: 'gaizhonggai',
          ids: ['3061:4700', '3061:4701'],
          status: 'community',
        },
        {
          name: 'Keypads',
          chip: 'GaiZhongGai',
          adapter: 'gaizhonggai',
          ids: ['3061:4770', '3061:4771', '3061:4772'],
          status: 'community',
        },
      ],
    },
    {
      brand: OTHER_MAKERS,
      model: CODE_ONLY,
      group: 'enthusiast',
      level: 'adapter',
      adapters: [],
      note: `The makers’ apps list these without saying who sells them. OpenKey sets what the app has for the board: lighting, key maps, macros and, on magnetic switches, the switch point and Rapid Trigger. ${MAKER_TESTED}`,
    },
  ]),
);

/** Guide revisions that list this USB identity, with their model. */
export function revisionsForId(
  vendorId: number,
  productId: number,
): { entry: GuideEntry; revision: ModelRevision }[] {
  const id = `${vendorId.toString(16).toUpperCase().padStart(4, '0')}:${productId.toString(16).toUpperCase().padStart(4, '0')}`;
  return MODEL_GUIDE.flatMap((entry) =>
    (entry.revisions ?? [])
      .filter((r) => r.ids.includes(id))
      .map((revision) => ({ entry, revision })),
  );
}
