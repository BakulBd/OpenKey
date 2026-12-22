import { Evidence, sleep as realSleep } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver } from '../common/direct-lighting.js';
import type { DirectSpec } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import {
  HYPERX_LIMITATIONS,
  HYPERX_REFRESH_MS,
  OPENRGB,
  defineDirect,
  notKeyboard,
} from './protocols.js';
import type { DriverOpts } from './protocols.js';

// ---------------------------------------------------------------- HyperX Alloy Elite 2

/** LED order of the Alloy Elite 2 (128 slots): '' for ISO-only, media keys, and 18 strip LEDs. */
export const ELITE2_LEDS: readonly string[] = [
  'Esc',
  '`',
  'Tab',
  'Caps',
  'LShift',
  'LCtrl',
  '',
  '1',
  'Q',
  'A',
  'Z',
  'LWin',
  'F1',
  '2',
  'W',
  'S',
  'X',
  'LAlt',
  'F2',
  '3',
  'E',
  'D',
  'C',
  'F3',
  '4',
  'R',
  'F',
  'V',
  'F4',
  '5',
  'T',
  'G',
  'B',
  'Space',
  'F5',
  '6',
  'Y',
  'H',
  'N',
  'F6',
  '7',
  'U',
  'J',
  'M',
  'F7',
  '8',
  'I',
  'K',
  ',',
  'RAlt',
  'F8',
  '9',
  'O',
  'L',
  '.',
  'Menu',
  'F9',
  '0',
  'P',
  ';',
  '/',
  'RWin',
  'F10',
  '-',
  '[',
  "'",
  'F11',
  '=',
  ']',
  '',
  'F12',
  'Backspace',
  '\\',
  'Enter',
  'RShift',
  'RCtrl',
  'PrtSc',
  'Ins',
  'Del',
  'Left',
  'ScrLk',
  'Home',
  'End',
  'Up',
  'Down',
  'Pause',
  'PgUp',
  'PgDn',
  'Right',
  'NumLock',
  'KP7',
  'KP4',
  'KP1',
  'KP0',
  'KP/',
  'KP8',
  'KP5',
  'KP2',
  '',
  'KP*',
  'KP9',
  'KP6',
  'KP3',
  'KP.',
  '',
  'KP-',
  'KP+',
  '',
  '',
  'KPEnter',
  ...new Array<string>(18).fill(''),
];
/** Wire slots the firmware skips (always sent as [81 00 00 00] and consuming no LED). */
const ELITE2_SKIP = [23, 29, 41, 47, 70, 71, 76, 77, 87, 88, 93, 99, 100, 102, 108, 113];
const ELITE2_STRIP_INDICES = Array.from({ length: 18 }, (_, i) => 110 + i);

export class HyperXAlloyElite2Driver extends DirectLightingDriver {
  private send(d: number[]): Promise<void> {
    const p = new Uint8Array(64);
    p.set(d);
    return this.tr().sendFeatureReport(0, p);
  }

  protected async takeControl(): Promise<void> {
    // Direct initialisation is sent at the start of every frame.
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const wire: Rgb[] = [...frame];
    for (const s of ELITE2_SKIP) wire.splice(s, 0, { r: 0, g: 0, b: 0 });
    await this.send([0x04, 0xf2]);
    for (let pkt = 0; pkt < 9; pkt++) {
      const d: number[] = [];
      for (const c of wire.slice(pkt * 16, pkt * 16 + 16)) d.push(0x81, c.r, c.g, c.b);
      await this.send(d);
    }
  }
}

export const hyperxAlloyElite2Protocol = defineDirect({
  id: 'hyperx-alloy-elite-2',
  name: 'HyperX Alloy Elite 2 (direct lighting)',
  ids: [
    { vendorId: 0x0951, productId: 0x1711, model: 'HyperX Alloy Elite 2' },
    { vendorId: 0x03f0, productId: 0x058f, model: 'HyperX Alloy Elite 2 (HP)' },
  ],
  channel: (c) =>
    c.usagePage === 0xff90 && c.featureReports.some((r) => r.reportId === 0 && r.size === 64),
  channelText: 'FF90 feature report 0 (64 B)',
  reference: OPENRGB('HyperXKeyboardController/HyperXAlloyElite2Controller'),
  limitations: HYPERX_LIMITATIONS,
  make: (g, i, model, o) =>
    new HyperXAlloyElite2Driver(
      g,
      i,
      {
        protocolId: 'hyperx-alloy-elite-2',
        protocolName: 'HyperX Alloy Elite 2 direct lighting (64-byte feature reports)',
        model,
        leds: ELITE2_LEDS,
        size: 'full',
        rightMods: 'win',
        source: OPENRGB('HyperXKeyboardController/HyperXAlloyElite2Controller'),
        evidence: Evidence.INFERRED,
        canRelease: false,
        keepAliveMs: 1000,
        solidExtras: ELITE2_STRIP_INDICES,
      },
      o,
    ),
});

