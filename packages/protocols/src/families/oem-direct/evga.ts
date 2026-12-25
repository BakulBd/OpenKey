import { Evidence, ProtocolError, fitKeys } from '@openkey/core';
import type { Direction, EffectDescriptor, KeyboardLayout, Rgb, RgbConfig } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { AnsiKey } from '@openkey/devices';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const EVGA_VID = 0x3842;
const EVGA_SLOTS = 196;
const EVGA_REPORT_DIRECT = 0x06;
const EVGA_DIRECT_BYTES = 791;
const EVGA_REPORT_EFFECT = 0x07;
const EVGA_EFFECT_BYTES = 135;
const EVGA_SOURCE = OPENRGB('EVGAKeyboardController');

/** Shared Z15/Z20 LED table (108 named keys in a sparse 196-slot direct frame). */
const EVGA_Z15_TABLE = [
  'Esc=1 F1=2 F2=3 F3=4 F4=5 F5=6 F6=7 F7=8 F8=9 F9=10 F10=11 F11=12 F12=13',
  'PrtSc=14 ScrLk=15 Pause=16 Prev=18 PlayPause=19 Next=20',
  '`=22 1=23 2=24 3=25 4=26 5=27 6=28 7=29 8=30 9=31 0=32 -=33 ==34',
  'Backspace=35 Ins=36 Home=37 PgUp=38 NumLock=39 KP/=40 KP*=41 KP-=42',
  'Tab=44 Q=45 W=46 E=47 R=48 T=49 Y=50 U=51 I=52 O=53 P=54 [=55 ]=56 \\=57',
  'Del=58 End=59 PgDn=60 KP7=61 KP8=62 KP9=63 KP+=64',
  "Caps=66 A=67 S=68 D=69 F=70 G=71 H=72 J=73 K=74 L=75 ;=76 '=77 Enter=78",
  'KP4=79 KP5=80 KP6=81 LShift=83 Z=84 X=85 C=86 V=87 B=88 N=89 M=90',
  ',=91 .=92 /=93 RShift=94 Up=96 KP1=98 KP2=99 KP3=100 KPEnter=101',
  'LCtrl=103 LWin=104 LAlt=105 Space=106 RAlt=107 Fn=108 Menu=109 RCtrl=110',
  'Left=111 Down=112 Right=113 KP0=114 KP.=115 Mute=118',
].join(' ');

const EVGA_Z20_MACROS = 'Feature=0 Macro1=21 Macro2=43 Macro3=65 Macro4=82 Macro5=102';

export const EVGA_Z15_LEDS: readonly string[] = ledSlots(EVGA_Z15_TABLE, EVGA_SLOTS);
export const EVGA_Z20_LEDS: readonly string[] = ledSlots(
  `${EVGA_Z15_TABLE} ${EVGA_Z20_MACROS}`,
  EVGA_SLOTS,
);
/** Z20 left (160–168) and right (176–184) side light-bar LEDs; follow solid colour. */
export const EVGA_Z20_BAR_LEDS: readonly number[] = [
  160, 161, 162, 163, 164, 165, 166, 167, 168, 176, 177, 178, 179, 180, 181, 182, 183, 184,
];

/** Fixed 7-colour rainbow used when an effect's colourful/random toggle is on. */
export const EVGA_RAINBOW: readonly Rgb[] = [
  { r: 0xff, g: 0x00, b: 0x00 },
  { r: 0xff, g: 0x7f, b: 0x00 },
  { r: 0xff, g: 0xff, b: 0x00 },
  { r: 0x00, g: 0xff, b: 0x00 },
  { r: 0x00, g: 0xff, b: 0xff },
  { r: 0x00, g: 0x00, b: 0xff },
  { r: 0x8b, g: 0x00, b: 0xff },
];

const MEDIA_KEYS: readonly AnsiKey[] = [
  { name: 'Prev', label: 'Prev', usage: 0, x: 18.5, y: 0, w: 1, h: 1 },
  { name: 'PlayPause', label: 'Play', usage: 0, x: 19.5, y: 0, w: 1, h: 1 },
  { name: 'Next', label: 'Next', usage: 0, x: 20.5, y: 0, w: 1, h: 1 },
  { name: 'Mute', label: 'Mute', usage: 0, x: 21.5, y: 0, w: 1, h: 1 },
];

