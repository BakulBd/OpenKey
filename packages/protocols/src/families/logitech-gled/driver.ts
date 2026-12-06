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
import { ansiKeys, ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  LOGITECH_GLED_PROTOCOL_ID,
  LOGITECH_GLED_REPORT_LONG,
  LOGITECH_GLED_REPORT_SHORT,
} from './constants.js';
import type { LogitechGledModel } from './constants.js';

const SRC = 'Logitech G-Series wired RGB protocol (clean-room MIT from g810-led facts)';

const FX_MODES = [
  { id: 0, name: 'Off', group: 0, variant: 0, color: false, speed: false },
  { id: 1, name: 'Solid Colour', group: 1, variant: 0, color: true, speed: false },
  { id: 2, name: 'Breathing', group: 2, variant: 0, color: true, speed: true },
  { id: 3, name: 'Color Cycle', group: 3, variant: 0, color: false, speed: true },
  { id: 4, name: 'Horizontal Wave', group: 4, variant: 1, color: false, speed: true },
  { id: 5, name: 'Vertical Wave', group: 4, variant: 2, color: false, speed: true },
  { id: 6, name: 'Center Wave', group: 4, variant: 3, color: false, speed: true },
] as const;

const RGB_MIRROR_KEY = 'logitech-gled/rgb';

export class LogitechGledDriver extends BaseKeyboardDriver {
  readonly protocolId = LOGITECH_GLED_PROTOCOL_ID;
  readonly transport: TransportMode = 'usb';
  private tr: HidTransport | null = null;
  private readonly layout: KeyboardLayout;
  private lastRgb: RgbConfig = {
    effect: 1,
    color: { r: 0, g: 180, b: 255 },
    colorful: false,
    brightness: 5,
    speed: 3,
    direction: 'right',
  };

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly model: LogitechGledModel,
    private readonly store: StateStore,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
  ) {
    super();
    const usageByName = new Map(ansiKeys(model.size, 'win').map((k) => [k.name, k.usage]));
    this.layout = ansiLayout({
      id: `logitech-${model.productId.toString(16)}`,
      name: `Logitech ${model.model}`,
      size: model.size,
      rightMods: 'win',
      light: (n) => {
        if (!model.perKey) return null;
        const u = usageByName.get(n) ?? 0;
        return u > 0 ? u : null;
      },
      source: SRC,
    });
  }

  async connect(): Promise<void> {
    this.tr = await this.open(this.iface);
    const saved = await this.store.get<RgbConfig>(RGB_MIRROR_KEY);
    if (saved) this.lastRgb = saved;
  }

  async disconnect(): Promise<void> {
    const t = this.tr;
    this.tr = null;
    await t?.close().catch(() => undefined);
  }

  private t(): HidTransport {
    if (!this.tr) throw new ProtocolError('Not connected');
    return this.tr;
  }

  private async commit(): Promise<void> {
    if (!this.model.commitPayload) return;
    const pkt = new Uint8Array(19);
    pkt.set(this.model.commitPayload);
    await this.t().sendOutputReport(LOGITECH_GLED_REPORT_SHORT, pkt);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.INFERRED,
      source: SRC,
    });
    c.rgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SRC,
      value: 'Off, Solid, Breathing, Cycle, Horizontal/Vertical/Center Wave',
    });
    if (this.model.perKey) {
      c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: SRC,
        value: 'Per-Key RGB & Pattern Studio (report 0x12 + commit)',
      });
    }
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.group.identity,
      profileId: `logitech-gled-${this.model.productId.toString(16)}`,
      model: `Logitech ${this.model.model}`,
      firmware: { version: null, source: 'USB HID descriptor', confidence: Evidence.INFERRED },
      transport: 'usb',
      protocol: { id: this.protocolId, name: 'Logitech G-Series Wired RGB' },
      fields: [],
    };
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: FX_MODES.map((m) => ({
        id: m.id,
        name: m.name,
        controls: {
          color: m.color,
          colorful: !m.color && m.id !== 0,
          brightness: m.id !== 0,
          speed: m.speed,
          direction: [],
        },
      })),
      brightness: { min: 0, max: 5 },
      speed: { min: 1, max: 5 },
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return { ...this.lastRgb };
  }

  override async setRgbConfig(cfg: RgbConfig): Promise<void> {
    const mode = FX_MODES.find((m) => m.id === cfg.effect) ?? FX_MODES[1]!;
    const scale = clamp(cfg.brightness, 0, 5) / 5;
    const r = Math.round(clamp(cfg.color.r, 0, 255) * scale);
    const g = Math.round(clamp(cfg.color.g, 0, 255) * scale);
    const b = Math.round(clamp(cfg.color.b, 0, 255) * scale);
    // Speed 1..5 -> period 10000 ms (slow) .. 1500 ms (fast)
    const periodMs = Math.max(1000, 12000 - clamp(cfg.speed, 1, 5) * 2100);
    const [p0, p1] = this.model.fxPrefix;
    // Report ID 0x11 (19B payload): [0xFF, p0, p1, part=0(keys), group, R, G, B, perHi, perLo, perHi, perLo, variant, 0x64, perHi, storage=0]
    const pkt = new Uint8Array(19);
    pkt.set([
      0xff,
      p0,
      p1,
      0x00,
      mode.group,
      r,
      g,
      b,
      (periodMs >> 8) & 0xff,
      periodMs & 0xff,
      (periodMs >> 8) & 0xff,
      periodMs & 0xff,
      mode.variant,
      0x64,
      (periodMs >> 8) & 0xff,
      0x00,
    ]);
    await this.t().sendOutputReport(LOGITECH_GLED_REPORT_SHORT, pkt);
    this.lastRgb = { ...cfg };
    await this.store.set(RGB_MIRROR_KEY, this.lastRgb);
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const out: PerKeyRgb = {};
    for (const k of this.layout.keys) {
      if (k.light !== null) out[k.light] = { ...this.lastRgb.color };
    }
    return out;
  }

  override async setPerKeyRgb(map: PerKeyRgb): Promise<void> {
    if (!this.model.perKey) {
      throw new ProtocolError(`Logitech ${this.model.model} does not support per-key RGB.`);
    }
    const entries = Object.entries(map)
      .map(([k, rgb]) => ({ key: Number(k), rgb }))
      .filter((e) => e.key > 0 && e.key < 0xff);
    // Report ID 0x12 (63B payload): 7-byte key-group header + up to 14 keys × 4 bytes [key, R, G, B].
    for (let i = 0; i < entries.length; i += 14) {
      const chunk = entries.slice(i, i + 14);
      const pkt = new Uint8Array(63);
      pkt.set(this.model.keyGroupPrefix);
      let off = this.model.keyGroupPrefix.length;
      for (const e of chunk) {
        pkt[off++] = e.key & 0xff;
        pkt[off++] = clamp(e.rgb.r, 0, 255);
        pkt[off++] = clamp(e.rgb.g, 0, 255);
        pkt[off++] = clamp(e.rgb.b, 0, 255);
      }
      await this.t().sendOutputReport(LOGITECH_GLED_REPORT_LONG, pkt);
    }
    await this.commit();
  }
}
