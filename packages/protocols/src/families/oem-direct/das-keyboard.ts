import { Evidence, ProtocolError, TimeoutError, sleep } from '@openkey/core';
import type { DeviceInfo, Rgb, RgbConfig } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import { MockHidDevice } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { toIso } from '../common/iso.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect, notKeyboard } from './protocols.js';
import type { DriverOpts } from './protocols.js';

const common = [
  'LCtrl=0 LShift=1 Caps=2 Tab=3 `=4 Esc=5 LWin=6 A=8 Q=9 1=10',
  'LAlt=12 Z=13 S=14 W=15 2=16 F1=17 X=19 D=20 E=21 3=22 F2=23',
  'C=25 F=26 R=27 4=28 F3=29 V=31 G=32 T=33 5=34 F4=35',
  'Space=36 B=37 H=38 Y=39 6=40 F5=41 N=43 J=44 U=45 7=46 F6=47',
  'M=49 K=50 I=51 8=52 F7=53 ,=55 L=56 O=57 9=58 F8=59',
  "RAlt=60 .=61 ;=62 P=63 0=64 F9=65 RWin=66 /=67 '=68 [=69 -=70 F10=71",
  'Menu=72 ]=75 ==76 F11=77 RCtrl=78 RShift=79 Enter=80 Backspace=82 F12=83',
  'Left=84 Del=87 Ins=88 PrtSc=89 Down=90 Up=91 End=93 Home=94 ScrLk=95',
  'Right=96 PgDn=99 PgUp=100 Pause=101 KP0=102 KP1=103 KP4=104 KP7=105 NumLock=106',
  'KP2=109 KP5=110 KP8=111 KP/=112 KP.=114 KP3=115 KP6=116 KP9=117 KP*=118',
  'KPEnter=122 KP+=123 KP-=124 Sleep=126 Brightness=127 PlayPause=128 Next=129 QButton=130',
].join(' ');
export const DAS_US_LEDS = ledSlots(common + ' \\=7', 131);
export const DAS_EU_LEDS = ledSlots(common + ' ISO\\=7 ISO#=81', 131);

const id = 'das-keyboard-rgb';
const name = 'Das Keyboard RGB';
const source = OPENRGB('DasKeyboardController');
const modes = [0x1f, 8, 0x14];
const xor = (bytes: number[]) => bytes.reduce((a, b) => a ^ b, 0);