// ---------------------------------------------------------------- HyperX Alloy Origins 60 / 65

/** LED order of the Alloy Origins 60 (71 slots; indices 61 and 63 mirror Space at 62). */
export const ORIGINS_60_LEDS: readonly string[] = [
  '',
  'Esc',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '0',
  '-',
  '=',
  '',
  'Backspace',
  'Tab',
  'Q',
  'W',
  'E',
  'R',
  'T',
  'Y',
  'U',
  'I',
  'O',
  'P',
  '[',
  ']',
  '\\',
  'Caps',
  'A',
  'S',
  'D',
  'F',
  'G',
  'H',
  'J',
  'K',
  'L',
  ';',
  "'",
  '',
  'Enter',
  'LShift',
  '',
  'Z',
  'X',
  'C',
  'V',
  'B',
  'N',
  'M',
  ',',
  '.',
  '/',
  '',
  'RShift',
  'LCtrl',
  'LWin',
  'LAlt',
  '',
  'Space',
  '',
  'RAlt',
  'Menu',
  'RCtrl',
  '',
  '',
  '',
  'Fn',
];

/** LED order of the Alloy Origins 65 (77 slots; identical to the 60 up to index 64). */
export const ORIGINS_65_LEDS: readonly string[] = [
  ...ORIGINS_60_LEDS.slice(0, 65),
  '',
  '',
  '',
  'Fn',
  'Home',
  'Del',
  'PgUp',
  'PgDn',
  'Up',
  'Left',
  'Down',
  'Right',
];
const ORIGINS_60_SPACE = 62;
const ORIGINS_60_SPACE_LEFT = 61;
const ORIGINS_60_SPACE_RIGHT = 63;

export class HyperXAlloyOrigins60Driver extends DirectLightingDriver {
  private send(d: number[]): Promise<void> {
    const p = new Uint8Array(64);
    p.set(d);
    return this.tr().sendFeatureReport(0, p);
  }

  protected async takeControl(): Promise<void> {
    // Direct initialisation is sent at the start of every frame.
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const wire = [...frame];
    const space = wire[ORIGINS_60_SPACE] ?? { r: 0, g: 0, b: 0 };
    wire[ORIGINS_60_SPACE_LEFT] = space;
    wire[ORIGINS_60_SPACE_RIGHT] = space;
    await this.send([0x04, 0xf2, 0, 0, 0, 0, 0, 0, 0x05]);
    for (let pkt = 0; pkt < 5; pkt++) {
      const d: number[] = [];
      const slice = wire.slice(pkt * 16, pkt * 16 + 16);
      for (const c of slice.length ? slice : [{ r: 0, g: 0, b: 0 }]) d.push(0x81, c.r, c.g, c.b);
      await this.send(d);
    }
  }
}

export const hyperxAlloyOrigins60Protocol = defineDirect({
  id: 'hyperx-alloy-origins-60',
  name: 'HyperX Alloy Origins 60 / 65 (direct lighting)',
  ids: [
    { vendorId: 0x0951, productId: 0x1734, model: 'HyperX Alloy Origins 60' },
    { vendorId: 0x03f0, productId: 0x0c8e, model: 'HyperX Alloy Origins 60 (HP)' },
    { vendorId: 0x03f0, productId: 0x038f, model: 'HyperX Alloy Origins 65 (HP)' },
  ],
  channel: (c) => notKeyboard(c) && c.featureReports.some((r) => r.reportId === 0 && r.size === 64),
  channelText: 'vendor feature report 0 (64 B)',
  reference: OPENRGB('HyperXKeyboardController/HyperXAlloyOrigins60and65Controller'),
  limitations: HYPERX_LIMITATIONS,
  make: (g, i, model, o) => {
    const is65 = g.identity.productId === 0x038f;
    return new HyperXAlloyOrigins60Driver(
      g,
      i,
      {
        protocolId: 'hyperx-alloy-origins-60',
        protocolName: 'HyperX Alloy Origins 60/65 direct lighting (64-byte feature reports)',
        model,
        leds: is65 ? ORIGINS_65_LEDS : ORIGINS_60_LEDS,
        size: is65 ? '65' : '60',
        rightMods: 'fn',
        source: OPENRGB('HyperXKeyboardController/HyperXAlloyOrigins60and65Controller'),
        evidence: Evidence.INFERRED,
        canRelease: false,
        keepAliveMs: HYPERX_REFRESH_MS,
      },
      o,
    );
  },
});

