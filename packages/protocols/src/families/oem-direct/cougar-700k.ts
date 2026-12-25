import { Evidence, PLANE_DIRECTIONS, planeDirection, sleep } from '@openkey/core';
import type { EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import type { DirectSpec } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect } from './protocols.js';
import type { DriverOpts } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const id = 'cougar-700k';
const model = 'Cougar 700K EVO';
const source = OPENRGB('CougarKeyboardController');
const identity = { vendorId: 0x060b, productId: 0x7010 };
const table = [
  'Esc=0 F1=9 F2=18 F3=27 F4=36 F5=45 F6=54 F7=63 F8=72 F9=81',
  'F10=90 F11=99 F12=108 PrtSc=117 ScrLk=126 Pause=15',
  'PlayPause=135 VolumeDown=140 VolumeUp=141 Mute=142',
  '`=1 1=10 2=19 3=28 4=37 5=46 6=55 7=64 8=73 9=82',
  '0=91 -=100 ==109 Backspace=127 Ins=128 Home=24 PgUp=33',
  'NumLock=42 KP/=51 KP*=60 KP-=69',
  'Tab=2 Q=11 W=20 E=29 R=38 T=47 Y=56 U=65 I=74 O=83 P=92',
  '[=101 ]=110 \\=119 Del=129 End=78 PgDn=87',
  'KP7=96 KP8=105 KP9=16 KP+=25',
  'Caps=3 A=12 S=21 D=30 F=39 G=48 H=57 J=66 K=75 L=84',
  ";=93 '=102 Enter=120 KP4=34 KP5=43 KP6=52",
  'LShift=4 Z=22 X=31 C=40 V=49 B=58 N=67 M=76 ,=85 .=94',
  '/=103 RShift=121 Up=130 KP1=70 KP2=79 KP3=88 KPEnter=106',
  'LCtrl=5 LWin=14 LAlt=23 Space=50 RAlt=86 RWin=95 Fn=104 RCtrl=113',
  'Left=122 Down=131 Right=132 KP0=133 KP.=97',
  'G1=147 G2=148 G3=149 G4=150 G5=151',
].join(' ');
const leds = ledSlots(table, 152);
const order = table.split(' ').map((entry) => Number(entry.slice(entry.lastIndexOf('=') + 1)));
const media = ['PlayPause', 'VolumeDown', 'VolumeUp', 'Mute'];

// Horizontal and vertical scans have no equivalent in Direction.
const modes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 7, 7];
const effects: EffectDescriptor[] = [
  'Static',
  'Breathing',
  'Spectrum Cycle',
  'Reactive',
  'Wave',
  'Ripple',
  'Star',
  'Scan',
  'Rhythm',
  'Rain',
  'Snake',
  'Off',
  'Scan (horizontal)',
  'Scan (vertical)',
].map((name, i) => ({
  id: FIRST_BUILT_IN + i,
  name,
  controls: {
    color: i !== 2 && i !== 11,
    colorful: ![0, 2, 11].includes(i),
    brightness: i !== 11,
    speed: i !== 0 && i !== 11,
    direction: i === 4 || i === 7 ? [...PLANE_DIRECTIONS] : [],
  },
}));

class Cougar extends DirectLightingDriver {
  private readonly wait: typeof sleep;

  constructor(g: HidDeviceGroup, i: HidInterfaceInfo, spec: DirectSpec, o: DriverOpts) {
    super(g, i, spec, o);
    this.wait = o.sleep ?? sleep;
  }

  protected async takeControl() {}

  protected async sendFrame(frame: Rgb[]) {
    for (let start = 0; start < order.length; start += 14) {
      const p = new Uint8Array(64);
      const flag = !start ? 1 : start + 14 >= order.length ? 3 : 2;
      p.set([0x14, 0x2c, 11, 0, 255, 100, 0, flag]);
      order.slice(start, start + 14).forEach((address, i) => {
        const { r, g, b } = frame[address]!;
        p.set([address, r, g, b], 8 + 4 * i);
      });
      await this.tr().sendOutputReport(0, p);
      await this.wait(1);
    }
  }

  protected override sendEffect(c: RgbConfig) {
    const i = c.effect - FIRST_BUILT_IN;
    const mode = modes[i]!;
    const use = effects[i]!.controls;
    const random = use.colorful && c.colorful;
    const selector = mode === 2 ? 1 : !random ? 0 : mode === 4 || mode === 8 ? 2 : 1;
    let direction = i === 12 ? 11 : i === 13 ? 12 : 0;
    if (use.direction.length)
      direction = { left: 4, right: 0, up: 6, down: 2 }[planeDirection(c.direction)];
    const p = new Uint8Array(64);
    p.set([
      0x14,
      0x2c,
      mode,
      0,
      use.speed ? 11 - c.speed : 0,
      use.brightness ? c.brightness : 0,
      selector,
      direction,
    ]);
    const { r, g, b } = c.color;
    if ([4, 5, 7].includes(mode)) {
      if (mode === 4) p[8] = 2;
      // Scaling all channels changes only HSV value.
      const levels = mode === 4 && !random ? [1, 2, 8, 2, 1] : [1];
      p[9] = levels.length;
      levels.forEach((divisor, j) => {
        const rgb = [r, g, b].map((v) => Math.round(v / divisor));
        p.set([(j + 1) * Math.floor(100 / levels.length), ...rgb], 10 + 4 * j);
      });
    } else if (use.color) p.set([r, g, b], 9);
    return this.tr().sendOutputReport(0, p);
  }
}

export const cougar700kProtocol = defineDirect({
  id,
  name: model,
  ids: [{ ...identity, model }],
  reference: source,
  builtInEffects: true,
  channel: (c) =>
    c.usagePage === 0xff00 &&
    c.usage === 1 &&
    c.outputReports.some((r) => r.reportId === 0 && r.size === 64),
  channelText: 'FF00:0001 output report 0 (64 B)',
  make(g, i, name, o) {
    const layout = ansiLayout({
      id,
      name,
      source,
      size: 'full',
      rightMods: 'win',
      light: (key) => leds.indexOf(key === 'Menu' ? 'Fn' : key),
      extraKeys: media.map((key, j) => ({
        name: key,
        label: ['Play', 'Vol−', 'Vol+', 'Mute'][j]!,
        usage: 0,
        x: 18.5 + j,
        y: 0,
      })),
    });
    Object.assign(
      layout.keys.find((k) => k.id === 'Menu')!,
      { id: 'Fn', label: 'Fn', usage: 0 },
    );
    layout.keys.forEach((k) => {
      k.x += 1.25;
    });
    layout.width += 1.25;
    for (let j = 0; j < 5; j++) {
      const key = `G${j + 1}`;
      layout.keys.push({
        id: key,
        label: key,
        slot: 147 + j,
        light: 147 + j,
        usage: 0,
        x: 0,
        y: j + 1.25,
        w: 1,
        h: 1,
      });
    }
    return new Cougar(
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
        canRelease: false,
        effects,
        brightness: { min: 0, max: 100 },
        speed: { min: 1, max: 10 },
      },
      o,
    );
  },
});

export const cougar700kSimulator = () =>
  new DirectSimulator(
    { ...identity, productName: model },
    {
      usagePage: 0xff00,
      usage: 1,
      inputReports: [],
      outputReports: [{ reportId: 0, size: 64 }],
      featureReports: [],
    },
  );
