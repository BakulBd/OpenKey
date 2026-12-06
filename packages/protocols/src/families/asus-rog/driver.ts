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
  EffectDescriptor,
  KeyboardLayout,
  PerKeyRgb,
  Rgb,
  RgbConfig,
  StateStore,
  TransportMode,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { ASUS_ANSI_LED_MAP, ASUS_REPORT_BYTES } from './models.js';
import type { AsusRogModel } from './models.js';

export const ASUS_ROG_PROTOCOL_ID = 'asus-rog';

export const AuraMode = {
  STATIC: 0,
  BREATHING: 1,
  COLOR_CYCLE: 2,
  REACTIVE: 3,
  WAVE: 4,
  RIPPLE: 5,
  STARRY_NIGHT: 6,
  QUICKSAND: 7,
  CURRENT: 8,
  RAIN_DROP: 9,
  DIRECT: 15,
} as const;

const RAINBOW_STOPS: readonly Rgb[] = [
  { r: 255, g: 0, b: 0 },
  { r: 255, g: 165, b: 0 },
  { r: 255, g: 255, b: 0 },
  { r: 0, g: 255, b: 0 },
  { r: 0, g: 127, b: 255 },
  { r: 139, g: 0, b: 255 },
  { r: 255, g: 0, b: 128 },
];

const SOURCE = 'OpenRGB AsusAuraKeyboardController (GPL-2.0, facts only)';

interface Mirror {
  rgb: RgbConfig;
  perKey: PerKeyRgb;
}

export function auraPacket(bytes: readonly number[]): Uint8Array {
  const out = new Uint8Array(ASUS_REPORT_BYTES);
  out.set(bytes.slice(0, ASUS_REPORT_BYTES));
  return out;
}

function directionCode(d: RgbConfig['direction']): number {
  if (d === 'right') return 1;
  if (d === 'up') return 2;
  if (d === 'down') return 3;
  return 0; // left
}

function uiSpeedToWire(speedUi: number, max: 2 | 15 | 255): number {
  const s = clamp(speedUi, 0, 4);
  if (max === 2) return clamp(Math.round((s / 4) * 2), 0, 2);
  // Aura firmware uses lower values for faster animation (max = slowest, 0 = fastest)
  return Math.round(((4 - s) / 4) * max);
}

/**
 * ASUS ROG & TUF Aura USB driver (ROG Azoth, Falchion, Scope / Scope II / 96, Flare / II,
 * Claymore, TUF K1/K3/K5/K7). Supports all 10 hardware lighting effects saved to onboard memory
 * (`0x51 0x2C` + `0x50 0x55`) plus Direct per-key RGB (`0xC0 0x81`, 15 LEDs per packet).
 */