// ---------------------------------------------------------------- HyperX Origins 2 65

/** LED order of the Origins 2 65 (74 slots; indices 65 and 67 mirror Space at 66). */
export const ORIGINS_2_65_LEDS: readonly string[] = [
  'Esc',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '0',
  '-',
  '=',
  'Backspace',
  'Del',
  'Tab',
  'Q',
  'W',
  'E',
  'R',
  'T',
  'Y',
  'U',
  'I',
  'O',
  'P',
  '[',
  ']',
  '\\',
  'Home',
  'Caps',
  'A',
  'S',
  'D',
  'F',
  'G',
  'H',
  'J',
  'K',
  'L',
  ';',
  "'",
  '',
  'Enter',
  'PgUp',
  'LShift',
  'Z',
  'X',
  'C',
  'V',
  'B',
  'N',
  'M',
  ',',
  '.',
  '/',
  'RShift',
  'Up',
  '',
  'PgDn',
  'LCtrl',
  '',
  'LWin',
  'LAlt',
  '',
  '',
  'Space',
  '',
  '',
  'RAlt',
  'Fn',
  'Left',
  'Down',
  'Right',
];
const ORIGINS_2_65_REPORT = 0x44;
const ORIGINS_2_65_SPACE = 66;
const ORIGINS_2_65_SPACE_LEFT = 65;
const ORIGINS_2_65_SPACE_RIGHT = 67;

export class HyperXOrigins265Driver extends DirectLightingDriver {
  private send(d: number[]): Promise<void> {
    const p = new Uint8Array(64);
    p.set(d);
    return this.tr().sendOutputReport(ORIGINS_2_65_REPORT, p);
  }

  protected async takeControl(): Promise<void> {
    // Direct initialisation is sent at the start of every frame.
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const wire = [...frame];
    const space = wire[ORIGINS_2_65_SPACE] ?? { r: 0, g: 0, b: 0 };
    wire[ORIGINS_2_65_SPACE_LEFT] = space;
    wire[ORIGINS_2_65_SPACE_RIGHT] = space;
    await this.send([0x01, 0x04]);
    for (let seq = 0; seq < 4; seq++) {
      const d = [0x02, seq, 0x00];
      for (let i = 0; i < 20; i++) {
        const c = wire[seq * 20 + i];
        if (!c) break;
        d.push(c.r, c.g, c.b);
      }
      await this.send(d);
    }
  }
}

export const hyperxOrigins265Protocol = defineDirect({
  id: 'hyperx-origins-2-65',
  name: 'HyperX Origins 2 65 (direct lighting)',
  ids: [{ vendorId: 0x03f0, productId: 0x0cc2, model: 'HyperX Origins 2 65' }],
  channel: (c) =>
    notKeyboard(c) && c.outputReports.some((r) => r.reportId === 0x44 && r.size === 64),
  channelText: 'vendor output report 0x44 (64 B)',
  reference: OPENRGB('HyperXKeyboardController/HyperXOrigins2_65Controller'),
  limitations: HYPERX_LIMITATIONS,
  make: (g, i, model, o) =>
    new HyperXOrigins265Driver(
      g,
      i,
      {
        protocolId: 'hyperx-origins-2-65',
        protocolName: 'HyperX Origins 2 65 direct lighting (output report 0x44)',
        model,
        leds: ORIGINS_2_65_LEDS,
        size: '65',
        rightMods: 'fn',
        source: OPENRGB('HyperXKeyboardController/HyperXOrigins2_65Controller'),
        evidence: Evidence.INFERRED,
        canRelease: false,
        keepAliveMs: HYPERX_REFRESH_MS,
      },
      o,
    ),
});

// ---------------------------------------------------------------- HyperX Alloy FPS RGB

