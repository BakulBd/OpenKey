import { Evidence, PLANE_DIRECTIONS, TimeoutError, planeDirection } from '@openkey/core';
import type { DeviceInfo, EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { Mutex } from '../common/mutex.js';
import type { DriverOpts } from '../oem-direct/protocols.js';
import { mapping, source } from './boards.js';
import type { Board } from './boards.js';

function packet(...bytes: number[]) {
  const data = new Uint8Array(64);
  data.set(bytes);
  return data;
}

function magic(p: number) {
  return packet(0x56, 0x81, 0, 0, 1, 0, 0, 0, p, 0, 0, 0, 0xbb, 0xbb, 0xbb, 0xbb);
}

const startup = [
  packet(0x12),
  packet(0x12, 0x20),
  packet(0x12, 1),
  packet(0x12, 0x22),
  packet(0x42, 0, 0, 0, 1, 0, 0, 1, 1),
  packet(0x43, 0, 0, 0, 1),
];
const select = packet(0x51, 0, 0, 0, 5);
const init: Record<string, Uint8Array[]> = {
  SK620: [magic(9)],
  SK622: [...startup, magic(9)],
  SK630: [packet(0x51, 0, 0, 0, 12)],
  SK650: [packet(0x51, 0, 0, 0, 12)],
  SK652: [...startup, magic(12)],
  SK653: [...startup, magic(12)],
  CK530: [select, magic(10)],
  'CK530 V2': [select, magic(10)],
  MK730: [select, magic(10)],
  'CK550 V2': [select, magic(9)],
  'CK550 V1 / CK552': [packet(0x41, 0x80), magic(1)],
  MK750: [magic(10)],
  MK850: [magic(10)],
};

// The shared speed slider runs from slow to fast, even for descending wire ranges.
const whiteModes: [string, number, number, number][] = [
  ['Static', 0, 0, 1],
  ['Breathing', 0x46, 0x27, 1],
  ['Spectrum Cycle', 0x96, 0x68, 0],
  ['Reactive', 0x3c, 0x2f, 2],
  ['Rainbow Wave', 0x48, 0x2a, 1],
  ['Ripple Effect', 0x96, 0x62, 2],
  ['Cross', 0x2a, 0x48, 2],
  ['Raindrops', 0x40, 0x08, 2],
  ['Starfield', 0x46, 0x32, 2],
  ['Snake', 0x48, 0x2a, 0],
];

const whiteEffects: EffectDescriptor[] = whiteModes.map(([name, , , count], code) => ({
  id: FIRST_BUILT_IN + code,
  name,
  controls: {
    color: count > 0,
    color2: count === 2,
    colorful: code === 5,
    brightness: false,
    speed: code !== 0,
    direction: code === 4 ? [...PLANE_DIRECTIONS] : [],
  },
}));

function white(c?: Rgb) {
  const value = c ? Math.max(c.r, c.g, c.b) : 0;
  return [value, value, value];
}

export class CoolerMasterDriver extends DirectLightingDriver {
  private readonly wire = new Mutex();
  private version: string | null = null;
  private reason = 'Firmware has not been queried.';

  constructor(
    group: HidDeviceGroup,
    iface: HidInterfaceInfo,
    private readonly board: Board,
    opts: DriverOpts,
  ) {
    super(
      group,
      iface,
      {
        protocolId: 'cooler-master',
        protocolName: 'Cooler Master direct lighting',
        model: 'Cooler Master ' + board.model,
        ...mapping(board, false),
        source,
        evidence: Evidence.INFERRED,
        canRelease: true,
        releaseOnDisconnect: true,
        solidExtras: board.otherLeds,
        ...(group.identity.productId === 0x0047
          ? { effects: whiteEffects, speed: { min: 0, max: 100 } }
          : {}),
      },
      opts,
    );
  }

  private exchange(...packets: Uint8Array[]) {
    return this.wire.run(async () => {
      const t = this.tr();
      t.drainInput();
      let reply: Uint8Array | null = null;
      for (const data of packets) {
        await t.sendOutputReport(0, data);
        reply = await t.readInputReport(200);
        if (!reply) throw new TimeoutError('Cooler Master keyboard did not answer.');
      }
      return reply!;
    });
  }

  override async connect() {
    await super.connect();
    const first = this.board.gen === 1;
    this.version = null;
    try {
      const data = await this.exchange(first ? packet(1, 2) : packet(0x12, 0x20));
      const decoder = new TextDecoder(first ? 'ascii' : 'utf-16le');
      const text = decoder.decode(data.subarray(first ? 4 : 8));
      const value = text.split('\0')[0]!.trim();
      const format = first ? /^[123]\.\d+\.\d+$/ : /^V\d+\.\d+\.\d+$/;
      if (format.test(value)) this.version = value;
      this.reason = 'No recognizable firmware version in the reply.';
    } catch (error) {
      this.reason = 'Firmware read failed: ' + String(error);
    }
    const product = this.group.identity.productName;
    const iso = first ? this.version?.startsWith('2.') : /\bEU\b/i.test(product);
    const active = mapping(this.board, !!iso);
    // The base also uses this layout for the capability count and leds for solid frames.
    Object.assign(this.getLayout(), active.layout);
    this.spec.leds = active.leds;
  }

  override async getDeviceInfo(): Promise<DeviceInfo> {
    const info = await super.getDeviceInfo();
    info.firmware = {
      version: this.version,
      source: this.version ? 'Cooler Master firmware reply' : this.reason,
      confidence: this.version ? Evidence.OBSERVED : Evidence.UNKNOWN,
    };
    return info;
  }

  protected override async takeControl() {
    if (this.board.gen === 1) await this.exchange(packet(0x41, 2));
    else await this.exchange(packet(0x41, 5), ...init[this.board.model]!);
  }

  protected override async releaseControl() {
    await this.exchange(packet(0x41, 0));
  }

  protected override async sendEffect(c: RgbConfig) {
    const code = c.effect - FIRST_BUILT_IN;
    const [, slow, fast, colors] = whiteModes[code]!;
    const speed = Math.round(slow + ((fast - slow) * c.speed) / 100);
    const direction = { left: 0, right: 4, up: 6, down: 2 }[planeDirection(c.direction)];
    const p = packet(0x51, 0x2c, 0, 0, code);
    p.fill(255, 8);
    if (code !== 0) p.set([speed, 0, 255], 5);
    if (code === 4) p[6] = direction;
    if (code === 5 && c.colorful) p[6] = 0x80;
    if (code === 7) p.set([0x6a, 0, speed], 5);
    if (code === 8) p[7] = 0x10;
    p.set(white(colors ? c.color : undefined), 10);
    p.set(white(colors === 2 ? c.color2 : undefined), 13);
    await this.exchange(packet(0x41, 1), packet(0x51, 0x28, 0, 0, code), p);
  }

  protected override async sendFrame(frame: Rgb[]) {
    const rgb = Uint8Array.from(
      this.group.identity.productId === 0x0047
        ? frame.flatMap((c) => white(c))
        : frame.flatMap(({ r, g, b }) => [r, g, b]),
    );
    const packets: Uint8Array[] = [];
    if (this.board.gen === 1) {
      for (let i = 0; i < 8; i++) {
        packets.push(packet(0xc0, 2, i * 2, 0, ...rgb.subarray(i * 48, i * 48 + 48)));
      }
    } else {
      const head = packet(0x56, 0x83, 0, 0, 1, 0, 0, 0, 0x80, 1, 0, 0xc1);
      head.fill(0xff, 16, 20);
      head.set(rgb.subarray(0, 40), 24);
      packets.push(head);
      // The first split falls inside LED 13. The last packet ends with one padding byte.
      for (let i = 1; i <= 9; i++) {
        const start = 40 + (i - 1) * 60;
        packets.push(packet(0x56, 0x83, i, 0, ...rgb.subarray(start, start + 60)));
      }
      packets.push(packet(0x51, 0x28, 0, 0, 0xff));
    }
    await this.exchange(...packets);
  }
}
