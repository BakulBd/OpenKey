import { Evidence } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import { DirectLightingDriver } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect } from './protocols.js';

/** LED order of the HYTE Keeb TKL (192 slots: 0..127 keyboard, 128..191 surround). */
const HYTE_KEEB_TABLE = [
  'Esc=0 F1=2 F2=3 F3=4 F4=5 F5=6 F6=7 F7=8 F8=9 F9=10 F10=11 F11=12 F12=13',
  'PrtSc=14 ScrLk=15 Pause=16',
  '`=21 1=22 2=23 3=24 4=25 5=26 6=27 7=28 8=29 9=30 0=31 -=32 ==33 Backspace=34',
  'Ins=35 Home=36 PgUp=37',
  'Tab=42 Q=43 W=44 E=45 R=46 T=47 Y=48 U=49 I=50 O=51 P=52 [=53 ]=54 \\=55',
  'Del=56 End=57 PgDn=58',
  "Caps=63 A=64 S=65 D=66 F=67 G=68 H=69 J=70 K=71 L=72 ;=73 '=74 ISO#=75 Enter=76",
  'LShift=84 ISO\\=85 Z=86 X=87 C=88 V=89 B=90 N=91 M=92 ,=93 .=94 /=95 RShift=97 Up=99',
  'LCtrl=105 LWin=106 LAlt=107 Space=111 RAlt=115 Fn=116 Menu=117 RCtrl=118',
  'Left=119 Down=120 Right=121',
].join(' ');

const HYTE_KB_LEDS = 128;
const HYTE_SURROUND_COUNT = 64;
const HYTE_TOTAL_LEDS = HYTE_KB_LEDS + HYTE_SURROUND_COUNT;
export const HYTE_KEEB_LEDS: readonly string[] = ledSlots(HYTE_KEEB_TABLE, HYTE_TOTAL_LEDS);

const HYTE_FEATURE_BYTES = 8;
const HYTE_OUTPUT_BYTES = 64;
const HYTE_SPACE_LED = 111;
const HYTE_SPACE_MIRRORS = [109, 110, 112, 113] as const;
const HYTE_MEDIA_LEDS = [77, 78, 79, 98, 100] as const;
const HYTE_SOLID_EXTRAS: readonly number[] = [
  ...HYTE_MEDIA_LEDS,
  ...Array.from({ length: HYTE_SURROUND_COUNT }, (_, i) => HYTE_KB_LEDS + i),
];

export class HyteKeebTklDriver extends DirectLightingDriver {
  protected async takeControl(): Promise<void> {
    // No separate initialisation command: each bank starts with its feature report.
  }

  private async sendBank(
    cmd: number,
    pixels: readonly (Rgb | undefined)[],
    count: number,
  ): Promise<void> {
    const header = new Uint8Array(HYTE_FEATURE_BYTES);
    header[0] = 0x04;
    header[1] = cmd;
    await this.tr().sendFeatureReport(0, header);
    const raw = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) {
      const c = pixels[i];
      if (!c) continue;
      raw[i * 3] = c.r;
      raw[i * 3 + 1] = c.g;
      raw[i * 3 + 2] = c.b;
    }
    const packets = raw.length / HYTE_OUTPUT_BYTES;
    for (let pkt = 0; pkt < packets; pkt++) {
      const start = pkt * HYTE_OUTPUT_BYTES;
      await this.tr().sendOutputReport(0, raw.slice(start, start + HYTE_OUTPUT_BYTES));
    }
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const kb: (Rgb | undefined)[] = frame.slice(0, HYTE_KB_LEDS);
    const space = kb[HYTE_SPACE_LED] ?? { r: 0, g: 0, b: 0 };
    for (const i of HYTE_SPACE_MIRRORS) kb[i] = space;
    await this.sendBank(0xf0, kb, HYTE_KB_LEDS);
    await this.sendBank(0xf1, frame.slice(HYTE_KB_LEDS, HYTE_TOTAL_LEDS), HYTE_SURROUND_COUNT);
  }
}

export const hyteKeebTklProtocol = defineDirect({
  id: 'hyte-keeb-tkl',
  name: 'HYTE Keeb TKL (direct lighting)',
  ids: [{ vendorId: 0x3402, productId: 0x0300, model: 'HYTE Keeb TKL' }],
  channel: (c) =>
    c.usagePage === 0xff11 &&
    c.usage === 0xf0 &&
    c.featureReports.some((r) => r.reportId === 0 && r.size === HYTE_FEATURE_BYTES) &&
    c.outputReports.some((r) => r.reportId === 0 && r.size === HYTE_OUTPUT_BYTES),
  channelText: 'FF11:00F0 feature report 0 (8 B) + output report 0 (64 B)',
  reference: OPENRGB('HYTEKeyboardController'),
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'There is no command to give the lighting back: unplug the keyboard to see its own effects again.',
  ],
  make: (g, i, model, o) =>
    new HyteKeebTklDriver(
      g,
      i,
      {
        protocolId: 'hyte-keeb-tkl',
        protocolName: 'HYTE Keeb TKL direct lighting (feature + 64-byte output reports)',
        model,
        leds: HYTE_KEEB_LEDS,
        size: 'tkl',
        rightMods: 'fn',
        source: OPENRGB('HYTEKeyboardController'),
        evidence: Evidence.INFERRED,
        canRelease: false,
        solidExtras: HYTE_SOLID_EXTRAS,
      },
      o,
    ),
});
