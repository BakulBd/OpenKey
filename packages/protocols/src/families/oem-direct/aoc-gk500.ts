import { Evidence, sleep } from '@openkey/core';
import type { EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { FIRST_BUILT_IN } from '../common/direct-lighting.js';
import type { DirectSpec } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect } from './protocols.js';
import type { DriverOpts } from './protocols.js';
import { DirectSimulator } from './simulator.js';
import { HardwareBrightnessDriver, frameEffects } from './steelseries-zones.js';

const id = 'aoc-gk500';
const model = 'AOC GK500';
const source = OPENRGB('AOCKeyboardController');
const vendorId = 0x3938;
const leds = ledSlots(
  [
    'LWin=0 LAlt=1 C=2 V=3 Space=4 N=5 M=6',
    'RAlt=7 Fn=8 RCtrl=9 Enter=10 Up=11 KP3=12 KP9=13 PgDn=14 LCtrl=15',
    'X=17 F=18 B=19 H=20 ,=21 .=22 /=23 Menu=24 \\=25',
    'Left=26 KP2=27 KP8=28 End=29 LShift=30 Z=31 S=32 R=33 G=34 Y=35',
    'K=36 L=37 ;=38 RShift=39 F11=40 Down=41 KP1=42 KP7=43',
    'Del=44 Caps=45 A=46 W=47 4=48 T=49 6=50 I=51 O=52 P=53',
    "'=54 F12=55 Right=56 KP4=57 NumLock=58 Ins=59 Tab=60 Q=61",
    '3=62 F3=63 5=64 7=65 8=66 9=67 -=68 [=69 Backspace=70',
    'KP0=71 KP5=72 KP/=73 Home=74 `=75 1=76 F2=77 E=78',
    'F4=79 U=80 F6=81 F8=82 F9=83 ==84 PrtSc=85 KP.=86',
    'KP6=87 KP*=88 PgUp=89 Esc=90 2=91 F1=92 D=93 F5=94 J=95',
    'F7=96 0=97 F10=98 ]=99 ScrLk=100 KPEnter=101',
    'KP+=102 KP-=103 Pause=104',
  ].join(' '),
  120,
);

const modes = [0, 0, 1, 2, 4, 5, 6, 7, 8, 8, 10, 11];
const effects: EffectDescriptor[] = [
  'Static',
  'Spectrum Cycle',
  'Breathing',
  'React',
  'Ripple',
  'Radar',
  'Fireworks',
  'Flashing',
  'Wave',
  'Rainbow Wave',
  'Concentric Circles',
  'W Wave',
].map((name, i): EffectDescriptor => ({
  id: FIRST_BUILT_IN + i,
  name,
  controls: {
    color: i !== 1 && i !== 9,
    colorful: ![0, 1, 8, 9].includes(i),
    speed: i !== 0,
    brightness: true,
    direction: [5, 8, 9, 10].includes(i) ? ['left', 'right'] : [],
  },
}));

class Gk500 extends HardwareBrightnessDriver {
  private readonly wait: typeof sleep;
  private direct: { transport: HidTransport; brightness: number } | undefined;

  constructor(g: HidDeviceGroup, i: HidInterfaceInfo, spec: DirectSpec, o: DriverOpts) {
    super(g, i, spec, o);
    this.wait = o.sleep ?? sleep;
  }

  private async transaction(report: number, p: Uint8Array) {
    const start = new Uint8Array(63);
    start[0] = 0x21;
    await this.tr().sendOutputReport(9, start);
    await this.wait(5);
    await this.tr().sendFeatureReport(report, p);
    await this.wait(5);
    const end = new Uint8Array(63);
    end[0] = 0x22;
    await this.tr().sendOutputReport(9, end);
    await this.wait(report === 0x14 ? 10 : 5);
  }

  private configure(
    mode: number,
    color: Rgb,
    brightness: number,
    random = false,
    left = false,
    speed = 0,
  ) {
    const p = new Uint8Array(116);
    p[0] = 1;
    p[5] = mode;
    p.set([color.r, color.g, color.b, +random, +left, speed, brightness], 6 + 9 * mode);
    const sum = p.reduce((total, v) => total + v, 0x4a9e + 0x14);
    new DataView(p.buffer).setUint16(114, sum, true);
    this.direct = undefined;
    return this.transaction(0x14, p);
  }

  protected override sendEffect(c: RgbConfig) {
    if (c.effect < FIRST_BUILT_IN) return super.sendEffect(c);
    const i = c.effect - FIRST_BUILT_IN;
    const use = effects[i]!.controls;
    return this.configure(
      modes[i]!,
      c.color,
      c.brightness,
      !use.color || (use.colorful && c.colorful),
      use.direction.length > 0 && c.direction === 'left',
      use.speed ? 4 - c.speed : 0,
    );
  }

  protected async writeColors(frame: Rgb[], brightness: number) {
    const transport = this.tr();
    if (this.direct?.transport !== transport || this.direct.brightness !== brightness) {
      await this.configure(9, frame[0]!, brightness);
      this.direct = { transport, brightness };
    }
    const p = new Uint8Array(360);
    frame.forEach(({ r, g, b }, i) => {
      p[i] = r;
      p[120 + i] = g;
      p[240 + i] = b;
    });
    await this.transaction(0x20, p);
  }
}

export const aocGk500Protocol = defineDirect({
  id,
  name: model,
  reference: source,
  builtInEffects: true,
  ids: [0x1178, 0x1229].map((productId) => ({ vendorId, productId, model })),
  channelText: 'FF19:FF19 output 09 (63 B), features 14 (116 B) and 20 (360 B)',
  channel: (c) =>
    c.usagePage === 0xff19 &&
    c.usage === 0xff19 &&
    c.outputReports.some((r) => r.reportId === 9 && r.size === 63) &&
    c.featureReports.some((r) => r.reportId === 0x14 && r.size === 116) &&
    c.featureReports.some((r) => r.reportId === 0x20 && r.size === 360),
  make: (g, i, name, o) =>
    new Gk500(
      g,
      i,
      {
        protocolId: id,
        protocolName: name,
        model,
        source,
        leds,
        size: 'full',
        evidence: Evidence.INFERRED,
        canRelease: false,
        effects: [...frameEffects, ...effects],
        brightness: { min: 0, max: 3 },
        speed: { min: 1, max: 3 },
      },
      o,
    ),
});

export const aocGk500Simulator = (productId = 0x1178) =>
  new DirectSimulator(
    { vendorId, productId, productName: model },
    {
      usagePage: 0xff19,
      usage: 0xff19,
      inputReports: [],
      outputReports: [{ reportId: 9, size: 63 }],
      featureReports: [
        { reportId: 0x14, size: 116 },
        { reportId: 0x20, size: 360 },
      ],
    },
  );