/** Byte offsets (counting report ID 7 as byte 0) for each of the 106 Alloy FPS RGB LEDs. */
export const FPS_KEYS: readonly number[] = [
  0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17,
  0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x20, 0x21, 0x22, 0x23, 0x24, 0x26, 0x27, 0x28, 0x29,
  0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x37, 0x38, 0x39, 0x3a, 0x3b,
  0x3c, 0x3e, 0x3f, 0x41, 0x44, 0x45, 0x48, 0x49, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x4f, 0x51, 0x54,
  0x55, 0x58, 0x59, 0x5a, 0x5b, 0x5c, 0x5e, 0x5f, 0x61, 0x64, 0x65, 0x68, 0x69, 0x6a, 0x6b, 0x6c,
  0x6e, 0x6f, 0x74, 0x75, 0x78, 0x79, 0x7a, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f, 0x81, 0x84, 0x85, 0x88,
  0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f, 0x91, 0x94, 0x95,
];

/** LED order of the Alloy FPS RGB (106 slots; '' = ISO-only keys). */
export const FPS_LEDS: readonly string[] = [
  'Esc',
  '`',
  'Tab',
  'Caps',
  'LShift',
  'LCtrl',
  'F12',
  '=',
  'F9',
  '9',
  'O',
  'L',
  ',',
  'Menu',
  '',
  'Left',
  'F1',
  '1',
  'Q',
  'A',
  '',
  'LWin',
  'PrtSc',
  'F10',
  '0',
  'P',
  ';',
  '.',
  'Enter',
  'Down',
  'F2',
  '2',
  'W',
  'S',
  'Z',
  'LAlt',
  'ScrLk',
  'Backspace',
  'F11',
  '-',
  '[',
  "'",
  '/',
  'Right',
  'F3',
  '3',
  'E',
  'D',
  'X',
  'Pause',
  'Del',
  'KP7',
  'NumLock',
  'KP6',
  'F4',
  '4',
  'R',
  'F',
  'C',
  'Space',
  'Ins',
  'End',
  'KP8',
  'KP/',
  'KP1',
  'F5',
  '5',
  'T',
  'G',
  'V',
  'Home',
  'PgDn',
  'KP9',
  'KP*',
  'KP2',
  'F6',
  '6',
  'Y',
  'H',
  'B',
  'PgUp',
  'RShift',
  'KP-',
  'KP3',
  'F7',
  '7',
  'U',
  'J',
  'N',
  'RAlt',
  ']',
  'RCtrl',
  'KP4',
  'KP+',
  'KP0',
  'F8',
  '8',
  'I',
  'K',
  'M',
  'RWin',
  '\\',
  'Up',
  'KP5',
  'KPEnter',
  'KP.',
];
const FPS_REPORT = 7;
const FPS_BYTES = 263;
const FPS_CHANNEL_DELAY_MS = 10;
const FPS_CHANNELS: readonly [number, 'r' | 'g' | 'b'][] = [
  [0x01, 'r'],
  [0x02, 'g'],
  [0x03, 'b'],
];

export class HyperXAlloyFpsDriver extends DirectLightingDriver {
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(group: HidDeviceGroup, iface: HidInterfaceInfo, spec: DirectSpec, opts: DriverOpts) {
    super(group, iface, spec, opts);
    this.sleep = opts.sleep ?? realSleep;
  }

  protected async takeControl(): Promise<void> {
    // No separate initialisation command: each frame writes all three colour channels.
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    for (const [channel, plane] of FPS_CHANNELS) {
      if (channel > 0x01) await this.sleep(FPS_CHANNEL_DELAY_MS);
      const p = new Uint8Array(FPS_BYTES);
      p[0] = 0x16;
      p[1] = channel;
      p[2] = 0xa0;
      for (let i = 0; i < FPS_KEYS.length; i++) {
        p[FPS_KEYS[i]! - 1] = frame[i]?.[plane] ?? 0;
      }
      await this.tr().sendFeatureReport(FPS_REPORT, p);
    }
  }
}

export const hyperxAlloyFpsProtocol = defineDirect({
  id: 'hyperx-alloy-fps',
  name: 'HyperX Alloy FPS RGB (direct lighting)',
  ids: [{ vendorId: 0x0951, productId: 0x16dc, model: 'HyperX Alloy FPS RGB' }],
  channel: (c) =>
    c.usagePage === 0xff01 && c.featureReports.some((r) => r.reportId === 7 && r.size === 263),
  channelText: 'FF01 feature report 7 (263 B)',
  reference: OPENRGB('HyperXKeyboardController/HyperXAlloyFPSController'),
  limitations: HYPERX_LIMITATIONS,
  make: (g, i, model, o) =>
    new HyperXAlloyFpsDriver(
      g,
      i,
      {
        protocolId: 'hyperx-alloy-fps',
        protocolName: 'HyperX Alloy FPS RGB direct lighting (feature report 7)',
        model,
        leds: FPS_LEDS,
        size: 'full',
        rightMods: 'win',
        source: OPENRGB('HyperXKeyboardController/HyperXAlloyFPSController'),
        evidence: Evidence.INFERRED,
        canRelease: false,
        keepAliveMs: HYPERX_REFRESH_MS,
      },
      o,
    ),
});

