import { Evidence, ProtocolError } from '@openkey/core';
import type { Direction, EffectDescriptor, KeyboardLayout, Rgb, RgbConfig } from '@openkey/core';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect, notKeyboard } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const LENOVO_VID = 0x17ef;

// ---------------------------------------------------------------- Lenovo Legion K500

const K500_SOURCE = OPENRGB('LenovoK500Controller');
const K500_FEATURE_BYTES = 8;
const K500_OUTPUT_BYTES = 64;
const K500_MASK_BITS = 128;

/** Bit index in the 16-byte K500 custom mask for each of the 104 ANSI keys. */
const K500_TABLE = [
  'Esc=0 F1=1 F2=2 F3=3 F4=4 F5=5 F6=6 F7=7 F8=8 F9=9 F10=10 F11=11 F12=12',
  'PrtSc=13 ScrLk=14 Pause=15 `=16 1=17 2=18 3=19 4=20 5=21 6=22 7=23',
  '8=24 9=25 0=26 -=27 ==28 Backspace=29 Ins=30 Home=31',
  'Tab=32 Q=33 W=34 E=35 R=36 T=37 Y=38 U=39 I=40 O=41 P=42 [=43 ]=44 \\=45',
  'Del=46 End=47 Caps=48 A=49 S=50 D=51 F=52 G=53 H=54 J=55 K=56 L=57',
  ";=58 '=59 Enter=60 PgUp=62 PgDn=63",
  'LShift=64 Z=65 X=66 C=67 V=68 B=69 N=70 M=71 ,=72 .=73 /=74 RShift=75',
  'Up=78 Right=79 LCtrl=80 LWin=81 LAlt=82 Space=85 RAlt=88 RWin=89 Menu=90',
  'RCtrl=91 Left=94 Down=95 NumLock=96 KP7=97 KP4=98 KP1=99 KP0=100',
  'KP/=101 KP8=102 KP5=103 KP2=104 KP*=105 KP9=106 KP6=107 KP3=108',
  'KP.=109 KP-=112 KP+=113 KPEnter=115',
].join(' ');

export const K500_LEDS: readonly string[] = ledSlots(K500_TABLE, K500_MASK_BITS);

const K500_PREAMBLE = new Uint8Array([0x14, 0x00, 0x5a, 0x00, 0x00, 0x00, 0x00, 0x00]);

/** Default palette bytes placed at payload offsets 16–45 before colour overrides. */
export const K500_DEFAULT_PALETTE: readonly number[] = [
  0xff, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0x00, 0x00, 0xff, 0x00, 0x00, 0x00, 0x00, 0xff, 0x00,
  0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0xff, 0x00, 0x00, 0x00, 0xff, 0xff, 0x00,
];

interface K500EffectMeta {
  readonly descriptor: EffectDescriptor;
  readonly wireId: number;
  readonly colors: 0 | 1 | 2;
}

const k500Controls = (colors: 0 | 1 | 2) => ({
  color: colors >= 1,
  ...(colors === 2 ? { color2: true } : {}),
  colorful: false,
  brightness: true,
  speed: true,
  direction: [],
});

const k500Entry = (
  offset: number,
  wireId: number,
  name: string,
  colors: 0 | 1 | 2,
): K500EffectMeta => ({
  descriptor: { id: FIRST_BUILT_IN + offset, name, controls: k500Controls(colors) },
  wireId,
  colors,
});

const K500_EFFECT_TABLE: readonly K500EffectMeta[] = [
  k500Entry(0, 0x01, 'Static', 1),
  k500Entry(1, 0x02, 'Spiral', 0),
  k500Entry(2, 0x03, 'Laser', 0),
  k500Entry(3, 0x04, 'Drifting', 0),
  k500Entry(4, 0x05, 'Fading Trace', 1),
  k500Entry(5, 0x07, 'Breathing', 1),
  k500Entry(6, 0x08, 'Breathing Rainbow', 0),
  k500Entry(7, 0x09, 'Starlight', 1),
  k500Entry(8, 0x0a, 'Starlight Dual Colors', 2),
  k500Entry(9, 0x0b, 'Surfing', 0),
];

export const K500_EFFECTS: readonly EffectDescriptor[] = K500_EFFECT_TABLE.map((e) => e.descriptor);

export class LenovoK500Driver extends DirectLightingDriver {
  private async sendMode(payload: Uint8Array): Promise<void> {
    await this.tr().sendFeatureReport(0, K500_PREAMBLE);
    await this.tr().sendOutputReport(0, payload);
  }