class DasDriver extends DirectLightingDriver {
  private traditional = false;
  private version: string | null = null;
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
        size: 'full',
        rightMods: 'win',
        leds: DAS_US_LEDS,
        canRelease: false,
        solidExtras: [126, 127, 128, 129, 130],
        effects: ['Flashing', 'Breathing', 'Spectrum Cycle'].map((name, i) => ({
          id: FIRST_BUILT_IN + i,
          name,
          controls: {
            color: true,
            colorful: false,
            brightness: false,
            speed: false,
            direction: [],
          },
        })),
      },
      o,
    );
    this.pause = o.sleep ?? sleep;
  }

  private async send(...bytes: number[]) {
    bytes.push(xor(bytes));
    const width = this.traditional ? 7 : bytes.length;
    for (let i = 0; i < bytes.length; i += width) {
      const packet = new Uint8Array(width);
      packet.set(bytes.slice(i, i + width));
      await this.tr().sendFeatureReport(1, packet);
      await this.pause(0.3);
    }
  }

  private async receive() {
    const bytes: number[] = [];
    let prefixed: boolean | undefined;
    while (bytes.length < 72) {
      const raw = await this.tr().receiveFeatureReport(1, 7);
      prefixed ??= raw[0] === 1 && raw[1] === 0xea;
      const part = prefixed ? raw.subarray(1) : raw;
      if (!part.length || (!bytes.length && !part[0])) break;
      bytes.push(...part);
      const size = bytes[1];
      if (size !== undefined && bytes.length >= size + 2) {
        if (!size || xor(bytes)) {
          throw new ProtocolError('Invalid Das Keyboard reply checksum or size.');
        }
        return Uint8Array.from(bytes.slice(2, size + 1));
      }
    }
    if (bytes.length) throw new ProtocolError('Incomplete Das Keyboard reply.');
    return null;
  }

  private async reply() {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.receive(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new TimeoutError('Das Keyboard reply timed out.')), 1000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  override async connect() {
    await super.connect();
    this.traditional = false;
    this.version = null;
    try {
      await this.send(0xea, 2, 0xb0);
      let data = await this.reply();
      if (!data) {
        this.traditional = true;
        await this.send(0xea, 2, 0xb0);
        data = await this.reply();
      }
      if (!data) throw new TimeoutError('Das Keyboard did not return its version.');
      const v = new TextDecoder().decode(data.subarray(2)).split('\0')[0]!;
      if (v.length < 17) throw new ProtocolError('Short Das Keyboard version.');
      this.version = v.slice(6, 8) + '.' + v.slice(15, 17) + '.0';
      const us = ['16', '63'].includes(v.slice(3, 5));
      const leds = us ? DAS_US_LEDS : DAS_EU_LEDS;
      const light = (key: string) => (leds.includes(key) ? leds.indexOf(key) : null);
      const layout = ansiLayout({
        id,
        name: this.spec.model + (us ? ' (US)' : ' (EU)'),
        size: 'full',
        rightMods: 'win',
        source,
        light,
      });
      if (!us) toIso(layout, light);
      Object.assign(this.getLayout(), layout);
      this.spec.leds = leds;
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  override async getDeviceInfo(): Promise<DeviceInfo> {
    const info = await super.getDeviceInfo();
    if (this.version) {
      info.firmware = {
        version: this.version,
        source: 'Das Keyboard version reply',
        confidence: Evidence.OBSERVED,
      };
    }
    return info;
  }

  protected override async takeControl() {}

  protected override sendEffect(c: RgbConfig) {
    return this.sendFrame(
      this.spec.leds.map(() => c.color),
      modes[c.effect - FIRST_BUILT_IN]!,
    );
  }

  protected override async sendFrame(frame: Rgb[], mode = 1) {
    for (const [i, { r, g, b }] of frame.entries()) {
      if (i === 130) await this.send(0xea, 6, 0x78, 6, r, g, b);
      else await this.send(0xea, 8, 0x78, 8, i, mode, r, g, b);
    }
    await this.send(0xea, 3, 0x78, 10);
    if (!(await this.reply())) throw new TimeoutError('Das Keyboard did not acknowledge Apply.');
  }
}

function protocol(four: boolean) {
  return defineDirect({
    id,
    name,
    reference: source,
    builtInEffects: true,
    ids: [
      { vendorId: 0x24f0, productId: 0x2037, model: 'Das Keyboard 4Q RGB' },
      { vendorId: 0x24f0, productId: 0x2020, model: 'Das Keyboard 5Q RGB' },
      { vendorId: 0x24f0, productId: 0x209a, model: 'Das Keyboard 5QS RGB' },
    ],
    channel: (c) =>
      (four ? c.usagePage === 1 && c.usage === 0x80 : notKeyboard(c)) &&
      c.featureReports.some((r) => r.reportId === 1),
    channelText: 'Feature 1 on 0001:0080 (4Q) or a non-keyboard, non-mouse collection',
    limitations: [
      'Browsers block the system-control collection the 4Q uses; set the 4Q with the OpenKey command line.',
    ],
    make: (g, i, m, o) => new DasDriver(g, i, m, o),
  });
}

const four = protocol(true);
const five = protocol(false);
const adapter = (pid: number) => (pid === 0x2037 ? four : five);
export const dasKeyboardProtocol: typeof four = {
  ...four,
  match: (g) => adapter(g.identity.productId).match(g),
  probe: (ctx) => adapter(ctx.group.identity.productId).probe(ctx),
  createDriver: (g, o) => adapter(g.identity.productId).createDriver(g, o),
};

export function createDasKeyboardSimulator(
  productId = 0x2037,
  traditional = false,
  eu = false,
  prefix = false,
) {
  const replies: Uint8Array[] = [];
  function enqueue(data: number[]) {
    const bytes = [0xea, data.length + 1, ...data];
    bytes.push(xor(bytes));
    while (bytes.length) {
      const p = new Uint8Array(prefix ? 8 : 7);
      if (prefix) p[0] = 1;
      p.set(bytes.splice(0, 7), prefix ? 1 : 0);
      replies.push(p);
    }
  }
  const channel = {
    usagePage: 1,
    usage: 0x80,
    inputReports: [],
    outputReports: [],
    featureReports: [{ reportId: 1, size: traditional ? 7 : 10 }],
  };
  const identity = { vendorId: 0x24f0, productId, productName: name };
  const device = new MockHidDevice(identity, [
    {
      info: { collections: [channel] },
      behavior: {
        onFeatureSet: (_, p) => {
          if (p[0] !== 0xea) return;
          if (p[1] === 2 && (!traditional || p.length === 7)) {
            const version = eu ? '00000012000000034' : '00016012000000034';
            enqueue([0, 0, ...new TextEncoder().encode(version)]);
          }
          if (p[1] === 3) enqueue([0x78, 10]);
        },
        onFeatureGet: () => replies.shift() ?? new Uint8Array(),
      },
    },
  ]);
  return { device };
}