export class AsusRogDriver extends BaseKeyboardDriver {
  readonly protocolId = ASUS_ROG_PROTOCOL_ID;
  readonly transport: TransportMode;
  private t: HidTransport | null = null;
  private firmware: string | null = null;
  private readonly layout: KeyboardLayout;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly model: AsusRogModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = ansiLayout({
      id: `asus-rog-${model.productId.toString(16)}`,
      name: `ASUS ${model.model}`,
      size: model.size,
      rightMods: 'fn',
      light: (n) => (model.perLed ? (ASUS_ANSI_LED_MAP[n] ?? null) : null),
      source: SOURCE,
    });
  }

  private get storeKey(): string {
    return `${ASUS_ROG_PROTOCOL_ID}/${this.model.productId.toString(16)}`;
  }

  private tr(): HidTransport {
    if (!this.t) throw new ProtocolError('Not connected');
    return this.t;
  }

  private async sendAndAck(bytes: readonly number[]): Promise<Uint8Array | null> {
    const t = this.tr();
    t.drainInput();
    await t.sendOutputReport(0, auraPacket(bytes));
    return await t.readInputReport(80);
  }

  async connect(): Promise<void> {
    this.t = await this.opts.open(this.iface);
    const reply = await this.sendAndAck([0x12, 0x00]);
    if (reply && reply.length >= 8 && reply[0] === 0x12) {
      const hex2 = (b: number) => b.toString(16).toUpperCase().padStart(2, '0');
      this.firmware = this.model.fwReversed
        ? `${hex2(reply[5]!)}.${hex2(reply[4]!)}.${hex2(reply[3]!)}`
        : `${hex2(reply[4]!)}.${hex2(reply[5]!)}.${hex2(reply[6]!)}`;
    }
  }

  async disconnect(): Promise<void> {
    const t = this.t;
    this.t = null;
    await t?.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const S = Evidence.INFERRED;
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'ASUS Aura GET_FW (0x12 0x00)',
    });
    c.rgb = configurable('mirror', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      note: 'Hardware Aura effects saved to onboard memory (0x51 0x2C + 0x50 0x55). The keyboard cannot report its current mode, so OpenKey mirrors what it last wrote.',
    });
    if (this.model.perLed) {
      c.perKeyRgb = configurable('mirror', true, S, {
        safety: SafetyLevel.SAFE_VOLATILE,
        source: SOURCE,
        value: `${this.layout.keys.filter((k) => k.light !== null).length} keys`,
        note: 'Direct per-key RGB (0xC0 0x81, 15 LEDs/packet). Volatile until another hardware effect is chosen.',
      });
    }
    for (const f of ['keymap', 'macros'] as const) {
      c[f] = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.UNKNOWN,
        note: 'Only the Aura lighting protocol of this keyboard is public.',
      });
    }
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: `ASUS ${this.model.model}`,
      profileId: `asus-rog-${this.model.productId.toString(16)}`,
      identity: this.group.identity,
      firmware: {
        version: this.firmware,
        source: 'ASUS Aura GET_FW (0x12 0x00)',
        confidence: this.firmware ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'ASUS ROG / TUF Aura USB' },
      battery: null,
      fields: [],
    };
  }

  override getRgbEffects(): EffectCatalog {
    const dirs: RgbConfig['direction'][] = ['left', 'right', 'up', 'down'];
    const base: EffectDescriptor[] = [
      {
        id: AuraMode.STATIC,
        name: 'Static',
        controls: { color: true, colorful: false, brightness: true, speed: false, direction: [] },
      },
      {
        id: AuraMode.BREATHING,
        name: 'Breathing',
        controls: {
          color: true,
          colorful: this.model.perLed,
          brightness: true,
          speed: true,
          direction: [],
        },
      },
      {
        id: AuraMode.COLOR_CYCLE,
        name: 'Spectrum Cycle',
        controls: { color: false, colorful: false, brightness: true, speed: true, direction: [] },
      },
      {
        id: AuraMode.WAVE,
        name: 'Rainbow Wave',
        controls: {
          color: true,
          colorful: true,
          brightness: true,
          speed: true,
          direction: this.model.perLed ? dirs : ['left', 'right'],
        },
      },
    ];
    if (this.model.perLed) {
      base.push(
        {
          id: AuraMode.REACTIVE,
          name: 'Reactive',
          controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
        },
        {
          id: AuraMode.RIPPLE,
          name: 'Ripple',
          controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
        },
        {
          id: AuraMode.STARRY_NIGHT,
          name: 'Starry Night',
          controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
        },
        {
          id: AuraMode.QUICKSAND,
          name: 'Quicksand',
          controls: {
            color: true,
            colorful: true,
            brightness: true,
            speed: true,
            direction: ['up', 'down'],
          },
        },
        {
          id: AuraMode.CURRENT,
          name: 'Current',
          controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
        },
        {
          id: AuraMode.RAIN_DROP,
          name: 'Rain Drop',
          controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
        },
        {
          id: AuraMode.DIRECT,
          name: 'Per-key (Direct)',
          controls: {
            color: false,
            colorful: false,
            brightness: false,
            speed: false,
            direction: [],
          },
        },
      );
    }
    return {
      effects: base,
      brightness: { min: 0, max: 4 },
      speed: { min: 0, max: 4 },
      ...(this.model.perLed ? { customEffect: AuraMode.DIRECT } : {}),
    };
  }

  private async mirror(): Promise<Mirror> {
    return (
      (await this.opts.store.get<Mirror>(this.storeKey)) ?? {
        rgb: {
          effect: AuraMode.WAVE,
          color: { r: 255, g: 0, b: 64 },
          colorful: true,
          brightness: 4,
          speed: 2,
          direction: 'left',
        },
        perKey: {},
      }
    );
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (await this.mirror()).rgb;
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const m = await this.mirror();
    if (config.effect === AuraMode.DIRECT && this.model.perLed) {
      await this.writePerKeyFrame(m.perKey);
      await this.opts.store.set(this.storeKey, { ...m, rgb: config });
      return;
    }

    const mode = clamp(config.effect, 0, 9);
    const bright = clamp(config.brightness, 0, 4);
    const speed = uiSpeedToWire(config.speed, this.model.speedMax);
    const colorMode = config.colorful ? 1 : 0;
    const dir = directionCode(config.direction);

    if (this.model.scope2Split && (mode === AuraMode.WAVE || mode === AuraMode.RIPPLE)) {
      const stops = config.colorful ? RAINBOW_STOPS : [config.color];
      const p1 = new Uint8Array(ASUS_REPORT_BYTES);
      p1.set([0x51, 0x2c, mode, 0x02, speed, bright, colorMode, dir, 0x02, stops.length]);
      for (let i = 0; i < Math.min(2, stops.length); i++) {
        p1[10 + i * 4] = Math.round((100 / stops.length) * (i + 1));
        p1[11 + i * 4] = stops[i]!.r;
        p1[12 + i * 4] = stops[i]!.g;
        p1[13 + i * 4] = stops[i]!.b;
      }
      await this.sendAndAck(Array.from(p1));

      const p2 = new Uint8Array(ASUS_REPORT_BYTES);
      p2.set([0x51, 0x2c, mode, 0x01]);
      for (let i = 0; i < 4 && i + 2 < stops.length; i++) {
        p2[4 + i * 4] = Math.round((100 / stops.length) * (i + 3));
        p2[5 + i * 4] = stops[i + 2]!.r;
        p2[6 + i * 4] = stops[i + 2]!.g;
        p2[7 + i * 4] = stops[i + 2]!.b;
      }
      await this.sendAndAck(Array.from(p2));

      const p3 = new Uint8Array(ASUS_REPORT_BYTES);
      p3.set([0x51, 0x2c, mode, 0x00]);
      if (stops.length > 6) {
        p3[4] = 100;
        p3[5] = stops[6]!.r;
        p3[6] = stops[6]!.g;
        p3[7] = stops[6]!.b;
      }
      await this.sendAndAck(Array.from(p3));
    } else {
      const p = new Uint8Array(ASUS_REPORT_BYTES);
      p.set([0x51, 0x2c, mode, 0x00, speed, bright, colorMode, dir]);
      if (this.model.perLed) {
        p[8] = 0x02;
        if (mode === AuraMode.WAVE || mode === AuraMode.RIPPLE) {
          const stops = config.colorful ? RAINBOW_STOPS : [config.color];
          p[9] = stops.length;
          for (let i = 0; i < stops.length; i++) {
            p[10 + i * 4] = Math.round((100 / stops.length) * (i + 1));
            p[11 + i * 4] = stops[i]!.r;
            p[12 + i * 4] = stops[i]!.g;
            p[13 + i * 4] = stops[i]!.b;
          }
        } else {
          p[9] = config.color.r;
          p[10] = config.color.g;
          p[11] = config.color.b;
        }
      } else {
        p[8] = config.color.r;
        p[9] = config.color.g;
        p[10] = config.color.b;
      }
      await this.sendAndAck(Array.from(p));
    }

    // Save mode to onboard flash (0x50 0x55)
    await this.sendAndAck([0x50, 0x55]);
    await this.opts.store.set(this.storeKey, { ...m, rgb: config });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.model.perLed) return super.getPerKeyRgb();
    return (await this.mirror()).perKey;
  }

  private async writePerKeyFrame(colors: PerKeyRgb): Promise<void> {
    const leds = this.layout.keys.map((k) => k.light).filter((l): l is number => l !== null);
    for (let i = 0; i < leds.length; i += 15) {
      const slice = leds.slice(i, i + 15);
      const p = new Uint8Array(ASUS_REPORT_BYTES);
      p[0] = 0xc0;
      p[1] = 0x81;
      p[2] = slice.length;
      p[3] = 0x00;
      for (let j = 0; j < slice.length; j++) {
        const id = slice[j]!;
        const c = colors[id] ?? { r: 0, g: 0, b: 0 };
        p[4 + j * 4] = id;
        p[5 + j * 4] = clamp(c.r, 0, 255);
        p[6 + j * 4] = clamp(c.g, 0, 255);
        p[7 + j * 4] = clamp(c.b, 0, 255);
      }
      await this.sendAndAck(Array.from(p));
    }
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.model.perLed) return super.setPerKeyRgb(colors);
    await this.writePerKeyFrame(colors);
    const m = await this.mirror();
    await this.opts.store.set(this.storeKey, {
      perKey: colors,
      rgb: { ...m.rgb, effect: AuraMode.DIRECT },
    });
  }
}
