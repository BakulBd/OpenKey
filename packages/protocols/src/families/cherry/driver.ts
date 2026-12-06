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
  SettingsSchema,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  CHERRY_BRIGHTNESS_MAX,
  CHERRY_BRIGHTNESS_MIN,
  CHERRY_COLOR_BYTES,
  CHERRY_COLOR_CHUNK,
  CHERRY_CUSTOM_MODE,
  CHERRY_EFFECTS,
  CHERRY_LED_INDEX,
  CHERRY_POLLING_RATES,
  CHERRY_PROTOCOL_ID,
  CHERRY_REPORT_ID,
  CHERRY_SPEED_MAX,
  CHERRY_SPEED_MIN,
  CherryCmd,
  CherryParam,
  cherryPacket,
} from './constants.js';
import type { CherryModel } from './models.js';

const SOURCE = 'OpenRGB CherryKeyboardController & skraus-dev/cherryrgb-rs (facts only)';
const DEFAULT_RGB: RgbConfig = {
  effect: 0x03,
  color: { r: 255, g: 0, b: 0 },
  colorful: false,
  brightness: CHERRY_BRIGHTNESS_MAX,
  speed: 2,
  direction: 'right',
};

export class CherryDriver extends BaseKeyboardDriver {
  readonly protocolId = CHERRY_PROTOCOL_ID;
  readonly transport: TransportMode;
  private t: HidTransport | null = null;
  private readonly layout: KeyboardLayout;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly modelInfo: CherryModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = ansiLayout({
      id: `cherry-${modelInfo.size}`,
      name: `Cherry ${modelInfo.model}`,
      size: modelInfo.size,
      rightMods: 'fn',
      light: (n) => CHERRY_LED_INDEX[n] ?? null,
      slot: (n) => CHERRY_LED_INDEX[n] ?? -1,
      source:
        'Cherry 6 × 21 column-major LED matrix (OpenRGB CherryKeyboardController, facts only).',
    });
  }

  private get key(): string {
    return `cherry/${this.modelInfo.productId.toString(16)}`;
  }

  private async xfer(pkt: Uint8Array): Promise<Uint8Array | null> {
    if (!this.t) throw new ProtocolError('Not connected');
    this.t.drainInput();
    await this.t.sendOutputReport(CHERRY_REPORT_ID, pkt);
    return this.t.readInputReport(200);
  }

  private async withSession<T>(fn: () => Promise<T>): Promise<T> {
    await this.xfer(cherryPacket(CherryCmd.BEGIN));
    try {
      return await fn();
    } finally {
      await this.xfer(cherryPacket(CherryCmd.END));
    }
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
      model: `Cherry ${this.modelInfo.model}`,
      profileId: this.key.replace('/', '-'),
      identity: this.group.identity,
      firmware: { version: null, source: SOURCE, confidence: Evidence.UNKNOWN },
      transport: this.transport,
      protocol: { id: CHERRY_PROTOCOL_ID, name: 'Cherry RGB (0xFF1C report 4)' },
      battery: null,
      fields: [],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'USB identity and 0xFF1C descriptor',
    });
    c.rgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value: `${CHERRY_EFFECTS.length} onboard effects, brightness 0–4, speed 0–4, rainbow and RGB colour`,
      note: 'Stored on the keyboard via command 0x06. OpenKey remembers what it last wrote.',
    });
    if (this.modelInfo.perKey) {
      c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: SOURCE,
        value: `${this.layout.keys.filter((k) => k.light !== null).length} keys`,
        note: 'Written in 54-byte chunks (0x0B) and activated with Custom mode (0x08).',
      });
    }
    c.pollingRate = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value: '125 / 250 / 500 / 1000 Hz',
    });
    return c;
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: [...CHERRY_EFFECTS],
      brightness: { min: CHERRY_BRIGHTNESS_MIN, max: CHERRY_BRIGHTNESS_MAX },
      speed: { min: CHERRY_SPEED_MIN, max: CHERRY_SPEED_MAX },
      customEffect: CHERRY_CUSTOM_MODE,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (await this.opts.store.get<RgbConfig>(this.key)) ?? DEFAULT_RGB;
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    if (!CHERRY_EFFECTS.some((e) => e.id === config.effect)) {
      throw new ProtocolError(`Unsupported Cherry lighting mode ${config.effect}.`);
    }
    const brightness = clamp(
      Math.round(config.brightness),
      CHERRY_BRIGHTNESS_MIN,
      CHERRY_BRIGHTNESS_MAX,
    );
    const speed = clamp(Math.round(config.speed), CHERRY_SPEED_MIN, CHERRY_SPEED_MAX);
    const wireSpeed = CHERRY_SPEED_MAX - speed;
    const dir = config.direction === 'left' ? 1 : 0;
    const paramData = [
      9, // parameter_size
      CherryParam.MODE_EX,
      0x00,
      0x55,
      0x00,
      config.effect,
      brightness,
      wireSpeed,
      dir,
      config.colorful ? 1 : 0,
      clamp(Math.round(config.color.r), 0, 255),
      clamp(Math.round(config.color.g), 0, 255),
      clamp(Math.round(config.color.b), 0, 255),
    ];
    await this.withSession(async () => {
      await this.xfer(cherryPacket(CherryCmd.SET_PARAMETER, paramData));
    });
    await this.opts.store.set(this.key, { ...config, brightness, speed });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return (await this.opts.store.get<PerKeyRgb>(`${this.key}/per-key`)) ?? {};
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const buf = new Uint8Array(CHERRY_COLOR_BYTES);
    for (const [idxStr, rgb] of Object.entries(colors)) {
      const idx = Number(idxStr);
      if (idx < 0 || idx * 3 + 2 >= buf.length) continue;
      buf[idx * 3] = clamp(Math.round(rgb.r), 0, 255);
      buf[idx * 3 + 1] = clamp(Math.round(rgb.g), 0, 255);
      buf[idx * 3 + 2] = clamp(Math.round(rgb.b), 0, 255);
    }
    await this.withSession(async () => {
      for (let off = 0; off < buf.length; off += CHERRY_COLOR_CHUNK) {
        const size = Math.min(CHERRY_COLOR_CHUNK, buf.length - off);
        const body = new Uint8Array(4 + size);
        body[0] = size;
        body[1] = off & 0xff;
        body[2] = (off >> 8) & 0xff;
        body[3] = 0x00;
        body.set(buf.subarray(off, off + size), 4);
        await this.xfer(cherryPacket(CherryCmd.WRITE_CUSTOM_COLOR, body));
      }
      const prev = await this.getRgbConfig();
      const paramData = [
        9,
        CherryParam.MODE_EX,
        0x00,
        0x55,
        0x00,
        CHERRY_CUSTOM_MODE,
        clamp(Math.round(prev.brightness), CHERRY_BRIGHTNESS_MIN, CHERRY_BRIGHTNESS_MAX),
        2,
        0,
        0,
        0,
        0,
        0,
      ];
      await this.xfer(cherryPacket(CherryCmd.SET_PARAMETER, paramData));
    });
    await this.opts.store.set(`${this.key}/per-key`, colors);
  }

  override getSettingsSchema(): SettingsSchema {
    return {
      pollingRateHz: CHERRY_POLLING_RATES.map((p) => ({ value: p.hz, label: `${p.hz} Hz` })),
    };
  }

  override async getPollingRate(): Promise<number> {
    const s = await this.opts.store.get<SystemSettings>(`${this.key}/settings`);
    return s?.pollingRateHz ?? 1000;
  }

  override async setPollingRate(hz: number): Promise<void> {
    const entry = CHERRY_POLLING_RATES.find((p) => p.hz === hz);
    if (!entry) throw new ProtocolError(`Unsupported Cherry polling rate ${hz} Hz.`);
    await this.withSession(async () => {
      await this.xfer(
        cherryPacket(CherryCmd.SET_PARAMETER, [
          1,
          CherryParam.POLLING_RATE,
          0x00,
          0x55,
          entry.code,
        ]),
      );
    });
    await this.opts.store.set(`${this.key}/settings`, { pollingRateHz: hz });
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    return { pollingRateHz: await this.getPollingRate() };
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    if (settings.pollingRateHz !== undefined) await this.setPollingRate(settings.pollingRateHz);
  }
}
