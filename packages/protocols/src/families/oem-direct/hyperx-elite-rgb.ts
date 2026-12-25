import { Evidence, sleep } from '@openkey/core';
import type { EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import type { DirectSpec } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { HYPERX_LIMITATIONS, HYPERX_REFRESH_MS, OPENRGB, defineDirect } from './protocols.js';
import type { DriverOpts } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const id = 'hyperx-elite-rgb';
const model = 'HyperX Alloy Elite RGB';
const source = OPENRGB('HyperXKeyboardController/HyperXAlloyEliteController');
const identity = { vendorId: 0x0951, productId: 0x16be };
const media = ['Previous', 'PlayPause', 'Next', 'Mute'];
const leds = ledSlots(
  [
    'Esc=7 `=8 Tab=9 Caps=10 LShift=11 LCtrl=12 F12=13',
    '==14 F9=15 9=16 O=17 L=18 ,=19 Menu=20 ISOEnter=21 Left=22',
    'F1=23 1=24 Q=25 A=26 ISO\\=27 LWin=28 PrtSc=29',
    'F10=31 0=32 P=33 ;=34 .=35 Enter=37 Down=38',
    'F2=39 2=40 W=41 S=42 Z=43 LAlt=44 ScrLk=45 Backspace=46',
    "F11=47 -=48 [=49 '=50 /=51 Right=54",
    'F3=55 3=56 E=57 D=58 X=59 Pause=61 Del=62 KP7=64',
    'NumLock=67 KP6=68 F4=71 4=72 R=73 F=74 C=75 Space=76 Ins=77 End=78',
    'KP8=80 KP/=83 KP1=84 F5=87 5=88 T=89 G=90 V=91 Home=93 PgDn=94',
    'KP9=96 KP*=99 KP2=100 F6=103 6=104 Y=105 H=106 B=107 PgUp=109',
    'RShift=110 KP-=115 KP3=116 F7=119 7=120 U=121 J=122 N=123',
    'RAlt=124 ]=125 RCtrl=126 KP4=128 KP+=131 KP0=132',
    'F8=135 8=136 I=137 K=138 M=139 RWin=140 \\=141 Up=142',
    'KP5=144 KPEnter=147 KP.=148',
  ].join(' '),
  149,
);
const strip = Array.from({ length: 18 }, (_, i) => leds.length + i);
const extended = [
  [7, 40, 56],
  [71, 39, 55],
  [135, 119, 103],
  [8, 24, 57],
  [136, 120, 104],
  [9, 25, 41],
  [137, 121, 105],
  [10, 26, 42],
  [138, 122, 106],
  [11, 27, 43],
  [139, 123, 107],
  [12, 28, 44],
  [140, 124, 108],
  [13, 29, 45],
  [142, 109, 93],
  [141, 125, 92],
  [14, 30, 46],
  [78, 110, 94],
  [145, 129, 113],
  [18, 34, 50],
  [146, 130, 114],
  [17, 33, 49],
] as const;
const slots = [...leds, ...strip.map(() => ''), ...media];
const effects: EffectDescriptor[] = ['Static', 'Wave', 'Breathing', 'Static (per-key)'].map(
  (name, i): EffectDescriptor => ({
    id: FIRST_BUILT_IN + i,
    name,
    controls: {
      color: i === 0 || i === 2,
      color2: i === 2,
      colorful: i === 2,
      brightness: false,
      speed: i === 1 || i === 2,
      direction: i === 1 ? ['left', 'right'] : [],
    },
  }),
);

class Elite extends DirectLightingDriver {
  private readonly wait: typeof sleep;

  constructor(g: HidDeviceGroup, i: HidInterfaceInfo, spec: DirectSpec, o: DriverOpts) {
    super(g, i, spec, o);
    this.wait = o.sleep ?? sleep;
  }

  private async mode(value: number, speed = 0, left = false, colors: Rgb[] = []) {
    const p = new Uint8Array(263);
    p.set([2, 1]);
    p.set([1, value], 8);
    p.fill(+left, 12, 14);
    p.fill(255, 26, 34);
    colors.forEach(({ r, g, b }, i) => {
      const offset = 40 + i + Number(colors.length === 2);
      p[offset] = r;
      p[offset + 24] = g;
      p[offset + 48] = b;
    });
    p.set([9, 9, 5, 5, 6, 5, speed, 9], 106);
    p.fill(colors.length ? colors.length - 1 : 2, 114, 122);
    await this.tr().sendFeatureReport(7, p);
    await this.wait(100);
  }

  protected takeControl() {
    return this.mode(1);
  }

  protected override async sendEffect(c: RgbConfig) {
    const i = c.effect - FIRST_BUILT_IN;
    if (i === 1) return this.mode(0, c.speed, c.direction === 'left');
    if (i === 2) {
      const { color, color2 } = c;
      const distinct =
        color2 && (color2.r !== color.r || color2.g !== color.g || color2.b !== color.b);
      const colors = c.colorful ? [] : distinct ? [color, color2] : [color];
      return this.mode(2, c.speed, false, colors);
    }
    const custom = await this.getPerKeyRgb();
    await this.mode(1);
    await this.sendFrame(
      slots.map((key, k) => (i === 0 ? c.color : (key && custom[k]) || { r: 0, g: 0, b: 0 })),
      true,
    );
  }

  protected async sendFrame(frame: Rgb[], profile = false) {
    const report = (n: number) => {
      const p = new Uint8Array(263);
      p.set(profile ? [6, 1, n] : [0x16, n, 0xa0]);
      return p;
    };
    for (const [i, component] of (['r', 'g', 'b'] as const).entries()) {
      const p = report(i + 1);
      leds.forEach((key, k) => {
        if (key) p[k] = frame[k]![component];
      });
      await this.tr().sendFeatureReport(7, p);
      await this.wait(5);
    }
    const p = report(4);
    extended.forEach(([r, g, b], i) => {
      const color = frame[leds.length + i]!;
      p[r] = color.r;
      p[g] = color.g;
      p[b] = color.b;
    });
    await this.tr().sendFeatureReport(7, p);
  }
}

export const hyperxEliteRgbProtocol = defineDirect({
  id,
  name: model,
  reference: source,
  ids: [{ ...identity, model }],
  builtInEffects: true,
  limitations: [
    ...HYPERX_LIMITATIONS,
    'Whether higher speed settings produce faster effects is unconfirmed.',
  ],
  channel: (c) =>
    c.usagePage === 0xff01 && c.featureReports.some((r) => r.reportId === 7 && r.size === 263),
  channelText: 'FF01 feature report 7 (263 B)',
  make: (g, i, name, o) =>
    new Elite(
      g,
      i,
      {
        protocolId: id,
        protocolName: name,
        model,
        source,
        size: 'full',
        leds: slots,
        evidence: Evidence.INFERRED,
        canRelease: false,
        keepAliveMs: HYPERX_REFRESH_MS,
        solidExtras: strip,
        effects,
        speed: { min: 0, max: 9 },
        layout: ansiLayout({
          id,
          name,
          source,
          size: 'full',
          rightMods: 'win',
          light: (key) => slots.indexOf(key),
          extraKeys: media.map((key, j) => ({
            name: key,
            label: ['Prev', 'Play', 'Next', 'Mute'][j]!,
            usage: 0,
            x: 18.5 + j,
            y: 0,
          })),
        }),
      },
      o,
    ),
});

export const hyperxEliteRgbSimulator = () =>
  new DirectSimulator(
    { ...identity, productName: model },
    {
      usagePage: 0xff01,
      usage: 1,
      inputReports: [],
      outputReports: [],
      featureReports: [{ reportId: 7, size: 263 }],
    },
  );
