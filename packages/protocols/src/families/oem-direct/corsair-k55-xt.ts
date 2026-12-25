import { Evidence, PLANE_DIRECTIONS, planeDirection } from '@openkey/core';
import type { EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const id = 'corsair-k55-xt';
const model = 'Corsair K55 RGB PRO XT';
const source = OPENRGB('CorsairPeripheralController/CorsairK55RGBPROXTController');
const identity = { vendorId: 0x1b1c, productId: 0x1ba1 };
const leds = ledSlots(
  [
    'A=0 B=1 C=2 D=3 E=4 F=5 G=6 H=7 I=8 J=9 K=10 L=11 M=12',
    'N=13 O=14 P=15 Q=16 R=17 S=18 T=19 U=20 V=21 W=22 X=23 Y=24 Z=25',
    '1=26 2=27 3=28 4=29 5=30 6=31 7=32 8=33 9=34 0=35',
    'Enter=36 Esc=37 Backspace=38 Tab=39 Space=40 -=41 ==42',
    "[=43 ]=44 ISO#=46 ;=47 '=48 `=49",
    ',=50 .=51 /=52 Caps=53',
    'F1=54 F2=55 F3=56 F4=57 F5=58 F6=59 F7=60 F8=61 F9=62 F10=63 F11=64 F12=65',
    'PrtSc=66 ScrLk=67 Pause=68 Ins=69 Home=70 PgUp=71',
    'Del=72 End=73 PgDn=74 Right=75 Left=76 Down=77 Up=78',
    'NumLock=79 KP/=80 KP*=81 KP-=82 KP+=83 KPEnter=84',
    'KP1=85 KP2=86 KP3=87 KP4=88 KP5=89 KP6=90 KP7=91 KP8=92 KP9=93',
    'KP0=94 KP.=95 ISO\\=96 Menu=97',
    'LCtrl=101 LShift=102 LAlt=103 LWin=104 RCtrl=105 RShift=106 RAlt=107',
    'Fn=118 G1=127 G2=128 G3=129 G4=130 G5=131 G6=132',
  ].join(' '),
  137,
);

const filler = [
  0x70, 0x6e, 0x4e, 0x4d, 0x4c, 0x65, 0x6f, 0x2c, 0x4b, 0x4a, 0x49, 0x48, 0x47, 0x46, 0x45, 0x05,
  0x19, 0x06, 0x1b, 0x1d, 0x64, 0x6a, 0x34, 0x6b, 0x6c, 0x69, 0x38, 0x37, 0x36, 0x10, 0x11, 0x16,
  0x04, 0x39, 0x2f, 0x13, 0x12, 0x0c, 0x18, 0x33, 0x0f, 0x0e, 0x0d, 0x0b, 0x0a, 0x09, 0x07, 0x27,
  0x7a, 0x26, 0x25, 0x24, 0x23, 0x22, 0x21, 0x20, 0x1c, 0x17, 0x15, 0x08, 0x1a, 0x14, 0x2b, 0x2d,
  0x3f, 0x3e, 0x3d, 0x3c, 0x3b, 0x3a, 0x29, 0x1f, 0x1e, 0x35, 0x44, 0x43, 0x42, 0x41, 0x40, 0x62,
  0x00, 0x5b, 0x5a, 0x59, 0x5e, 0x5d, 0x5c, 0x88, 0x87, 0x86, 0x85, 0x84, 0x83, 0x63, 0x53, 0x4f,
  0x61, 0x60, 0x5f, 0x58, 0x57, 0x56, 0x55, 0x54, 0x2a, 0x2e, 0x28, 0x32, 0x30, 0x51, 0x50, 0x52,
  0x6d,
];
const codes = [
  0x207e, 0xad4f, 0xa5fa, 0x7bff, 0xb94c, 0xa07e, 0xab87, 0x0022, 0xb1f9, 0x09a2, 0x90c0,
];
const effects: EffectDescriptor[] = [
  'Static',
  'Color Pulse',
  'Color Shift',
  'Color Wave',
  'Rainbow Wave',
  'Rain',
  'Spiral',
  'Water Color',
  'Type Key',
  'Type Ripple',
  'Visor',
].map((name, i): EffectDescriptor => {
  const color = ![4, 6, 7].includes(i);
  const dual = color && i !== 0;
  return {
    id: FIRST_BUILT_IN + i,
    name,
    controls: {
      color,
      color2: dual,
      colorful: dual,
      brightness: false,
      speed: i !== 0,
      direction: i === 6 ? ['left', 'right'] : i === 3 || i === 4 ? [...PLANE_DIRECTIONS] : [],
    },
  };
});

class K55 extends DirectLightingDriver {
  private send(...bytes: number[]) {
    const p = new Uint8Array(64);
    p.set(bytes);
    return this.tr().sendOutputReport(0, p);
  }

  protected async takeControl() {
    await this.send(8, 1, 3, 0, 2);
    await this.send(8, 2, 0x5f);
    await this.send(8, 13, 0, 1);
  }

  protected override releaseControl() {
    return this.send(8, 1, 3, 0, 1);
  }

  protected async sendFrame(frame: Rgb[]) {
    const bank = (['r', 'g', 'b'] as const).flatMap((component) => frame.map((c) => c[component]));
    await this.send(8, 6, 0, 0x9b, 1, 0, 0, 0, 0, 0, 0, ...bank.slice(0, 53));
    for (let i = 53; i < bank.length; i += 61) {
      await this.send(8, 7, 0, ...bank.slice(i, i + 61));
    }
  }

  protected override async sendEffect(c: RgbConfig) {
    const i = c.effect - FIRST_BUILT_IN;
    const code = codes[i]!;
    const use = effects[i]!.controls;
    const random = use.colorful && c.colorful;
    const selector = i === 7 ? 3 : random ? 2 : use.color ? 1 : 0;
    const colors: Rgb[] = [];
    if (i === 7) colors.push({ r: 255, g: 255, b: 255 });
    if (selector === 1) {
      colors.push(c.color);
      if (use.color2) colors.push(c.color2 ?? c.color);
    }
    let dir = 0;
    if (i === 5) dir = 1;
    else if (i === 10) dir = 4;
    else if (i === 6) dir = c.direction === 'left' ? 7 : 6;
    else if (use.direction.length)
      dir = { down: 1, up: 2, right: 4, left: 5 }[planeDirection(c.direction)];
    const body = [
      0x78 + 4 * colors.length,
      0,
      0,
      0,
      code & 255,
      code >> 8,
      selector,
      use.speed ? c.speed : 0,
      dir,
      0,
      colors.length,
      ...colors.flatMap(({ r, g, b }) => [255, b, g, r]),
      ...filler,
    ];
    await this.takeControl();
    await this.send(8, 13, 1, 0x61, 0x6d);
    await this.send(8, 9, 1);
    await this.send(8, 6, 1, ...body.slice(0, 61));
    await this.send(8, 7, 1, ...body.slice(61, 122));
    await this.send(8, 7, 1, ...body.slice(122));
    await this.send(8, 5, 1, 1);
    await this.releaseControl();
  }
}

export const corsairK55XtProtocol = defineDirect({
  id,
  name: model,
  ids: [{ ...identity, model }],
  reference: source,
  canRelease: true,
  builtInEffects: true,
  channel: (c) =>
    c.usagePage === 0xff42 && c.outputReports.some((r) => r.reportId === 0 && r.size === 64),
  limitations: ['Whether higher speed settings produce faster effects is unconfirmed.'],
  channelText: 'FF42 output report 0 (64 B)',
  make(g, i, name, o) {
    const layout = ansiLayout({
      id,
      name,
      source,
      size: 'full',
      light: (key) => (leds.includes(key) ? leds.indexOf(key) : null),
    });
    layout.keys.forEach((k) => {
      k.x += 1.25;
    });
    layout.width += 1.25;
    for (let j = 0; j < 6; j++) {
      const key = `G${j + 1}`;
      layout.keys.push({
        id: key,
        label: key,
        slot: 127 + j,
        light: 127 + j,
        usage: 0,
        x: 0,
        y: j ? j + 0.25 : 0,
        w: 1,
        h: 1,
      });
    }
    return new K55(
      g,
      i,
      {
        protocolId: id,
        protocolName: name,
        model,
        source,
        leds,
        size: 'full',
        layout,
        evidence: Evidence.INFERRED,
        canRelease: true,
        keepAliveMs: 45000,
        speed: { min: 3, max: 5 },
        effects,
      },
      o,
    );
  },
});

export const corsairK55XtSimulator = () =>
  new DirectSimulator(
    { ...identity, productName: model },
    {
      usagePage: 0xff42,
      usage: 1,
      inputReports: [],
      outputReports: [{ reportId: 0, size: 64 }],
      featureReports: [],
    },
  );
