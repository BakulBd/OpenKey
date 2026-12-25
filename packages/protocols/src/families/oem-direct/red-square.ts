import { Evidence, PLANE_DIRECTIONS, planeDirection, sleep } from '@openkey/core';
import type { EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect } from './protocols.js';
import type { DriverOpts } from './protocols.js';

const rows = [
  'Esc=0 F1=1 F2=2 F3=3 F4=4 F5=5 F6=6 F7=7 F8=8 F9=9 F10=10 F11=11 F12=12 PrtSc=13 ScrLk=14 Pause=15',
  '`=16 1=17 2=18 3=19 4=20 5=21 6=22 7=23 8=24 9=25 0=26 -=27 ==28 Backspace=29 Ins=30 Home=31 PgUp=32',
  'Tab=37 Q=38 W=39 E=40 R=41 T=42 Y=43 U=44 I=45 O=46 P=47 [=48 ]=49 Enter=50 Del=51 End=52 PgDn=53',
  "Caps=58 A=59 S=60 D=61 F=62 G=63 H=64 J=65 K=66 L=67 ;=68 '=69 \\=70",
  'LShift=75 Z=77 X=78 C=79 V=80 B=81 N=82 M=83 ,=84 .=85 /=86 RShift=88 Up=89',
  'LCtrl=94 LWin=95 LAlt=96 Space=98 RAlt=100 Fn=101 Menu=102 RCtrl=103 Left=104 Down=105 Right=106',
].join(' ');
export const KEYROX_LEDS = ledSlots(rows, 107);

const id = 'red-square-keyrox';
const name = 'Red Square Keyrox TKL';
const source = OPENRGB('RedSquareKeyroxController');
const effects: EffectDescriptor[] = [
  'Wave',
  'Const',
  'Breathe',
  'Heartrate',
  'Point',
  'Winnower',
  'Stars',
  'Spectrum',
  'Plumflower',
  'Shoot',
  'Ambilight Rotate',
  'Ripple',
  'Custom',
].map((name, mode) => {
  const color = ![0, 5, 7, 10, 12].includes(mode);
  return {
    name,
    id: FIRST_BUILT_IN + mode,
    controls: {
      color,
      colorful: color && mode !== 1,
      brightness: true,
      speed: mode !== 1 && mode !== 12,
      direction: mode === 0 ? [...PLANE_DIRECTIONS] : [5, 10].includes(mode) ? ['up', 'down'] : [],
    },
  };
});

class KeyroxDriver extends DirectLightingDriver {
  private readonly pause: typeof sleep;

  constructor(g: HidDeviceGroup, i: HidInterfaceInfo, model: string, o: DriverOpts) {
    super(
      g,
      i,
      {
        protocolId: id,
        protocolName: name,
        model,
        source,
        evidence: Evidence.INFERRED,
        leds: KEYROX_LEDS,
        size: 'tkl',
        canRelease: false,
        effects,
        brightness: { min: 0, max: 127 },
        speed: { min: 0, max: 4 },
      },
      o,
    );
    this.pause = o.sleep ?? sleep;
  }

  private async send(data: Uint8Array) {
    await this.tr().sendFeatureReport(0, data);
    await this.pause(10);
  }

  private select(mode: number) {
    const p = new Uint8Array(520);
    p.set([1, 0, 4, 0, mode], 4);
    return this.send(p);
  }

  protected override takeControl() {
    return this.select(12);
  }

  protected override async sendEffect(c: RgbConfig) {
    const mode = c.effect - FIRST_BUILT_IN;
    await this.select(mode);
    if (mode === 12) {
      const colors = await this.getPerKeyRgb();
      const frame = KEYROX_LEDS.map((_, i) => colors[i] ?? { r: 0, g: 0, b: 0 });
      return this.sendFrame(frame, Math.round((c.brightness * 255) / 127));
    }
    const { controls } = effects[mode]!;
    const p = new Uint8Array(520);
    let flags = controls.speed ? c.speed : 0;
    if (mode === 0) {
      flags |= { right: 0, left: 16, up: 32, down: 48 }[planeDirection(c.direction, 'right')];
    }
    if (mode === 5 || mode === 10) flags |= c.direction === 'down' ? 0xb0 : 0xa0;
    const random = controls.colorful && c.colorful;
    if (mode === 7 || random) flags |= 0x80;
    p.set([9, 0, 5, mode, c.brightness, 255, flags, controls.speed ? 255 : 0], 4);
    if (controls.color && !random) p.set([c.color.r, c.color.g, c.color.b], 11);
    await this.send(p);
  }

  protected override sendFrame(frame: Rgb[], brightness = 255) {
    const p = new Uint8Array(520);
    p.set([0xb0, 1, 7], 4);
    frame.forEach(({ r, g, b }, i) => {
      if (KEYROX_LEDS[i]) p.set([r, g, b, brightness], 8 + 4 * i);
    });
    return this.send(p);
  }
}

const channel = {
  usagePage: 0xff00,
  usage: 2,
  inputReports: [],
  outputReports: [],
  featureReports: [{ reportId: 0, size: 520 }],
};
export const redSquareKeyroxProtocol = defineDirect({
  id,
  name,
  reference: source,
  builtInEffects: true,
  ids: [
    { vendorId: 0x1a2c, productId: 0x1511, model: name },
    { vendorId: 0x1a2c, productId: 0x2511, model: name + ' V2' },
  ],
  channel: (c) =>
    c.usagePage === 0xff00 &&
    c.usage === 2 &&
    c.featureReports.some((r) => r.reportId === 0 && r.size === 520),
  channelText: 'FF00:0002 feature 0 (520 B)',
  make: (g, i, m, o) => new KeyroxDriver(g, i, m, o),
});

export function createKeyroxSimulator(productId = 0x1511) {
  const identity = { vendorId: 0x1a2c, productId, productName: name };
  const device = new MockHidDevice(identity, [
    {
      info: { collections: [channel] },
      behavior: { onFeatureSet: () => undefined },
    },
  ]);
  return { device };
}
