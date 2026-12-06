import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  clamp,
  configurable,
  emptyCapabilities,
  feature,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyboardLayout,
  PerKeyRgb,
  RgbConfig,
  StateStore,
  TransportMode,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  MOUNTAIN_60_MAGIC,
  MOUNTAIN_DIR_CODES,
  MOUNTAIN_EFFECTS,
  MOUNTAIN_EVEREST_MAX_LEDS,
  MOUNTAIN_PROTOCOL_ID,
  MOUNTAIN_REPORT_BYTES,
  MountainEffectId,
} from './constants.js';
import type { MountainModel } from './constants.js';

const SOURCE = 'OpenRGB MountainKeyboardController & Mountain60KeyboardController (facts only)';
const DEFAULT_RGB: RgbConfig = {
  effect: MountainEffectId.STATIC,
  color: { r: 0, g: 200, b: 255 },
  color2: { r: 255, g: 0, b: 128 },
  colorful: false,
  brightness: 4,
  speed: 2,
  direction: 'right',
};

const M60_MODE_MAP: Readonly<Record<number, number>> = {
  [MountainEffectId.STATIC]: 0x01,
  [MountainEffectId.WAVE]: 0x02,
  [MountainEffectId.TORNADO]: 0x03,
  [MountainEffectId.BREATHING]: 0x04,
  [MountainEffectId.REACTIVE]: 0x05,
  [MountainEffectId.MATRIX]: 0x06,
  [MountainEffectId.CUSTOM]: 0x07,
  [MountainEffectId.OFF]: 0x09,
};

