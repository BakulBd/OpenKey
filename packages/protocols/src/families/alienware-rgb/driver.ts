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

/**
 * Alienware AW410K (`04F2:1968`) and AW510K (`04F2:1830`) RGB lighting protocol.
 * Clean-room MIT implementation from public `k-rgb` protocol facts (64-byte HID output + feature reports).
 */
export const ALIENWARE_PROTOCOL_ID = 'alienware-rgb';
export const ALIENWARE_VID = 0x04f2;
export const ALIENWARE_REPORT_BYTES = 64;

export interface AlienwareModel {
  productId: number;
  model: string;
}

export const ALIENWARE_MODELS: readonly AlienwareModel[] = [
  { productId: 0x1968, model: 'AW410K RGB Mechanical Keyboard' },
  { productId: 0x1830, model: 'AW510K Low-Profile RGB Keyboard' },
];

export function alienwareModel(vendorId: number, productId: number): AlienwareModel | undefined {
  if (vendorId !== ALIENWARE_VID) return undefined;
  return ALIENWARE_MODELS.find((m) => m.productId === productId);
}

const SRC = 'Alienware AW410K/AW510K RGB protocol (clean-room MIT from k-rgb facts)';
const RGB_MIRROR_KEY = 'alienware-rgb/rgb';

const ALIENWARE_EFFECTS = [
  { id: 0x00, name: 'Off', color: false, speed: false },
  { id: 0x01, name: 'Static', color: true, speed: false },
  { id: 0x02, name: 'Pulse', color: true, speed: true },
  { id: 0x03, name: 'Breathing', color: true, speed: true },
  { id: 0x04, name: 'Spectrum', color: false, speed: true },
  { id: 0x05, name: 'Rainbow Wave', color: false, speed: true },
] as const;

export class AlienwareRgbDriver extends BaseKeyboardDriver {
  readonly protocolId = ALIENWARE_PROTOCOL_ID;
  readonly transport: TransportMode = 'usb';
  private tr: HidTransport | null = null;
  private readonly layout: KeyboardLayout;
  private lastRgb: RgbConfig = {
    effect: 0x01,
    color: { r: 0, g: 220, b: 255 },
    colorful: false,
    brightness: 5,
    speed: 3,
    direction: 'right',
  };

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly model: AlienwareModel,
    private readonly store: StateStore,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
  ) {
    super();
    const keys = ansiKeys('full', 'win');
    const idxByName = new Map(keys.map((k, i) => [k.name, i + 1]));
    this.layout = ansiLayout({
      id: `alienware-${model.productId.toString(16)}`,
      name: `Alienware ${model.model}`,
      size: 'full',
      rightMods: 'win',
      light: (n) => idxByName.get(n) ?? null,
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

  private async featurePrelude(a: number, b: number, c: number, d: number): Promise<void> {
    const buf = new Uint8Array(ALIENWARE_REPORT_BYTES);
    buf[0] = a;
    buf[1] = b;
    buf[2] = c;
    buf[3] = d;
    await this.t().sendFeatureReport(0, buf);
  }

  private async commit(): Promise<void> {
    const buf = new Uint8Array(ALIENWARE_REPORT_BYTES);
    buf[0] = 0x05;
    buf[1] = 0x01;
    buf[9] = 0x10;
    buf[10] = 0x0a;
    buf[11] = 0x01;
    buf[12] = 0x02;
    buf[13] = 0x01;
    await this.t().sendOutputReport(0, buf);
  }

  private async initialize(): Promise<void> {
    const buf = new Uint8Array(ALIENWARE_REPORT_BYTES);
    buf[0] = 0x0e;
    buf[1] = 0x01;
    buf[2] = 0x00;
    buf[3] = 0x01;
    buf[4] = 0xad;
    buf[5] = 0x80;
    buf[6] = 0x10;
    buf[7] = 0xa5;
    buf[9] = 0x0a;
    buf[17] = 0x01;
    await this.t().sendOutputReport(0, buf);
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
      value: 'Off, Static, Pulse, Breathing, Spectrum, Rainbow Wave',
    });
    c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SRC,
      value: 'Per-Key RGB & Pattern Studio (4 keys/packet)',
    });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.group.identity,
      profileId: `alienware-${this.model.productId.toString(16)}`,
      model: `Alienware ${this.model.model}`,
      firmware: { version: null, source: 'USB HID descriptor', confidence: Evidence.INFERRED },
      transport: 'usb',
      protocol: { id: this.protocolId, name: 'Alienware AW410K / AW510K RGB' },
      fields: [],
    };
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: ALIENWARE_EFFECTS.map((e) => ({
        id: e.id,
        name: e.name,
        controls: {
          color: e.color,
          colorful: !e.color && e.id !== 0,
          brightness: e.id !== 0,
          speed: e.speed,
          direction: e.id === 0x05 ? ['left', 'right'] : [],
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
    await this.featurePrelude(0x05, 0x01, 0x51, 0x00);
    const scale = clamp(cfg.brightness, 0, 5) / 5;
    const buf = new Uint8Array(ALIENWARE_REPORT_BYTES);
    buf[0] = 0x05;
    buf[1] = 0x01;
    buf[2] = cfg.effect & 0xff;
    buf[3] = Math.round(clamp(cfg.color.r, 0, 255) * scale);
    buf[4] = Math.round(clamp(cfg.color.g, 0, 255) * scale);
    buf[5] = Math.round(clamp(cfg.color.b, 0, 255) * scale);
    buf[9] = clamp(cfg.speed, 1, 5);
    buf[10] = 0x0a;
    buf[12] = 0x01;
    buf[13] = cfg.colorful ? 0x02 : 0x01;
    buf[14] = cfg.direction === 'left' ? 0x02 : 0x01;
    await this.t().sendOutputReport(0, buf);
    await this.commit();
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
    const entries = Object.entries(map).map(([k, rgb]) => ({ idx: Number(k) & 0xff, rgb }));
    await this.initialize();
    await this.featurePrelude(0x05, 0x01, 0x51, 0x00);
    await this.commit();
    await this.featurePrelude(0x0e, entries.length & 0xff, 0x00, 0x01);

    let frameIdx = 0;
    for (let i = 0; i < entries.length; i += 4) {
      const buf = new Uint8Array(ALIENWARE_REPORT_BYTES);
      buf[0] = 0x0e;
      buf[1] = 0x01;
      buf[2] = 0x00;
      buf[3] = ++frameIdx & 0xff;
      for (let slot = 0; slot < 4; slot++) {
        const e = entries[i + slot];
        if (!e) continue;
        const base = 4 + slot * 15; // 15-byte key block at 0x04 / 0x13 / 0x22 / 0x31 (without report ID byte)
        buf[base] = e.idx;
        buf[base + 1] = 0x81;
        buf[base + 3] = 0xa5;
        buf[base + 5] = 0x0a;
        buf[base + 6] = clamp(e.rgb.r, 0, 255);
        buf[base + 7] = clamp(e.rgb.g, 0, 255);
        buf[base + 8] = clamp(e.rgb.b, 0, 255);
        buf[base + 13] = 0x01;
      }
      await this.t().sendOutputReport(0, buf);
    }
  }
}
