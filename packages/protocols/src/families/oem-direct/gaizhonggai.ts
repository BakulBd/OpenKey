import { Evidence, sleep as realSleep } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey, Rgb } from '@openkey/core';
import { ansiKeys } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver } from '../common/direct-lighting.js';
import type { DirectSpec } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect, notKeyboard } from './protocols.js';
import type { DriverOpts } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const GZG_VID = 0x3061;
const GZG_SOURCE = OPENRGB('GaiZhongGaiController');
const GZG_PACKET_BYTES = 64;
const GZG_LEDS_PER_PACKET = 21;
const GZG_PACKET_DELAY_MS = 2;

const GZG_68_TABLE = [
  'LCtrl=0 LWin=1 LAlt=2 Space=3 RAlt=4 Menu=5 Fn=6 Left=7 Down=8 Right=9',
  'LShift=10 Z=11 X=12 C=13 V=14 B=15 N=16 M=17 ,=18 .=19 /=20 RShift=21 Up=22',
  "Caps=23 A=24 S=25 D=26 F=27 G=28 H=29 J=30 K=31 L=32 ;=33 '=34 Enter=35",
  'Tab=36 Q=37 W=38 E=39 R=40 T=41 Y=42 U=43 I=44 O=45 P=46 [=47 ]=48 \\=49',
  'Del=50 PgDn=51 Esc=52 1=53 2=54 3=55 4=56 5=57 6=58 7=59 8=60 9=61',
  '0=62 -=63 ==64 Backspace=65 PrtSc=66 PgUp=67',
].join(' ');

const GZG_42_TABLE = [
  'Right=0 Down=1 Left=2 Fn=3 Space=4 LAlt=5 LWin=6 LCtrl=7 RShift=8 Up=9',
  '/=10 M=11 N=12 B=13 V=14 C=15 X=16 Z=17 LShift=18 Enter=19',
  'L=20 K=21 J=22 H=23 G=24 F=25 D=26 S=27 A=28 Caps=29',
  'Backspace=30 P=31 O=32 I=33 U=34 Y=35 T=36 R=37 E=38 W=39 Q=40 Esc=41',
].join(' ');

const GZG_KEYPAD_TABLE = [
  'KPEnter=0 KP.=1 KP0=2 KP3=3 KP2=4 KP1=5 KP6=6 KP5=7 KP4=8 KP+=9',
  'KP9=10 KP8=11 KP7=12 KP-=13 KP*=14 KP/=15 NumLock=16',
].join(' ');

export const GZG_68_LEDS: readonly string[] = ledSlots(GZG_68_TABLE, 68);
export const GZG_42_LEDS: readonly string[] = ledSlots(GZG_42_TABLE, 42);
export const GZG_17_LEDS: readonly string[] = ledSlots(GZG_KEYPAD_TABLE, 17);
export const GZG_20_LEDS: readonly string[] = ledSlots(GZG_KEYPAD_TABLE, 20);
/** Strip LEDs on the 20-LED keypads (4770 and 4772) follow solid colour. */
export const GZG_STRIP_EXTRAS: readonly number[] = [17, 18, 19];

const ANSI_INFO = new Map(
  ansiKeys('full', 'fn').map((k) => [k.name, { label: k.label, usage: k.usage }]),
);

type KeySpec = [id: string, x: number, y: number, w?: number, h?: number];

function buildLayout(
  id: string,
  name: string,
  leds: readonly string[],
  specs: readonly KeySpec[],
): KeyboardLayout {
  const index = new Map<string, number>();
  leds.forEach((n, i) => n && index.set(n, i));
  const keys: PhysicalKey[] = specs.map(([keyId, x, y, w = 1, h = 1]) => {
    const info = ANSI_INFO.get(keyId);
    const light = index.get(keyId) ?? null;
    return {
      id: keyId,
      label: info?.label ?? keyId,
      slot: light ?? -1,
      light,
      usage: info?.usage ?? 0,
      x,
      y,
      w,
      h,
    };
  });
  const width = Math.max(...keys.map((k) => k.x + k.w));
  const height = Math.max(...keys.map((k) => k.y + k.h));
  return { id, name, width, height, keys, source: GZG_SOURCE };
}