export class MountainEverestDriver extends BaseKeyboardDriver {
  readonly protocolId = MOUNTAIN_PROTOCOL_ID;
  readonly transport: TransportMode;
  private t: HidTransport | null = null;
  private readonly layout: KeyboardLayout;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly modelInfo: MountainModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    let nextIdx = 0;
    this.layout = ansiLayout({
      id: `mountain-${modelInfo.size}`,
      name: `Mountain ${modelInfo.model}`,
      size: modelInfo.size === 'full' ? 'full' : 'tkl',
      rightMods: 'fn',
      light: () => nextIdx++,
      slot: () => -1,
      source:
        'Mountain Everest / Everest 60 LED layout (OpenRGB MountainKeyboardController, facts only).',
    });
  }

  private get key(): string {
    return `mountain/${this.modelInfo.productId.toString(16)}`;
  }

  private async featureXfer(cmd: number, setup: (buf: Uint8Array) => void): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    const p = new Uint8Array(MOUNTAIN_REPORT_BYTES);
    p[0] = cmd;
    p.set(MOUNTAIN_60_MAGIC, 1);
    setup(p);
    await this.t.sendFeatureReport(0, p);
    await this.t.receiveFeatureReport(0, MOUNTAIN_REPORT_BYTES).catch(() => undefined);
  }

  private async everestSend(setup: (buf: Uint8Array) => void): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    const p = new Uint8Array(MOUNTAIN_REPORT_BYTES);
    setup(p);
    await this.t.sendOutputReport(0, p);
  }

  async connect(): Promise<void> {
    this.t = await this.opts.open(this.iface);
  }

  async disconnect(): Promise<void> {
    const t = this.t;
    this.t = null;
    await t?.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: `Mountain ${this.modelInfo.model}`,
      profileId: this.key.replace('/', '-'),
      identity: this.group.identity,
      firmware: { version: null, source: SOURCE, confidence: Evidence.UNKNOWN },
      transport: this.transport,
      protocol: {
        id: MOUNTAIN_PROTOCOL_ID,
        name:
          this.modelInfo.generation === 'everest60'
            ? 'Mountain Everest 60 (0xFFFF feature)'
            : 'Mountain Everest (0xFF00 output)',
      },
      battery: null,
      fields: [],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'USB identity (3282)',
    });
    c.rgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value:
        '8 onboard lighting modes saved to keyboard flash (Static, Wave, Tornado, Breathing, Reactive, Matrix, Custom, Off)',
    });
    c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value: `${this.layout.keys.length} keys`,
    });
    return c;
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: [...MOUNTAIN_EFFECTS],
      brightness: { min: 0, max: 4 },
      speed: { min: 0, max: 4 },
      offEffect: MountainEffectId.OFF,
      customEffect: MountainEffectId.CUSTOM,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (await this.opts.store.get<RgbConfig>(this.key)) ?? DEFAULT_RGB;
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    const brightness = clamp(Math.round(config.brightness), 0, 4);
    const speed = clamp(Math.round(config.speed), 0, 4);
    const brightPct = brightness * 25;
    const speedPct = speed * 25;
    const r = clamp(Math.round(config.color.r), 0, 255);
    const g = clamp(Math.round(config.color.g), 0, 255);
    const b = clamp(Math.round(config.color.b), 0, 255);
    const dir = MOUNTAIN_DIR_CODES[config.direction] ?? 0x00;

    if (this.modelInfo.generation === 'everest60') {
      const m60 = M60_MODE_MAP[config.effect] ?? 0x01;
      await this.featureXfer(0x16, (p) => {
        p[4] = 0x01;
        p[8] = m60;
      });
      await this.featureXfer(0x17, (p) => {
        p[4] = m60;
        p[6] = m60 === 0x01 ? 0x32 : speedPct;
        p[7] = brightPct;
        p[8] = config.colorful ? 0x02 : 0x00;
        p[9] = dir;
        p[11] = r;
        p[12] = g;
        p[13] = b;
      });
      await this.featureXfer(0x1a, (p) => {
        p[4] = m60;
      });
    } else {
      await this.everestSend((p) => {
        p[0] = 0x14;
        p[1] = 0x00;
        p[4] = 0x01;
        p[5] = config.effect;
      });
      if (config.effect === MountainEffectId.OFF) {
        await this.everestSend((p) => {
          p.set([0x14, 0x2c, 0x0c, 0x00, 0xff, 0x64, 0xff, 0xff, 0xff]);
        });
      } else if (config.effect === MountainEffectId.STATIC) {
        await this.everestSend((p) => {
          p.set([0x14, 0x2c, 0x00, 0x00, 0xff, brightPct, 0x00, 0xff, 0xff, r, g, b]);
        });
      } else {
        const msgMap: Record<number, number> = {
          [MountainEffectId.WAVE]: 0x04,
          [MountainEffectId.TORNADO]: 0x07,
          [MountainEffectId.BREATHING]: 0x01,
          [MountainEffectId.REACTIVE]: 0x03,
          [MountainEffectId.MATRIX]: 0x09,
        };
        const msg = msgMap[config.effect] ?? 0x04;
        await this.everestSend((p) => {
          p[0] = 0x14;
          p[1] = 0x2c;
          p[2] = msg;
          p[4] = speedPct;
          p[5] = brightPct;
          p[6] = config.colorful ? 0x02 : 0x00;
          p[7] = dir;
          p[8] = config.colorful ? 0x02 : 0x00;
          if (!config.colorful) {
            p[9] = 0x01;
            p[10] = 0x64;
            p[11] = r;
            p[12] = g;
            p[13] = b;
            p[14] = 0xff;
          } else {
            p[10] = 0xff;
            p[14] = 0xff;
          }
        });
      }
      await this.everestSend((p) => {
        p[0] = 0x13;
        p[1] = 0x55;
        p[4] = config.effect;
      });
    }

    await this.opts.store.set(this.key, { ...config, brightness, speed });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return (await this.opts.store.get<PerKeyRgb>(`${this.key}/per-key`)) ?? {};
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    const prev = await this.getRgbConfig();
    const brightness = clamp(Math.round(prev.brightness), 0, 4);
    const brightPct = brightness * 25;

    if (this.modelInfo.generation === 'everest60') {
      const entries = Object.entries(colors).map(([k, rgb]) => [
        Number(k) & 0xff,
        clamp(Math.round(rgb.r), 0, 255),
        clamp(Math.round(rgb.g), 0, 255),
        clamp(Math.round(rgb.b), 0, 255),
      ]);
      const flat = new Uint8Array(entries.length * 4);
      entries.forEach((e, i) => flat.set(e, i * 4));
      await this.featureXfer(0x34, (p) => {
        p[4] = brightPct;
        p[5] = 0xc0;
      });
      const chunkMax = 56;
      for (let off = 0; off < flat.length; off += chunkMax) {
        const size = Math.min(chunkMax, flat.length - off);
        const flag = off + size >= flat.length ? 0x0a : 0x0e;
        await this.featureXfer(0x35, (p) => {
          p[4] = flag;
          p.fill(0xff, 8);
          p.set(flat.subarray(off, off + size), 8);
        });
      }
      await this.featureXfer(0x36, () => {});
    } else {
      const buf = new Uint8Array(MOUNTAIN_EVEREST_MAX_LEDS * 3);
      for (const [idxStr, rgb] of Object.entries(colors)) {
        const idx = Number(idxStr);
        if (idx < 0 || idx >= MOUNTAIN_EVEREST_MAX_LEDS) continue;
        buf[idx * 3] = clamp(Math.round(rgb.r), 0, 255);
        buf[idx * 3 + 1] = clamp(Math.round(rgb.g), 0, 255);
        buf[idx * 3 + 2] = clamp(Math.round(rgb.b), 0, 255);
      }
      // Start packet
      await this.everestSend((p) => {
        p.fill(0xff);
        p[0] = 0x14;
        p[1] = 0x2c;
        p[2] = 0x0a;
        p[3] = 0x00;
        p[5] = brightPct;
      });
      const chunkMax = 57;
      let pktNo = 0;
      for (let off = 0; off < buf.length; off += chunkMax) {
        const size = Math.min(chunkMax, buf.length - off);
        const seq = pktNo++;
        await this.everestSend((p) => {
          p[0] = 0x14;
          p[1] = 0x2c;
          p[3] = 0x01;
          p[4] = seq;
          p[5] = brightPct;
          p.set(buf.subarray(off, off + size), 7);
        });
      }
      for (let i = 0; i < 3; i++) {
        await this.everestSend((p) => {
          p[0] = 0x14;
          p[1] = 0xa0;
          p[2] = i;
        });
      }
    }
    await this.opts.store.set(`${this.key}/per-key`, colors);
  }
}
