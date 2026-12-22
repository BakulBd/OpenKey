import { Evidence, sleep as realSleep } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver } from '../common/direct-lighting.js';
import type { DirectSpec } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect } from './protocols.js';
import type { DriverOpts } from './protocols.js';

/** LED order of the XPG Summoner (126 slots; full size). */
const XPG_SUMMONER_TABLE = [
  'Esc=11 F1=22 F2=30 F3=25 F4=27 F5=7 F6=51 F7=57 F8=62 F9=86 F10=87 F11=83 F12=85',
  'PrtSc=79 ScrLk=72 Pause=0',
  '`=14 1=15 2=23 3=31 4=39 5=38 6=46 7=47 8=55 9=63 0=71 -=70 ==54 Backspace=81',
  'Ins=102 Home=118 PgUp=110 NumLock=92 KP/=100 KP*=108 KP-=109',
  'Tab=9 Q=8 W=16 E=24 R=32 T=33 Y=41 U=40 I=48 O=56 P=64 [=65 ]=49 \\=82',
  'Del=94 End=119 PgDn=111 KP7=88 KP8=96 KP9=104 KP+=112',
  "Caps=17 A=10 S=18 D=26 F=34 G=35 H=43 J=42 K=50 L=58 ;=66 '=67 Enter=84",
  'KP4=89 KP5=97 KP6=105',
  'LShift=121 Z=12 X=20 C=28 V=36 B=37 N=45 M=44 ,=52 .=60 /=69 RShift=122 Up=115',
  'KP1=90 KP2=98 KP3=106 KPEnter=114',
  'LCtrl=6 LWin=124 LAlt=75 Space=91 RAlt=77 Fn=125 Menu=61 RCtrl=4',
  'Left=117 Down=93 Right=101 KP0=99 KP.=107',
].join(' ');

export const XPG_SUMMONER_LEDS: readonly string[] = ledSlots(XPG_SUMMONER_TABLE, 126);
const XPG_REPORT = 7;
const XPG_BYTES = 264;
const XPG_SLOTS = 126;
const XPG_ZONE_DELAY_MS = 2;

export class XpgSummonerDriver extends DirectLightingDriver {
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(group: HidDeviceGroup, iface: HidInterfaceInfo, spec: DirectSpec, opts: DriverOpts) {
    super(group, iface, spec, opts);
    this.sleep = opts.sleep ?? realSleep;
  }

  protected async takeControl(): Promise<void> {
    const p = new Uint8Array(XPG_BYTES);
    p[0] = 0xea;
    await this.tr().sendOutputReport(XPG_REPORT, p);
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const buf = new Uint8Array(XPG_SLOTS * 4);
    for (let i = 0; i < XPG_SLOTS; i++) {
      if (!this.spec.leds[i]) continue;
      const c = frame[i];
      const off = i * 4;
      buf[off] = 0x64;
      buf[off + 1] = c?.r ?? 0;
      buf[off + 2] = c?.g ?? 0;
      buf[off + 3] = c?.b ?? 0;
    }
    for (let zone = 0; zone < 2; zone++) {
      if (zone > 0) await this.sleep(XPG_ZONE_DELAY_MS);
      const start = zone * 256;
      const len = zone === 0 ? 256 : 248;
      const p = new Uint8Array(XPG_BYTES);
      p[0] = 0xa3;
      p[1] = 0x08;
      p[2] = 0x00;
      p[3] = zone;
      p[4] = 0x00;
      p.set(buf.subarray(start, start + len), 5);
      await this.tr().sendOutputReport(XPG_REPORT, p);
    }
  }
}

export const xpgSummonerProtocol = defineDirect({
  id: 'xpg-summoner',
  name: 'XPG Summoner (direct lighting)',
  ids: [{ vendorId: 0x125f, productId: 0x9418, model: 'XPG Summoner' }],
  channel: (c) =>
    c.usagePage === 0xff01 &&
    c.usage === 0x0001 &&
    c.outputReports.some((r) => r.reportId === XPG_REPORT && r.size === XPG_BYTES),
  channelText: 'FF01:0001 output report 7 (264 B)',
  reference: OPENRGB('XPGSummonerKeyboardController'),
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'There is no command to give the lighting back: unplug the keyboard to see its own effects again.',
  ],
  make: (g, i, model, o) =>
    new XpgSummonerDriver(
      g,
      i,
      {
        protocolId: 'xpg-summoner',
        protocolName: 'XPG Summoner direct lighting (output report 7)',
        model,
        leds: XPG_SUMMONER_LEDS,
        size: 'full',
        rightMods: 'fn',
        source: OPENRGB('XPGSummonerKeyboardController'),
        evidence: Evidence.INFERRED,
        canRelease: false,
      },
      o,
    ),
});
