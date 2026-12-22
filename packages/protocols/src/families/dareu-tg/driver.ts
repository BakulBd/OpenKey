import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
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
  RgbConfig,
  SettingsSchema,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  DAREU_TG_PROTOCOL_ID,
  DEFAULT_TG_EFFECT_IDS,
  POLLING_RATE_TABLES,
  SLEEP_OPTIONS,
  SPEED_MAX,
  SPEED_MIN,
  TG_EFFECT_TABLE,
  pctToWireBrightness,
  wireBrightnessToPct,
} from './constants.js';
import type { DareuTgModel } from './models.js';
import { DareuTgSession } from './session.js';
import type { DareuTgSessionOptions } from './session.js';

export interface DareuTgDriverOptions extends DareuTgSessionOptions {
  open: (iface: HidInterfaceInfo) => Promise<HidTransport>;
}

/**
 * Driver for Dareu TG / HS keyboards (`VID 0x260D`: COOL 60/EK60 HE, COOL 98, EK75/EK75 RT,
 * A98 RT, EK815 MAX, CK75/CK87/CK98/CK100, A68, EK87RT, EK108 RT, FLEX 75/87/98 …).
 *
 * Lighting, polling rate, sleep timer and battery are read directly from the keyboard and verified
 * by read-back after every write.
 */