  protected async takeControl(): Promise<void> {
    // Each mode/custom update sends its own feature preamble and output report.
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    let shared: Rgb | null = null;
    for (let i = 0; i < frame.length; i++) {
      const c = frame[i];
      if (!c || (c.r === 0 && c.g === 0 && c.b === 0)) continue;
      if (!shared) {
        shared = c;
      } else if (c.r !== shared.r || c.g !== shared.g || c.b !== shared.b) {
        throw new ProtocolError(
          'This keyboard lights its keys in one colour at a time. Give all lit keys the same colour.',
        );
      }
    }

    const p = new Uint8Array(K500_OUTPUT_BYTES);
    p[0] = 0x01;
    p[1] = 0x06; // Custom mode: single shared colour + 104 enable bits.
    p[2] = 0x02; // Full hardware brightness; solid mode scales RGB itself.
    p[3] = 0x03;
    p.set(K500_DEFAULT_PALETTE, 16);
    p[16] = shared?.r ?? 0;
    p[17] = shared?.g ?? 0;
    p[18] = shared?.b ?? 0;

    for (let i = 0; i < Math.min(frame.length, K500_MASK_BITS); i++) {
      const c = frame[i];
      if (!c || (c.r === 0 && c.g === 0 && c.b === 0)) continue;
      const byte = 48 + (i >> 3);
      p[byte] = (p[byte] ?? 0) | (1 << (i & 7));
    }
    await this.sendMode(p);
  }

  protected override async sendEffect(c: RgbConfig): Promise<void> {
    const meta = K500_EFFECT_TABLE.find((e) => e.descriptor.id === c.effect);
    if (!meta) throw new ProtocolError(`Effect ${c.effect} is not offered.`);

    const p = new Uint8Array(K500_OUTPUT_BYTES);
    p[0] = 0x01;
    p[1] = meta.wireId;
    p[2] = c.brightness & 0xff;
    p[3] = c.speed & 0xff;
    p.set(K500_DEFAULT_PALETTE, 16);
    if (meta.colors >= 1) {
      p[16] = c.color.r;
      p[17] = c.color.g;
      p[18] = c.color.b;
    }
    if (meta.colors === 2) {
      const second = c.color2 ?? c.color;
      p[20] = second.r;
      p[21] = second.g;
      p[22] = second.b;
    }
    await this.sendMode(p);
  }
}

export const lenovoK500Protocol = defineDirect({
  id: 'lenovo-k500',
  name: 'Lenovo Legion K500 (lighting)',
  ids: [{ vendorId: LENOVO_VID, productId: 0x60d5, model: 'Lenovo Legion K500' }],
  channel: (c) =>
    notKeyboard(c) &&
    c.featureReports.some((r) => r.reportId === 0 && r.size === K500_FEATURE_BYTES) &&
    c.outputReports.some((r) => r.reportId === 0 && r.size === K500_OUTPUT_BYTES),
  channelText: 'vendor feature report 0 (8 B) + output report 0 (64 B)',
  reference: K500_SOURCE,
  builtInEffects: true,
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'Per-key lighting shows one colour at a time (plus unlit keys); multi-colour frames are rejected.',
    'Effects and custom key masks are saved automatically by the keyboard.',
  ],
  make: (g, i, model, o) =>
    new LenovoK500Driver(
      g,
      i,
      {
        protocolId: 'lenovo-k500',
        protocolName: 'Lenovo Legion K500 lighting (feature + 64-byte output report)',
        model,
        leds: K500_LEDS,
        keysShareColor: true,
        size: 'full',
        rightMods: 'win',
        source: K500_SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: false,
        effects: K500_EFFECTS,
        brightness: { min: 0, max: 2 },
        speed: { min: 0, max: 3 },
      },
      o,
    ),
});

export function lenovoK500Simulator(): DirectSimulator {
  return new DirectSimulator(
    { vendorId: LENOVO_VID, productId: 0x60d5, productName: 'Lenovo Legion K500' },
    {
      usagePage: 0xff00,
      usage: 0x0001,
      inputReports: [],
      outputReports: [{ reportId: 0, size: K500_OUTPUT_BYTES }],
      featureReports: [{ reportId: 0, size: K500_FEATURE_BYTES }],
    },
  );
}

// ---------------------------------------------------------------- Lenovo Legion K510 Mini Pro

const K510_SOURCE = OPENRGB('LenovoK510Controller');
const K510_REPORT = 0x04;
const K510_BYTES = 63;

const K510_LAYOUT: KeyboardLayout = {
  id: 'lenovo-k510',
  name: 'Lenovo Legion K510 Mini Pro (whole keyboard)',
  width: 6,
  height: 2,
  keys: [
    { id: 'Keyboard', label: 'Keyboard', slot: 0, light: 0, usage: 0, x: 0, y: 0, w: 6, h: 2 },
  ],
  source: K510_SOURCE,
};

interface K510EffectMeta {
  readonly descriptor: EffectDescriptor;
  readonly wireId: number;
  readonly colorKind: 'rgb-or-auto' | 'auto-only' | 'none';
}

const k510Entry = (
  offset: number,
  wireId: number,
  name: string,
  speed: boolean,
  direction: readonly Direction[],
  colorKind: 'rgb-or-auto' | 'auto-only' | 'none',
): K510EffectMeta => ({
  descriptor: {
    id: FIRST_BUILT_IN + offset,
    name,
    controls: {
      color: colorKind === 'rgb-or-auto',
      colorful: colorKind === 'rgb-or-auto',
      brightness: true,
      speed,
      direction: [...direction],
    },
  },
  wireId,
  colorKind,
});

const LR: readonly Direction[] = ['left', 'right'];
const UD: readonly Direction[] = ['up', 'down'];