const Z20_MACRO_KEYS: readonly AnsiKey[] = [
  { name: 'Feature', label: 'Feat', usage: 0, x: -1.25, y: 0, w: 1, h: 1 },
  { name: 'Macro1', label: 'M1', usage: 0, x: -1.25, y: 1.25, w: 1, h: 1 },
  { name: 'Macro2', label: 'M2', usage: 0, x: -1.25, y: 2.25, w: 1, h: 1 },
  { name: 'Macro3', label: 'M3', usage: 0, x: -1.25, y: 3.25, w: 1, h: 1 },
  { name: 'Macro4', label: 'M4', usage: 0, x: -1.25, y: 4.25, w: 1, h: 1 },
  { name: 'Macro5', label: 'M5', usage: 0, x: -1.25, y: 5.25, w: 1, h: 1 },
];

function evgaLayout(z20: boolean, model: string): KeyboardLayout {
  const leds = z20 ? EVGA_Z20_LEDS : EVGA_Z15_LEDS;
  const index = new Map<string, number>();
  leds.forEach((n, i) => n && index.set(n, i));
  const base = ansiLayout({
    id: z20 ? 'evga-z20' : 'evga-z15',
    name: `${model} (ANSI full size)`,
    size: 'full',
    rightMods: 'fn',
    light: (n) => index.get(n) ?? null,
    extraKeys: [...MEDIA_KEYS, ...(z20 ? Z20_MACRO_KEYS : [])],
    source: EVGA_SOURCE,
  });
  if (!z20) return base;
  const fitted = fitKeys(base.keys);
  return { ...base, ...fitted };
}

interface EvgaEffectMeta {
  readonly descriptor: EffectDescriptor;
  readonly wireId: number;
  readonly cmd: number;
  readonly minColors: number;
  readonly maxColors: number;
  readonly fixedDir?: number;
  readonly fixedSpeed?: number;
  readonly rainbowSpeed?: boolean;
}

const EVGA_EFFECT_TABLE: readonly EvgaEffectMeta[] = [
  {
    descriptor: {
      id: FIRST_BUILT_IN,
      name: 'Static',
      controls: { color: true, colorful: false, brightness: true, speed: false, direction: [] },
    },
    wireId: 0x01,
    cmd: 0x0d,
    minColors: 1,
    maxColors: 1,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 1,
      name: 'Breathing',
      controls: {
        color: true,
        color2: true,
        colorful: true,
        brightness: true,
        speed: true,
        direction: [],
      },
    },
    wireId: 0x02,
    cmd: 0x0e,
    minColors: 1,
    maxColors: 2,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 2,
      name: 'Flashing',
      controls: {
        color: true,
        color2: true,
        colorful: true,
        brightness: true,
        speed: true,
        direction: [],
      },
    },
    wireId: 0x03,
    cmd: 0x0f,
    minColors: 2,
    maxColors: 7,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 3,
      name: 'Spiral',
      controls: {
        color: true,
        color2: true,
        colorful: true,
        brightness: true,
        speed: true,
        direction: ['left', 'right'],
      },
    },
    wireId: 0x04,
    cmd: 0x10,
    minColors: 7,
    maxColors: 7,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 4,
      name: 'Rainbow Wave',
      controls: {
        color: true,
        color2: true,
        colorful: true,
        brightness: true,
        speed: true,
        direction: ['left', 'right', 'up', 'down'],
      },
    },
    wireId: 0x05,
    cmd: 0x11,
    minColors: 3,
    maxColors: 7,
    rainbowSpeed: true,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 5,
      name: 'Star Shining',
      controls: { color: false, colorful: false, brightness: true, speed: true, direction: [] },
    },
    wireId: 0x06,
    cmd: 0x13,
    minColors: 0,
    maxColors: 0,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 6,
      name: 'Typing Lighting',
      controls: {
        color: true,
        color2: true,
        colorful: true,
        brightness: true,
        speed: true,
        direction: [],
      },
    },
    wireId: 0x07,
    cmd: 0x12,
    minColors: 1,
    maxColors: 7,
    fixedDir: 0,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 7,
      name: 'Reactive Single Key',
      controls: {
        color: true,
        color2: true,
        colorful: true,
        brightness: true,
        speed: false,
        direction: [],
      },
    },
    wireId: 0x07,
    cmd: 0x12,
    minColors: 1,
    maxColors: 7,
    fixedDir: 1,
    fixedSpeed: 50,
  },
  {
    descriptor: {
      id: FIRST_BUILT_IN + 8,
      name: 'Reactive 3×3',
      controls: {
        color: true,
        color2: true,
        colorful: true,
        brightness: true,
        speed: false,
        direction: [],
      },
    },
    wireId: 0x07,
    cmd: 0x12,
    minColors: 1,
    maxColors: 7,
    fixedDir: 2,
    fixedSpeed: 50,
  },
];

