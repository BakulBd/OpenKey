import { Evidence, PLANE_DIRECTIONS, TimeoutError, planeDirection, sleep } from '@openkey/core';
import type { EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { defineDirect } from '../oem-direct/protocols.js';
import type { DriverOpts } from '../oem-direct/protocols.js';
import { source, vendorId } from './boards.js';

const rows721 = [
  'Esc=0 1=1 2=2 3=3 4=4 5=5 6=6 7=7 8=8 9=9 0=10 -=11 ==12 Backspace=13 Wheel=14',
  'Tab=15 Q=16 W=17 E=18 R=19 T=20 Y=21 U=22 I=23 O=24 P=25 [=26 ]=27 \\=28 Del=29',
  "Caps=30 A=31 S=32 D=33 F=34 G=35 H=36 J=37 K=38 L=39 ;=40 '=41 Enter=42 PgUp=43",
  'LShift=44 Z=46 X=47 C=48 V=49 B=50 N=51 M=52 ,=53 .=54 /=55 Up=56 RShift=57 PgDn=58',
  'LCtrl=59 LWin=60 LAlt=61 Space=63 Down=64 RAlt=66 Right=67 Fn=68 RCtrl=69 Left=70',
].join(' ');
export const CM721_LEDS = ledSlots(rows721, 71);

const rows351 = [
  'Esc=0 F1=1 F2=2 F3=3 F4=4 F5=5 F6=6 F7=7 F8=8 F9=9 F10=10 F11=11 F12=12 PrtSc=13 ScrLk=14 Pause=15',
  '`=16 1=17 2=18 3=19 4=20 5=21 6=22 7=23 8=24 9=25 0=26 -=27 ==28 Backspace=29',
  'Ins=30 Home=31 PgUp=32 NumLock=33 KP/=34 KP*=35 KP-=36',
  'Tab=37 Q=38 W=39 E=40 R=41 T=42 Y=43 U=44 I=45 O=46 P=47 [=48 ]=49 \\=50',
  'Del=51 End=52 PgDn=53 KP7=54 KP8=55 KP9=56 KP+=57',
  "Caps=58 A=59 S=60 D=61 F=62 G=63 H=64 J=65 K=66 L=67 ;=68 '=69 Enter=70 KP4=71 KP5=72 KP6=73",
  'LShift=74 ISO\\=75 Z=76 X=77 C=78 V=79 B=80 N=81 M=82 ,=83 .=84 /=85 RShift=86 Up=87',
  'KP1=88 KP2=89 KP3=90 KPEnter=91',
  'LCtrl=92 LWin=93 LAlt=94 Space=95 RAlt=96 Fn=97 Menu=98 RCtrl=99 Left=100 Down=101 Right=102 KP0=103 KP.=104',
].join(' ');
export const CK351_LEDS = ledSlots(rows351, 105);

const id = 'cooler-master-v3';
const name = 'Cooler Master V3';
const models: [number, string][] = [
  [0x016f, 'MK721'],
  [0x01c3, 'MK721'],
  [0x014f, 'CK351'],
  [0x016d, 'CK721'],
  [0x0183, 'CK721'],
  [0x01ee, 'CK721 LINE'],
  [0x01f2, 'CK721 LINE'],
];
const dongle = (pid: number) => [0x01c3, 0x0183, 0x01f2].includes(pid);

// Name, 721 id, CK351 id, colour count, optional 721 colour index.
const modes: [string, number, number | null, number, number?][] = [
  ['Static', 0, 0, 1],
  ['Rainbow Wave', 1, 7, 0],
  ['Crosshair', 2, 1, 2],
  ['Reactive Fade', 3, 2, 2],
  ['Custom', 4, 6, 0],
  ['Stars', 5, 3, 2],
  ['Snowing', 6, 14, 2, 7],
  ['Spectrum Cycle', 7, 9, 0],
  ['Breathing', 8, 4, 1],
  ['Ripple', 9, 5, 2],
  ['Reactive Punch', 10, 8, 2],
  ['Heartbeat', 11, 13, 2, 0],
  ['Fireball', 12, 11, 2, 1],
  ['Circle Spectrum', 13, 10, 0],
  ['Reactive Tornado', 14, null, 0],
  ['Water Ripple', 15, 12, 2, 4],
  ['Off', 19, 15, 0],
];

function effects(full: boolean): EffectDescriptor[] {
  return modes
    .filter((m) => !full || m[2] !== null)
    .map(([name, code, , colors]) => ({
      id: FIRST_BUILT_IN + code,
      name,
      controls: {
        color: colors > 0,
        color2: colors === 2,
        colorful: false,
        brightness: code !== 19,
        speed: ![0, 4, 19].includes(code),
        direction:
          code === 1 ? [...PLANE_DIRECTIONS] : [13, 14].includes(code) ? ['left', 'right'] : [],
      },
    }));
}

const le = (n: number) => [n & 255, n >> 8];
const rgb = (c?: Rgb) => (c ? [c.r, c.g, c.b] : [0, 0, 0]);

class V3Driver extends DirectLightingDriver {
  private readonly wireless: boolean;
  private readonly full: boolean;
  private readonly pause: typeof sleep;

  constructor(g: HidDeviceGroup, i: HidInterfaceInfo, model: string, o: DriverOpts) {
    const full = g.identity.productId === 0x014f;
    super(
      g,
      i,
      {
        protocolId: id,
        protocolName: name,
        model,
        source,
        evidence: Evidence.INFERRED,
        leds: full ? CK351_LEDS : CM721_LEDS,
        size: full ? 'full' : '65',
        canRelease: false,
        effects: effects(full),
        brightness: { min: 0, max: 255 },
        speed: { min: 1, max: 5 },
      },
      o,
    );
    if (!full) {
      const keys = this.getLayout().keys;
      const del = keys.find((k) => k.id === 'Del')!;
      const home = keys.find((k) => k.id === 'Home')!;
      del.y = home.y;
      const light = CM721_LEDS.indexOf('Wheel');
      Object.assign(home, { id: 'Wheel', label: 'Wheel', usage: 0, y: 0, light, slot: light });
    }
    this.full = full;
    this.wireless = dongle(g.identity.productId);
    this.pause = o.sleep ?? sleep;
  }

  private async command(op: number, data: number[]) {
    const capacity = this.wireless ? 20 : 62;
    const count = Math.ceil(data.length / capacity);
    for (let i = 0; i < count; i++) {
      const packet = new Uint8Array(this.wireless ? 32 : 64);
      packet.set([op, i || 0x80 | count]);
      packet.set(data.slice(i * capacity, (i + 1) * capacity), 2);
      await this.tr().sendOutputReport(0, packet);
      await this.pause(this.wireless ? 20 : 3);
    }
  }

  private async profile() {
    const request = [...le(this.full ? 0x244 : 0x324), 1, 0];
    const header = [2, 0x81, ...request];
    this.tr().drainInput();
    await this.command(2, request);
    const end = Date.now() + 200;
    while (Date.now() < end) {
      const p = await this.tr().readInputReport(Math.max(1, end - Date.now()));
      if (!p) break;
      if (header.every((b, i) => b === p[i]) && p[6] !== undefined && p[6] < 4) return p[6];
    }
    throw new TimeoutError('No valid Cooler Master active profile reply.');
  }

  private async select(code: number, brightness: number, c?: RgbConfig) {
    const mode = modes.find((m) => m[1] === code)!;
    const wire = this.full ? mode[2]! : code;
    const base = (await this.profile()) * (this.full ? 0x91 : 0xc9);
    const selector = base + (this.full ? 0x90 : 0xc8);
    await this.command(1, [...le(selector), 1, 0, wire]);
    if (code === 19) return;
    const d = planeDirection(c?.direction ?? 'right', 'right');
    const direction =
      code === 1
        ? { right: 0, left: 1, up: 2, down: 3 }[d]
        : [13, 14].includes(code) && d !== 'left'
          ? 1
          : 0;
    const speed = c && code !== 0 && code !== 4 ? c.speed - 1 : 2;
    const flags = speed | (direction << 4) | (mode[3] === 2 ? 64 : 0);
    const record = [
      brightness,
      brightness,
      flags,
      ...rgb(mode[3] ? c?.color : undefined),
      ...rgb(mode[3] === 2 ? c?.color2 : undefined),
    ];
    if (!this.full) record.push(mode[4] ?? 6);
    await this.command(1, [...le(base + wire * record.length), record.length, 0, ...record]);
  }

  protected override async sendEffect(c: RgbConfig) {
    const code = c.effect - FIRST_BUILT_IN;
    await this.select(code, c.brightness, c);
    if (code === 4) {
      const colors = await this.getPerKeyRgb();
      const frame = this.spec.leds.map((key, i) => (key && colors[i]) || { r: 0, g: 0, b: 0 });
      await this.sendFrame(frame);
    }
  }

  protected override takeControl() {
    return this.select(4, 255);
  }

  protected override sendFrame(frame: Rgb[]) {
    const rgba = frame.flatMap((c) => [...rgb(c), 255]);
    return this.command(10, [0, 0, ...le(rgba.length), ...rgba]);
  }
}

function protocol(wireless: boolean) {
  const size = wireless ? 32 : 64;
  return defineDirect({
    id,
    name,
    reference: source,
    builtInEffects: true,
    ids: models.map(([productId, model]) => ({
      vendorId,
      productId,
      model: 'Cooler Master ' + model,
    })),
    channel: (c) =>
      c.usagePage === (wireless ? 0xff0a : 0xff00) &&
      c.usage === (wireless ? 1 : 2) &&
      c.outputReports.some((r) => r.reportId === 0 && r.size === size) &&
      c.inputReports.some((r) => r.reportId === 0 && r.size === size),
    channelText: 'FF00:0002 wired (64 B) or FF0A:0001 dongle (32 B), input/output 0',
    limitations: ['Custom and built-in effects change the active profile. Persistence is unknown.'],
    make: (g, i, m, o) => new V3Driver(g, i, m, o),
  });
}

const wired = protocol(false);
const radio = protocol(true);
const adapter = (pid: number) => (dongle(pid) ? radio : wired);
export const coolerMasterV3Protocol: typeof wired = {
  ...wired,
  match: (g) => adapter(g.identity.productId).match(g),
  probe: (ctx) => adapter(ctx.group.identity.productId).probe(ctx),
  createDriver: (g, o) => adapter(g.identity.productId).createDriver(g, o),
};

export function createCoolerMasterV3Simulator(productId = 0x016f, profile = 0) {
  const wireless = dongle(productId);
  const reports = [{ reportId: 0, size: wireless ? 32 : 64 }];
  const channel = {
    usagePage: wireless ? 0xff0a : 0xff00,
    usage: wireless ? 1 : 2,
    inputReports: reports,
    outputReports: reports,
    featureReports: [],
  };
  const identity = { vendorId, productId, productName: name };
  const device = new MockHidDevice(identity, [
    {
      info: { collections: [channel] },
      behavior: {
        onOutput: (_, p, ctx) => {
          if (p[0] !== 2) return;
          const reply = p.slice();
          reply[6] = profile;
          ctx.emitInput(reply);
        },
      },
    },
  ]);
  return { device };
}