const rowSpecs = (y: number, x0: number, ids: readonly string[]): KeySpec[] =>
  ids.map((id, i) => [id, x0 + i, y]);

const GZG_68_LAYOUT = buildLayout('gaizhonggai-68', 'GaiZhongGai 68+4 PRO', GZG_68_LEDS, [
  ...rowSpecs(0, 0, ['Esc', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=']),
  ['Backspace', 13, 0, 2],
  ['PrtSc', 15, 0],
  ['PgUp', 16, 0],
  ['Tab', 0, 1, 1.5],
  ...rowSpecs(1, 1.5, ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']']),
  ['\\', 13.5, 1, 1.5],
  ['Del', 15, 1],
  ['PgDn', 16, 1],
  ['Caps', 0, 2, 1.75],
  ...rowSpecs(2, 1.75, ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', "'"]),
  ['Enter', 12.75, 2, 2.25],
  ['LShift', 0, 3, 2.25],
  ...rowSpecs(3, 2.25, ['Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/']),
  ['RShift', 12.25, 3, 1.75],
  ['Up', 15, 3],
  ['LCtrl', 0, 4, 1.25],
  ['LWin', 1.25, 4, 1.25],
  ['LAlt', 2.5, 4, 1.25],
  ['Space', 3.75, 4, 6.25],
  ['RAlt', 10, 4],
  ['Menu', 11, 4],
  ['Fn', 12, 4],
  ['Left', 14, 4],
  ['Down', 15, 4],
  ['Right', 16, 4],
]);

/** Compact 12-column 40% layout for the 42 PRO. */
const GZG_42_LAYOUT = buildLayout('gaizhonggai-42', 'GaiZhongGai 42 PRO', GZG_42_LEDS, [
  ...rowSpecs(0, 0, ['Esc', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'Backspace']),
  ['Caps', 0, 1, 1.25],
  ...rowSpecs(1, 1.25, ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L']),
  ['Enter', 10.25, 1, 1.75],
  ['LShift', 0, 2, 2],
  ...rowSpecs(2, 2, ['Z', 'X', 'C', 'V', 'B', 'N', 'M', '/']),
  ['Up', 10, 2],
  ['RShift', 11, 2],
  ['LCtrl', 0, 3, 1.25],
  ['LWin', 1.25, 3],
  ['LAlt', 2.25, 3, 1.25],
  ['Space', 3.5, 3, 4.5],
  ['Fn', 8, 3],
  ['Left', 9, 3],
  ['Down', 10, 3],
  ['Right', 11, 3],
]);

const KEYPAD_SPECS: readonly KeySpec[] = [
  ['NumLock', 0, 0],
  ['KP/', 1, 0],
  ['KP*', 2, 0],
  ['KP-', 3, 0],
  ['KP7', 0, 1],
  ['KP8', 1, 1],
  ['KP9', 2, 1],
  ['KP+', 3, 1, 1, 2],
  ['KP4', 0, 2],
  ['KP5', 1, 2],
  ['KP6', 2, 2],
  ['KP1', 0, 3],
  ['KP2', 1, 3],
  ['KP3', 2, 3],
  ['KPEnter', 3, 3, 1, 2],
  ['KP0', 0, 4, 2, 1],
  ['KP.', 2, 4],
];

const GZG_KEYPAD_LAYOUT = buildLayout(
  'gaizhonggai-keypad',
  'GaiZhongGai Keypad',
  GZG_17_LEDS,
  KEYPAD_SPECS,
);

interface GzgBoard {
  readonly productId: number;
  readonly model: string;
  readonly leds: readonly string[];
  readonly layout: KeyboardLayout;
  readonly solidExtras?: readonly number[];
}

const GZG_BOARDS: readonly GzgBoard[] = [
  { productId: 0x4700, model: 'GaiZhongGai 68+4 PRO', leds: GZG_68_LEDS, layout: GZG_68_LAYOUT },
  { productId: 0x4701, model: 'GaiZhongGai 42 PRO', leds: GZG_42_LEDS, layout: GZG_42_LAYOUT },
  {
    productId: 0x4770,
    model: 'GaiZhongGai 17+4+Touch PRO',
    leds: GZG_20_LEDS,
    layout: {
      ...GZG_KEYPAD_LAYOUT,
      id: 'gaizhonggai-17-touch',
      name: 'GaiZhongGai 17+4+Touch PRO',
    },
    solidExtras: GZG_STRIP_EXTRAS,
  },
  {
    productId: 0x4771,
    model: 'GaiZhongGai 17 PRO',
    leds: GZG_17_LEDS,
    layout: { ...GZG_KEYPAD_LAYOUT, id: 'gaizhonggai-17', name: 'GaiZhongGai 17 PRO' },
  },
  {
    productId: 0x4772,
    model: 'GaiZhongGai 20 PRO',
    leds: GZG_20_LEDS,
    layout: { ...GZG_KEYPAD_LAYOUT, id: 'gaizhonggai-20', name: 'GaiZhongGai 20 PRO' },
    solidExtras: GZG_STRIP_EXTRAS,
  },
];

export class GaiZhongGaiDriver extends DirectLightingDriver {
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(group: HidDeviceGroup, iface: HidInterfaceInfo, spec: DirectSpec, opts: DriverOpts) {
    super(group, iface, spec, opts);
    this.sleep = opts.sleep ?? realSleep;
  }

  protected async takeControl(): Promise<void> {
    // Direct frame packets take control without a separate initialisation command.
  }

  protected override async releaseControl(): Promise<void> {
    const p = new Uint8Array(GZG_PACKET_BYTES);
    p[0] = 0xff;
    await this.tr().sendOutputReport(0, p);
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const total = this.spec.leds.length;
    const packets = Math.ceil(total / GZG_LEDS_PER_PACKET);
    for (let pkt = 0; pkt < packets; pkt++) {
      if (pkt > 0) await this.sleep(GZG_PACKET_DELAY_MS);
      const start = pkt * GZG_LEDS_PER_PACKET;
      const count = Math.min(GZG_LEDS_PER_PACKET, total - start);
      const p = new Uint8Array(GZG_PACKET_BYTES);
      p[0] = 0x10 + pkt;
      for (let i = 0; i < count; i++) {
        const c = frame[start + i];
        const off = 1 + i * 3;
        // Wire colour order is G R B.
        p[off] = c?.g ?? 0;
        p[off + 1] = c?.r ?? 0;
        p[off + 2] = c?.b ?? 0;
      }
      await this.tr().sendOutputReport(0, p);
    }
  }
}

export const gaizhonggaiProtocol = defineDirect({
  id: 'gaizhonggai',
  name: 'GaiZhongGai keyboards and keypads (direct lighting)',
  ids: GZG_BOARDS.map((b) => ({ vendorId: GZG_VID, productId: b.productId, model: b.model })),
  channel: (c) =>
    notKeyboard(c) && c.outputReports.some((r) => r.reportId === 0 && r.size === GZG_PACKET_BYTES),
  channelText: 'vendor output report 0 (64 B)',
  reference: GZG_SOURCE,
  canRelease: true,
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'Keypad strip LEDs (17+4+Touch PRO and 20 PRO) follow the solid colour.',
  ],
  make: (g, i, model, o) => {
    const board = GZG_BOARDS.find((b) => b.productId === g.identity.productId)!;
    return new GaiZhongGaiDriver(
      g,
      i,
      {
        protocolId: 'gaizhonggai',
        protocolName: 'GaiZhongGai direct lighting (64-byte output reports)',
        model,
        leds: board.leds,
        size: '65',
        layout: board.layout,
        source: GZG_SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: true,
        releaseOnDisconnect: true,
        ...(board.solidExtras ? { solidExtras: board.solidExtras } : {}),
      },
      o,
    );
  },
});

export function gaizhonggaiSimulator(productId = 0x4700): DirectSimulator {
  const board = GZG_BOARDS.find((b) => b.productId === productId);
  return new DirectSimulator(
    { vendorId: GZG_VID, productId, productName: board?.model ?? 'GaiZhongGai 68+4 PRO' },
    {
      usagePage: 0xff00,
      usage: 0x0001,
      inputReports: [],
      outputReports: [{ reportId: 0, size: GZG_PACKET_BYTES }],
      featureReports: [],
    },
  );
}