export const EVGA_EFFECTS: readonly EffectDescriptor[] = EVGA_EFFECT_TABLE.map((e) => e.descriptor);

/** Negative sum modulo 256 of payload bytes 7 through the end. */
export function evgaChecksum(payload: Uint8Array): number {
  let sum = 0;
  for (let i = 7; i < payload.length; i++) sum += payload[i] ?? 0;
  return (256 - (sum & 0xff)) & 0xff;
}

function mapDirection(meta: EvgaEffectMeta, dir: Direction): number {
  if (meta.fixedDir !== undefined) return meta.fixedDir;
  if (meta.wireId === 0x04) {
    // Spiral: left/anticlockwise = 1, right/clockwise = 0.
    return dir === 'left' || dir === 'anticlockwise' ? 1 : 0;
  }
  if (meta.wireId === 0x05) {
    // Rainbow Wave lookup row: left=3, right=2, up=0, down=1.
    if (dir === 'left') return 3;
    if (dir === 'up') return 0;
    if (dir === 'down') return 1;
    return 2;
  }
  return 0;
}

/** Converts OpenKey speed (5–100, higher = faster) to the wire value (slow endpoint down to 5). */
function wireSpeed(meta: EvgaEffectMeta, speed: number): number {
  if (meta.fixedSpeed !== undefined) return meta.fixedSpeed;
  if (meta.rainbowSpeed) return Math.round(62 - ((speed - 5) * 57) / 95);
  return 105 - speed;
}

function buildColors(meta: EvgaEffectMeta, c: RgbConfig): Rgb[] {
  if (meta.maxColors === 0) return [];
  if (c.colorful) return EVGA_RAINBOW.slice(0, meta.maxColors);
  const base = c.color2 && meta.maxColors > 1 ? [c.color, c.color2] : [c.color];
  const out = [...base];
  while (out.length < meta.minColors) out.push(base[out.length % base.length]!);
  return out;
}

export class EvgaKeyboardDriver extends DirectLightingDriver {
  protected async takeControl(): Promise<void> {
    // Direct frames take lighting control on their own; sleep config is not sent.
  }

  protected override async releaseControl(): Promise<void> {
    const p = new Uint8Array(EVGA_DIRECT_BYTES);
    p[0] = 0xea;
    p[1] = 0x02;
    await this.tr().sendFeatureReport(EVGA_REPORT_DIRECT, p);
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const extras = this.spec.solidExtras ?? [];
    const p = new Uint8Array(EVGA_DIRECT_BYTES);
    p[0] = 0xea;
    p[1] = 0x02;
    p[2] = 0x01;
    for (let i = 0; i < EVGA_SLOTS; i++) {
      if (!this.spec.leds[i] && !extras.includes(i)) continue;
      const c = frame[i];
      const off = 7 + i * 4;
      p[off] = 0xff;
      p[off + 1] = c?.r ?? 0;
      p[off + 2] = c?.g ?? 0;
      p[off + 3] = c?.b ?? 0;
    }
    p[6] = evgaChecksum(p);
    await this.tr().sendFeatureReport(EVGA_REPORT_DIRECT, p);
  }