export class DareuTgDriver extends BaseKeyboardDriver {
  readonly protocolId = DAREU_TG_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: DareuTgSession | null = null;
  firmwareVersion = 0;
  profileId = 1;
  mainRegionId = 0;
  private effectIds: number[] = [...DEFAULT_TG_EFFECT_IDS];
  private hasLighting = false;
  private hasPolling = false;
  private hasSleep = false;
  private usbType = 0;
  private cachedPollingHz = 1000;
  private cachedLayout: KeyboardLayout | null = null;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly reportId: number,
    readonly model: DareuTgModel | null,
    private readonly opts: DareuTgDriverOptions,
  ) {
    super();
    this.transport = group.transportHint;
  }

  async connect(): Promise<void> {
    const t = await this.opts.open(this.iface);
    this.session = new DareuTgSession(t, { ...this.opts, reportId: this.reportId });
    this.firmwareVersion = await this.session.getFirmwareVersion().catch(() => 0);
    this.profileId = await this.session.getActiveProfileId().catch(() => 1);

    const regions = await this.session.getLedRegionIds().catch(() => []);
    if (regions.length > 0) {
      this.mainRegionId = regions[0]!;
      this.hasLighting = true;
      const attr = await this.session.getLedRegionAttribute(this.mainRegionId).catch(() => null);
      if (attr && attr.effectIds.length > 0) this.effectIds = attr.effectIds;
    }

    const poll = await this.session.getPollingRate(this.profileId).catch(() => null);
    if (poll) {
      this.hasPolling = true;
      this.usbType = poll.usbType === 1 ? 1 : 0;
      const table = POLLING_RATE_TABLES[this.usbType]!;
      this.cachedPollingHz = table.find((p) => p.id === poll.rateId)?.hz ?? 1000;
    }

    const sleep = await this.session.getTimeToSleep(this.profileId).catch(() => null);
    if (sleep !== null) this.hasSleep = true;
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  private s(): DareuTgSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  get displayName(): string {
    return this.model
      ? `Dareu ${this.model.model}`
      : this.group.identity.productName || 'Dareu keyboard';
  }

  getLayout(): KeyboardLayout {
    if (!this.cachedLayout) {
      const k = this.model?.keys ?? 87;
      const size =
        k <= 61 ? '60' : k <= 68 ? '65' : k <= 90 ? 'tkl' : k <= 100 ? 'compact99' : 'full';
      this.cachedLayout = ansiLayout({
        id: `dareu-tg-${this.group.identity.productId.toString(16).padStart(4, '0')}`,
        name: this.displayName,
        size,
        rightMods: 'fn',
        light: () => null,
        source: 'Standard ANSI geometry for Dareu TG keyboard.',
      });
    }
    return this.cachedLayout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const { vendorId, productId } = this.group.identity;
    const fwStr = this.firmwareVersion
      ? `${(this.firmwareVersion >> 16) & 0xff}.${(this.firmwareVersion >> 8) & 0xff}.${this.firmwareVersion & 0xff}`
      : null;
    return {
      model: this.displayName,
      profileId: `dareu-tg-${productId.toString(16).padStart(4, '0')}`,
      identity: this.group.identity,
      firmware: {
        version: fwStr,
        source: 'CLASS_DEVICE / DEV_CMD_FW_VER (0x80)',
        confidence: fwStr ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name: 'Dareu TG / HS protocol',
      },
      fields: [
        {
          key: 'model',
          label: 'Model',
          value: this.displayName,
          confidence: this.model ? Evidence.INFERRED : Evidence.OBSERVED,
          source: 'Dareu All-in-One WEB driver (dr.dareu.com)',
        },
        {
          key: 'usb',
          label: 'USB ID',
          value: `${vendorId.toString(16).toUpperCase().padStart(4, '0')}:${productId.toString(16).toUpperCase().padStart(4, '0')}`,
          confidence: Evidence.OBSERVED,
          source: 'HID device descriptor',
        },
        {
          key: 'firmware',
          label: 'Firmware',
          value: fwStr ?? 'unknown',
          confidence: fwStr ? Evidence.OBSERVED : Evidence.UNKNOWN,
          source: 'DEV_CMD_FW_VER (0x80)',
        },
        {
          key: 'profile',
          label: 'Active profile',
          value: this.profileId,
          confidence: Evidence.OBSERVED,
          source: 'PFL_CMD_ACTIVE (0x83)',
        },
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const S = Evidence.INFERRED;
    const src = 'Dareu All-in-One WEB driver (dr.dareu.com, TgHidDevice)';

    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'DEV_CMD_FW_VER (0x80)',
    });
    if (this.hasLighting) {
      c.rgb = configurable('device', true, S, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: src,
        note: 'Effects reported by the keyboard itself; colour, rainbow mode, brightness 0–100%, speed 1–3 and wave direction. Read back after every write.',
      });
    }
    if (this.hasPolling) {
      c.pollingRate = configurable('device', true, S, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: src,
        value: `${this.cachedPollingHz} Hz`,
      });
    }
    if (this.hasSleep) {
      c.sleep = configurable('device', true, S, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: src,
      });
    }
    return c;
  }

  override getRgbEffects(): EffectCatalog {
    const effects: EffectDescriptor[] = this.effectIds.map(
      (id) =>
        TG_EFFECT_TABLE.get(id) ?? {
          id,
          name: `Effect ${id}`,
          controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
        },
    );
    return {
      effects,
      brightness: { min: BRIGHTNESS_MIN, max: BRIGHTNESS_MAX },
      speed: { min: SPEED_MIN, max: SPEED_MAX },
      offEffect: 0,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    if (!this.hasLighting) return super.getRgbConfig();
    const [eff, brightRaw] = await Promise.all([
      this.s().getLightingEffect(this.profileId, this.mainRegionId),
      this.s().getLightingBrightness(this.profileId, this.mainRegionId),
    ]);
    return {
      effect: eff.effect,
      color: eff.colors[0] ?? { r: 255, g: 0, b: 0 },
      colorful: eff.colors.length === 0,
      brightness: wireBrightnessToPct(brightRaw),
      speed: clamp(eff.speed, SPEED_MIN, SPEED_MAX),
      direction: eff.flag !== 0 ? 'left' : 'right',
    };
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    if (!this.hasLighting) return super.setRgbConfig(config);
    const flag = config.direction === 'left' ? 1 : 0;
    const speed = clamp(config.speed, SPEED_MIN, SPEED_MAX);
    const colors = config.colorful
      ? []
      : [
          {
            r: clamp(config.color.r, 0, 255),
            g: clamp(config.color.g, 0, 255),
            b: clamp(config.color.b, 0, 255),
          },
        ];
    const brightWire = pctToWireBrightness(config.brightness);

    await this.s().setLightingEffect(this.profileId, this.mainRegionId, {
      effect: config.effect,
      flag,
      speed,
      colors,
    });
    await this.s().setLightingBrightness(this.profileId, this.mainRegionId, brightWire);

    const [backEff, backBright] = await Promise.all([
      this.s().getLightingEffect(this.profileId, this.mainRegionId),
      this.s().getLightingBrightness(this.profileId, this.mainRegionId),
    ]);
    if (
      backEff.effect !== config.effect ||
      backEff.speed !== speed ||
      wireBrightnessToPct(backBright) !== clamp(config.brightness, BRIGHTNESS_MIN, BRIGHTNESS_MAX)
    ) {
      throw new ReadbackMismatchError('The keyboard did not keep the new lighting settings.');
    }
  }

  override async getPollingRate(): Promise<number> {
    if (!this.hasPolling) return super.getPollingRate();
    const p = await this.s().getPollingRate(this.profileId);
    this.usbType = p.usbType === 1 ? 1 : 0;
    const table = POLLING_RATE_TABLES[this.usbType]!;
    this.cachedPollingHz = table.find((x) => x.id === p.rateId)?.hz ?? 1000;
    return this.cachedPollingHz;
  }

  override async setPollingRate(hz: number): Promise<void> {
    if (!this.hasPolling) return super.setPollingRate(hz);
    const table = POLLING_RATE_TABLES[this.usbType]!;
    const entry = table.find((x) => x.hz === hz);
    if (!entry)
      throw new ProtocolError(
        `Unsupported polling rate ${hz} Hz for this keyboard (${table.map((x) => x.hz).join(', ')} Hz).`,
      );
    await this.s().setPollingRate(this.profileId, this.usbType, entry.id);
    const back = await this.s().getPollingRate(this.profileId);
    if (back.rateId !== entry.id)
      throw new ReadbackMismatchError('The keyboard did not keep the new polling rate.');
    this.cachedPollingHz = hz;
  }

  override getSettingsSchema(): SettingsSchema {
    const table = POLLING_RATE_TABLES[this.usbType]!;
    return {
      ...(this.hasPolling
        ? { pollingRateHz: table.map((p) => ({ value: p.hz, label: `${p.hz} Hz` })) }
        : {}),
      ...(this.hasSleep ? { sleepTime: SLEEP_OPTIONS } : {}),
    };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const out: SystemSettings = {};
    if (this.hasPolling) out.pollingRateHz = await this.getPollingRate();
    if (this.hasSleep) out.sleepTime = await this.s().getTimeToSleep(this.profileId);
    return out;
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    if (settings.pollingRateHz !== undefined && this.hasPolling) {
      await this.setPollingRate(settings.pollingRateHz);
    }
    if (settings.sleepTime !== undefined && this.hasSleep) {
      await this.s().setTimeToSleep(this.profileId, settings.sleepTime);
      const back = await this.s().getTimeToSleep(this.profileId);
      if (back !== settings.sleepTime)
        throw new ReadbackMismatchError('The keyboard did not keep the sleep timer.');
    }
  }

  override async getBattery(): Promise<{ level: number; charging: boolean } | null> {
    const b = await this.s()
      .getBatteryStatus()
      .catch(() => null);
    if (!b || b.maxLevel === 0) return null;
    return {
      level: clamp(Math.round((b.level / b.maxLevel) * 100), 0, 100),
      charging: b.status === 1,
    };
  }
}