const K510_EFFECT_TABLE: readonly K510EffectMeta[] = [
  k510Entry(0, 0x01, 'Corrugated', true, LR, 'rgb-or-auto'),
  k510Entry(1, 0x02, 'Cloud', true, LR, 'rgb-or-auto'),
  k510Entry(2, 0x03, 'Serpentine', true, LR, 'rgb-or-auto'),
  k510Entry(3, 0x04, 'Spectrum Cycle', true, [], 'none'),
  k510Entry(4, 0x05, 'Breathing', true, [], 'rgb-or-auto'),
  k510Entry(5, 0x06, 'Static', false, [], 'rgb-or-auto'),
  k510Entry(6, 0x07, 'Reaction', true, [], 'rgb-or-auto'),
  k510Entry(7, 0x08, 'Ripples', true, [], 'rgb-or-auto'),
  k510Entry(8, 0x09, 'Traverse', true, [], 'rgb-or-auto'),
  k510Entry(9, 0x0a, 'Stars', true, [], 'rgb-or-auto'),
  k510Entry(10, 0x0b, 'Flowers', true, [], 'auto-only'),
  k510Entry(11, 0x0c, 'Rainbow Wave', true, UD, 'none'),
  k510Entry(12, 0x0d, 'Wave', true, [], 'rgb-or-auto'),
  k510Entry(13, 0x0e, 'Cartoon', true, [], 'rgb-or-auto'),
  k510Entry(14, 0x0f, 'Rain', true, [], 'rgb-or-auto'),
  k510Entry(15, 0x10, 'Scan', false, [], 'none'),
  k510Entry(16, 0x11, 'Surmount', false, [], 'none'),
  k510Entry(17, 0x12, 'Speed', true, LR, 'none'),
];

export const K510_EFFECTS: readonly EffectDescriptor[] = K510_EFFECT_TABLE.map((e) => e.descriptor);

export class LenovoK510Driver extends DirectLightingDriver {
  protected async takeControl(): Promise<void> {
    // Built-in effects only.
  }

  protected async sendFrame(): Promise<void> {
    throw new ProtocolError('Lenovo Legion K510 Mini Pro supports built-in effects only.');
  }

  protected override async sendEffect(c: RgbConfig): Promise<void> {
    const meta = K510_EFFECT_TABLE.find((e) => e.descriptor.id === c.effect);
    if (!meta) throw new ProtocolError(`Effect ${c.effect} is not offered.`);

    const p = new Uint8Array(K510_BYTES);
    p[2] = 0x06;
    p[3] = 0x38;
    p[8] = meta.wireId;
    p[9] = c.brightness & 0xff;
    // Wire speed runs 4 (slowest) down to 0 (fastest), default 2.
    p[10] = meta.descriptor.controls.speed ? 4 - c.speed : 2;
    const dirs = meta.descriptor.controls.direction;
    if (
      (dirs.includes('left') && c.direction === 'left') ||
      (dirs.includes('up') && c.direction === 'up')
    ) {
      p[11] = 0x01;
    }
    const useRgb = meta.colorKind === 'rgb-or-auto' && !c.colorful;
    p[12] = useRgb ? 0x00 : 0x01;
    if (useRgb) {
      p[13] = c.color.r;
      p[14] = c.color.g;
      p[15] = c.color.b;
    }
    await this.tr().sendOutputReport(K510_REPORT, p);
  }
}

export const lenovoK510Protocol = defineDirect({
  id: 'lenovo-k510',
  name: 'Lenovo Legion K510 Mini Pro (lighting)',
  ids: [{ vendorId: LENOVO_VID, productId: 0x619a, model: 'Lenovo Legion K510 Mini Pro' }],
  channel: (c) =>
    c.usagePage === 0xff1c &&
    c.usage === 0x0092 &&
    c.outputReports.some((r) => r.reportId === K510_REPORT && r.size === K510_BYTES),
  channelText: 'FF1C:0092 output report 4 (63 B)',
  reference: K510_SOURCE,
  builtInEffects: true,
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'Built-in effects only (whole keyboard); per-key lighting is not supported by this protocol.',
    'Effects are saved automatically by the keyboard.',
  ],
  make: (g, i, model, o) =>
    new LenovoK510Driver(
      g,
      i,
      {
        protocolId: 'lenovo-k510',
        protocolName: 'Lenovo Legion K510 lighting (output report 4)',
        model,
        leds: ['Keyboard'],
        size: '60',
        layout: K510_LAYOUT,
        source: K510_SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: false,
        effects: K510_EFFECTS,
        brightness: { min: 0, max: 2 },
        speed: { min: 0, max: 4 },
        effectsOnly: true,
      },
      o,
    ),
});

export function lenovoK510Simulator(): DirectSimulator {
  return new DirectSimulator(
    { vendorId: LENOVO_VID, productId: 0x619a, productName: 'Lenovo Legion K510 Mini Pro' },
    {
      usagePage: 0xff1c,
      usage: 0x0092,
      inputReports: [],
      outputReports: [{ reportId: K510_REPORT, size: K510_BYTES }],
      featureReports: [],
    },
  );
}