// ---------------------------------------------------------------- HyperX Alloy Origins Core

/** LED order of the Alloy Origins Core (93 slots; TKL with ISO# and ISO\ slots). */
const ORIGINS_CORE_TABLE = [
  'Esc=0 F1=1 F2=2 F3=3 F4=4 F5=5 F6=6 F7=7 F8=48 F9=49 F10=50 F11=51 F12=52',
  'PrtSc=53 ScrLk=54 Pause=55',
  '`=8 1=9 2=10 3=11 4=12 5=13 6=14 7=15 8=16 9=56 0=57 -=58 ==59 Backspace=60',
  'Ins=61 Home=62 PgUp=63',
  'Tab=17 Q=18 W=19 E=20 R=21 T=22 Y=23 U=24 I=64 O=65 P=66 [=67 ]=68 \\=69',
  'Del=70 End=71 PgDn=72',
  "Caps=25 A=26 S=27 D=28 F=29 G=30 H=31 J=32 K=73 L=74 ;=75 '=76 ISO#=77 Enter=78",
  'LShift=33 ISO\\=34 Z=35 X=36 C=37 V=38 B=39 N=40 M=79 ,=80 .=81 /=82 RShift=84 Up=85',
  'LCtrl=41 LWin=42 LAlt=43 Space=45 RAlt=86 Fn=87 Menu=88 RCtrl=89 Left=90 Down=91 Right=92',
].join(' ');
export const ORIGINS_CORE_LEDS: readonly string[] = ledSlots(ORIGINS_CORE_TABLE, 93);
const ORIGINS_CORE_BUFFER = 380;
const ORIGINS_CORE_PACKETS = 7;

export class HyperXAlloyOriginsCoreDriver extends DirectLightingDriver {
  protected async takeControl(): Promise<void> {
    // No separate initialisation command: each frame sends the 7 data reports.
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const buf = new Uint8Array(ORIGINS_CORE_BUFFER);
    for (let i = 0; i < frame.length; i++) {
      const c = frame[i];
      if (!c) continue;
      const pos = Math.floor(i / 12) * 48 + (Math.floor(i / 6) % 2) * 8 + (i % 6);
      buf[pos] = c.g;
      buf[pos + 16] = c.r;
      buf[pos + 32] = c.b;
    }
    for (let seq = 0; seq < ORIGINS_CORE_PACKETS; seq++) {
      const offset = seq * 60;
      const len = seq === ORIGINS_CORE_PACKETS - 1 ? 20 : 60;
      const p = new Uint8Array(64);
      p[0] = 0xa2;
      p[1] = seq;
      p[2] = 0x00;
      p[3] = len;
      p.set(buf.subarray(offset, offset + len), 4);
      await this.tr().sendOutputReport(0, p);
    }
  }
}

export const hyperxAlloyOriginsCoreProtocol = defineDirect({
  id: 'hyperx-alloy-origins-core',
  name: 'HyperX Alloy Origins Core (direct lighting)',
  ids: [
    { vendorId: 0x0951, productId: 0x16e6, model: 'HyperX Alloy Origins Core' },
    { vendorId: 0x03f0, productId: 0x098f, model: 'HyperX Alloy Origins Core (HP)' },
  ],
  channel: (c) => notKeyboard(c) && c.outputReports.some((r) => r.reportId === 0 && r.size === 64),
  channelText: 'vendor output report 0 (64 B)',
  reference: OPENRGB('HyperXKeyboardController/HyperXAlloyOriginsCoreController'),
  limitations: [
    ...HYPERX_LIMITATIONS,
    'The Brazilian (ABNT2) variant is shown with the standard ANSI layout.',
  ],
  make: (g, i, model, o) =>
    new HyperXAlloyOriginsCoreDriver(
      g,
      i,
      {
        protocolId: 'hyperx-alloy-origins-core',
        protocolName: 'HyperX Alloy Origins Core direct lighting (64-byte output reports)',
        model,
        leds: ORIGINS_CORE_LEDS,
        size: 'tkl',
        rightMods: 'fn',
        source: OPENRGB('HyperXKeyboardController/HyperXAlloyOriginsCoreController'),
        evidence: Evidence.INFERRED,
        canRelease: false,
        keepAliveMs: 1000,
      },
      o,
    ),
});
