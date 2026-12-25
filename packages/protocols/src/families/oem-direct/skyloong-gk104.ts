import { Evidence } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import { DirectLightingDriver } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect, notKeyboard } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const SKYLOONG_VID = 0x1ea7;
const SKYLOONG_PID = 0x0907;
const SKYLOONG_SOURCE = OPENRGB('SkyloongController');
const SKYLOONG_SLOTS = 132;
const SKYLOONG_BUFFER = SKYLOONG_SLOTS * 4; // 528 bytes
const SKYLOONG_PACKET_BYTES = 64;
const SKYLOONG_CHUNK_DATA = 56;
const SKYLOONG_MAX_BRIGHTNESS = 127;

/** ANSI entries of the Skyloong GK104 Pro 132-slot table (Enter=79, \=58, centre Space=116). */
const SKYLOONG_GK104_TABLE = [
  'Esc=0 F1=2 F2=3 F3=4 F4=5 F5=7 F6=8 F7=9 F8=10 F9=11 F10=12 F11=13 F12=14',
  'PrtSc=15 ScrLk=16 Pause=17',
  '`=22 1=23 2=24 3=25 4=26 5=27 6=28 7=29 8=30 9=31 0=32 -=33 ==34 Backspace=36',
  'Ins=37 Home=38 PgUp=39 NumLock=40 KP/=41 KP*=42 KP-=43',
  'Tab=44 Q=45 W=46 E=47 R=48 T=49 Y=50 U=51 I=52 O=53 P=54 [=55 ]=56 \\=58',
  'Del=59 End=60 PgDn=61 KP7=62 KP8=63 KP9=64 KP+=65',
  "Caps=66 A=67 S=68 D=69 F=70 G=71 H=72 J=73 K=74 L=75 ;=76 '=77 Enter=79",
  'KP4=84 KP5=85 KP6=86',
  'LShift=88 Z=90 X=91 C=92 V=93 B=94 N=95 M=96 ,=97 .=98 /=99 RShift=102 Up=104',
  'KP1=106 KP2=107 KP3=108 KPEnter=109',
  'LCtrl=110 LWin=111 LAlt=112 Space=116 RAlt=120 Fn=121 Menu=122 RCtrl=124',
  'Left=125 Down=126 Right=127 KP0=128 KP.=130',
].join(' ');

export const SKYLOONG_GK104_LEDS: readonly string[] = ledSlots(
  SKYLOONG_GK104_TABLE,
  SKYLOONG_SLOTS,
);
/** Left (114) and right (118) split-space LEDs follow solid colour. */
export const SKYLOONG_SPACE_EXTRAS: readonly number[] = [114, 118];

/** CRC-16/CCITT-FALSE (init 0xFFFF, poly 0x1021, MSB first, no final XOR). */
export function crc16CcittFalse(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= (bytes[i] ?? 0) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/** Builds a 64-byte payload whose CRC is computed over the 65-byte report including leading 0. */
export function skyloongPacket(
  cmd: number,
  sub: number,
  address = 0,
  data?: Uint8Array,
): Uint8Array {
  const raw = new Uint8Array(SKYLOONG_PACKET_BYTES + 1);
  raw[1] = cmd;
  raw[2] = sub;
  raw[3] = address & 0xff;
  raw[4] = (address >> 8) & 0xff;
  raw[5] = (address >> 16) & 0xff;
  raw[6] = data ? data.length : 0;
  if (data) raw.set(data, 9);
  const crc = crc16CcittFalse(raw);
  raw[7] = crc & 0xff;
  raw[8] = (crc >> 8) & 0xff;
  return raw.slice(1);
}

export class SkyloongGk104Driver extends DirectLightingDriver {
  private send(cmd: number, sub: number, address = 0, data?: Uint8Array): Promise<void> {
    return this.tr().sendOutputReport(0, skyloongPacket(cmd, sub, address, data));
  }

  protected async takeControl(): Promise<void> {
    await this.send(0x0c, 0x00);
    await this.send(0x0b, 0x05);
    await this.send(0x0c, 0x00);
  }

  protected override async releaseControl(): Promise<void> {
    await this.send(0x0b, 0x04);
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const extras = this.spec.solidExtras ?? [];
    const buf = new Uint8Array(SKYLOONG_BUFFER);
    for (let i = 0; i < SKYLOONG_SLOTS; i++) {
      if (!this.spec.leds[i] && !extras.includes(i)) continue;
      const c = frame[i];
      const off = i * 4;
      buf[off] = c?.r ?? 0;
      buf[off + 1] = c?.g ?? 0;
      buf[off + 2] = c?.b ?? 0;
      buf[off + 3] = SKYLOONG_MAX_BRIGHTNESS;
    }
    for (let addr = 0; addr < SKYLOONG_BUFFER; addr += SKYLOONG_CHUNK_DATA) {
      const len = Math.min(SKYLOONG_CHUNK_DATA, SKYLOONG_BUFFER - addr);
      await this.send(0x1a, 0x01, addr, buf.subarray(addr, addr + len));
    }
    await this.send(0x1a, 0x02);
  }
}

export const skyloongGk104Protocol = defineDirect({
  id: 'skyloong-gk104',
  name: 'Skyloong GK104 Pro (direct lighting)',
  ids: [{ vendorId: SKYLOONG_VID, productId: SKYLOONG_PID, model: 'Skyloong GK104 Pro' }],
  channel: (c) =>
    notKeyboard(c) &&
    c.outputReports.some((r) => r.reportId === 0 && r.size === SKYLOONG_PACKET_BYTES),
  channelText: 'vendor output report 0 (64 B)',
  reference: SKYLOONG_SOURCE,
  canRelease: true,
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'Uses the ANSI full-size layout; side space LEDs follow the solid colour.',
  ],
  make: (g, i, model, o) =>
    new SkyloongGk104Driver(
      g,
      i,
      {
        protocolId: 'skyloong-gk104',
        protocolName: 'Skyloong GK104 Pro direct lighting (64-byte output reports)',
        model,
        leds: SKYLOONG_GK104_LEDS,
        size: 'full',
        rightMods: 'fn',
        source: SKYLOONG_SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: true,
        releaseOnDisconnect: true,
        solidExtras: SKYLOONG_SPACE_EXTRAS,
        brightness: { min: 0, max: SKYLOONG_MAX_BRIGHTNESS },
      },
      o,
    ),
});

export function skyloongGk104Simulator(): DirectSimulator {
  return new DirectSimulator(
    { vendorId: SKYLOONG_VID, productId: SKYLOONG_PID, productName: 'Skyloong GK104 Pro' },
    {
      usagePage: 0xff00,
      usage: 0x0001,
      inputReports: [],
      outputReports: [{ reportId: 0, size: SKYLOONG_PACKET_BYTES }],
      featureReports: [],
    },
  );
}