  protected override async sendEffect(c: RgbConfig): Promise<void> {
    const meta = EVGA_EFFECT_TABLE.find((e) => e.descriptor.id === c.effect);
    if (!meta) throw new ProtocolError(`Effect ${c.effect} is not offered.`);

    // 1. Return to hardware modes before sending mode and colour settings.
    await this.releaseControl();

    const dir = mapDirection(meta, c.direction);

    // 2. Mode selection report (F07, command 0C).
    const modePkt = new Uint8Array(EVGA_EFFECT_BYTES);
    modePkt[0] = 0xea;
    modePkt[1] = 0x02;
    modePkt[2] = 0x0c;
    modePkt[7] = meta.wireId;
    modePkt[8] = dir;
    modePkt[6] = evgaChecksum(modePkt);
    await this.tr().sendFeatureReport(EVGA_REPORT_EFFECT, modePkt);

    // 3. Colour/settings report (F07, per-effect command).
    const p = new Uint8Array(EVGA_EFFECT_BYTES);
    p[0] = 0xea;
    p[1] = 0x02;
    p[2] = meta.cmd;
    p[7] = 0x80; // All-keys zone mask.

    const br = c.brightness & 0xff;
    const colors = buildColors(meta, c);

    if (meta.cmd === 0x0d) {
      // Static overwrites the speed/count bytes with brightness + RGB.
      const col = colors[0] ?? c.color;
      p[23] = br;
      p[24] = col.r;
      p[25] = col.g;
      p[26] = col.b;
    } else {
      const scaled = wireSpeed(meta, c.speed) * (meta.wireId === 0x07 ? 10 : 100);
      p[23] = scaled & 0xff;
      p[24] = (scaled >> 8) & 0xff;

      if (meta.cmd === 0x0e) {
        // Breathing writes 5-byte records (0A brightness R G B) starting at offset 25.
        for (let i = 0; i < colors.length; i++) {
          const col = colors[i]!;
          const off = 25 + i * 5;
          p[off] = 0x0a;
          p[off + 1] = br;
          p[off + 2] = col.r;
          p[off + 3] = col.g;
          p[off + 4] = col.b;
        }
      } else if (meta.cmd === 0x13) {
        // Star Shining places brightness at offset 25 (no colour records).
        p[25] = br;
      } else {
        p[25] = colors.length;
        let recordOffset = 26;
        if (meta.cmd === 0x0f) {
          p.set([0x0a, 0x0a, 0xff, 0x00, 0x00, 0x00], 26);
          recordOffset = 32;
        } else if (meta.cmd === 0x10) {
          p[10] = dir;
        } else if (meta.cmd === 0x11 || meta.cmd === 0x12) {
          p[11] = dir;
        }
        for (let i = 0; i < colors.length; i++) {
          const col = colors[i]!;
          const off = recordOffset + i * 4;
          p[off] = br;
          p[off + 1] = col.r;
          p[off + 2] = col.g;
          p[off + 3] = col.b;
        }
      }
    }

    p[6] = evgaChecksum(p);
    await this.tr().sendFeatureReport(EVGA_REPORT_EFFECT, p);
  }
}

const EVGA_IDS = [
  { vendorId: EVGA_VID, productId: 0x260e, model: 'EVGA Z15 ISO' },
  { vendorId: EVGA_VID, productId: 0x2608, model: 'EVGA Z15 ANSI' },
  { vendorId: EVGA_VID, productId: 0x260a, model: 'EVGA Z20 ANSI' },
  { vendorId: EVGA_VID, productId: 0x2610, model: 'EVGA Z20 UK' },
] as const;

export const evgaProtocol = defineDirect({
  id: 'evga-z',
  name: 'EVGA Z15 / Z20 (lighting)',
  ids: EVGA_IDS,
  channel: (c) =>
    c.usagePage === 0x0008 &&
    c.usage === 0x004b &&
    c.featureReports.some(
      (r) => r.reportId === EVGA_REPORT_DIRECT && r.size === EVGA_DIRECT_BYTES,
    ) &&
    c.featureReports.some((r) => r.reportId === EVGA_REPORT_EFFECT && r.size === EVGA_EFFECT_BYTES),
  channelText: '0008:004B feature reports 6 (791 B) and 7 (135 B)',
  reference: EVGA_SOURCE,
  canRelease: true,
  builtInEffects: true,
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'ISO and UK variants use the ANSI layout: no separate regional LED mapping is documented.',
    'Sleep timer and manual flash save commands are intentionally not sent.',
  ],
  make: (g, i, model, o) => {
    const z20 = g.identity.productId === 0x260a || g.identity.productId === 0x2610;
    return new EvgaKeyboardDriver(
      g,
      i,
      {
        protocolId: 'evga-z',
        protocolName: 'EVGA Z15/Z20 lighting (feature reports 6 and 7)',
        model,
        leds: z20 ? EVGA_Z20_LEDS : EVGA_Z15_LEDS,
        size: 'full',
        rightMods: 'fn',
        layout: evgaLayout(z20, model),
        source: EVGA_SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: true,
        ...(z20 ? { solidExtras: EVGA_Z20_BAR_LEDS } : {}),
        effects: EVGA_EFFECTS,
        brightness: { min: 0, max: 255 },
        speed: { min: 5, max: 100 },
      },
      o,
    );
  },
});

export function evgaSimulator(productId = 0x2608): DirectSimulator {
  const entry = EVGA_IDS.find((m) => m.productId === productId);
  return new DirectSimulator(
    { vendorId: EVGA_VID, productId, productName: entry?.model ?? 'EVGA Z15 ANSI' },
    {
      usagePage: 0x0008,
      usage: 0x004b,
      inputReports: [],
      outputReports: [],
      featureReports: [
        { reportId: 0x04, size: 16 },
        { reportId: EVGA_REPORT_DIRECT, size: EVGA_DIRECT_BYTES },
        { reportId: EVGA_REPORT_EFFECT, size: EVGA_EFFECT_BYTES },
        { reportId: 0x08, size: 1596 },
      ],
    },
  );
}
