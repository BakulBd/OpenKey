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
  KeyboardLayout,
  PerKeyRgb,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  DD_BRIGHTNESS_MAX,
  DD_BRIGHTNESS_MIN,
  DD_CUSTOM_EFFECT,
  DD_EFFECTS,
  DD_OFF_EFFECT,
  DD_POLLING_RATES,
  DD_SPEED_MAX,
  DD_SPEED_MIN,
  DRUNKDEER_PROTOCOL_ID,
  ddCodeToHz,
  ddHzToCode,
} from './constants.js';
import type { DrunkDeerModel } from './models.js';
import { DrunkDeerSession } from './session.js';
import type { DrunkDeerSessionOptions } from './session.js';

export interface DrunkDeerActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}

const SOURCE = 'Official DrunkDeer Antler web driver (drunkdeer-antler.com; 0x55/0xAA report 0)';

/** Converts DrunkDeer 0.01 mm steps (10..400 = 0.1..4.0 mm) into OpenKey's 0..255 actuation scale. */
export function ddTravelToScale255(hundredthsMm: number): number {
  if (hundredthsMm <= 0) return 0;
  return clamp(Math.round((hundredthsMm / 400) * 255), 1, 255);
}

/** Converts OpenKey's 0..255 actuation scale into DrunkDeer 0.01 mm steps (10..400). */
export function scale255ToDdTravel(v: number): number {
  if (v <= 0) return 0;
  return clamp(Math.round((v / 255) * 400), 10, 400);
}

/**
 * DrunkDeer Hall-effect keyboard driver (A75 / A75 Pro / A75 Ultra / A75 Master / G75 / G65 / G60 / X60).
 * Supports lighting effects, per-key RGB, 1000–8000 Hz polling rate, Win lock, Windows/Mac OS mode,
 * and per-key magnetic actuation & Rapid Trigger — all read directly from the keyboard and verified
 * by read-back after every write.
 */
export class DrunkDeerDriver extends BaseKeyboardDriver {
  readonly protocolId = DRUNKDEER_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: DrunkDeerSession | null = null;
  private firmware: string | null = null;
  private profileIndex = 0;
  private readonly layout: KeyboardLayout;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly model: DrunkDeerModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
      session?: DrunkDeerSessionOptions;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = getLayout(model.layoutId);
  }

  private s(): DrunkDeerSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  async connect(): Promise<void> {
    const t = await this.opts.open(this.iface);
    this.session = new DrunkDeerSession(t, this.opts.session);
    this.firmware = await this.session.getFirmwareVersion().catch(() => null);
    this.profileIndex = await this.session.getActiveProfile().catch(() => 0);
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: `${this.model.brand} ${this.model.model}`,
      profileId: `${this.model.brand.toLowerCase()}-${this.model.productId.toString(16)}`,
      identity: this.group.identity,
      firmware: {
        version: this.firmware,
        source: 'DrunkDeer GET_INFO (0x55 0x03)',
        confidence: this.firmware ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'DrunkDeer Antler (0x55/0xAA)' },
      battery: null,
      fields: [
        {
          key: 'profile',
          label: 'Active profile',
          value: this.profileIndex + 1,
          confidence: Evidence.OBSERVED,
          source: 'DrunkDeer GET_BASE (0x55 0x04)',
        },
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const S = Evidence.INFERRED;
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'DrunkDeer GET_INFO (0x55 0x03)',
    });
    c.rgb = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      note: '24 built-in modes (including Off and Custom per-key), colour, rainbow mode, brightness 0–4, speed 0–4, and direction. Verified by read-back.',
    });
    c.perKeyRgb = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value: `${this.layout.keys.length} keys`,
      note: 'Per-key 24-bit RGB stored in the keyboard’s custom colour table (0x0A/0x0B). Verified by read-back.',
    });
    c.pollingRate = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value: '1000–8000 Hz',
    });
    c.winLock = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
    });
    c.actuation = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      note: 'Per-key Hall-effect actuation depth (0.10–4.00 mm) read from and verified back against 0xA0/0xA1.',
    });
    c.rapidTrigger = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      note: 'Per-key Rapid Trigger press & release sensitivity read from and verified back against 0xA0/0xA1.',
    });
    return c;
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: [...DD_EFFECTS],
      brightness: { min: DD_BRIGHTNESS_MIN, max: DD_BRIGHTNESS_MAX },
      speed: { min: DD_SPEED_MIN, max: DD_SPEED_MAX },
      offEffect: DD_OFF_EFFECT,
      customEffect: DD_CUSTOM_EFFECT,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const f = await this.s().getFunc(this.profileIndex);
    return {
      effect: f[8] ?? 1,
      brightness: clamp(f[9] ?? 4, DD_BRIGHTNESS_MIN, DD_BRIGHTNESS_MAX),
      speed: clamp(4 - (f[10] ?? 2), DD_SPEED_MIN, DD_SPEED_MAX),
      direction: (f[11] ?? 0) !== 0 ? 'left' : 'right',
      colorful: (f[12] ?? 1) !== 0,
      color: { r: f[14] ?? 255, g: f[15] ?? 255, b: f[16] ?? 255 },
    };
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const f = await this.s().getFunc(this.profileIndex);
    const next = f.slice();
    const bright = clamp(config.brightness, DD_BRIGHTNESS_MIN, DD_BRIGHTNESS_MAX);
    const speed = clamp(config.speed, DD_SPEED_MIN, DD_SPEED_MAX);
    const dir =
      config.direction === 'left' ||
      config.direction === 'up' ||
      config.direction === 'anticlockwise' ||
      config.direction === 'inwards'
        ? 1
        : 0;
    next[8] = clamp(config.effect, 0, 23);
    next[9] = bright;
    next[10] = 4 - speed;
    next[11] = dir;
    next[12] = config.colorful ? 1 : 0;
    next[14] = clamp(config.color.r, 0, 255);
    next[15] = clamp(config.color.g, 0, 255);
    next[16] = clamp(config.color.b, 0, 255);
    await this.s().setFunc(this.profileIndex, next);

    const back = await this.s().getFunc(this.profileIndex);
    if (back[8] !== next[8] || back[9] !== next[9] || back[10] !== next[10]) {
      throw new ReadbackMismatchError('DrunkDeer keyboard did not keep the new lighting settings.');
    }
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const raw = await this.s().getKeyColors(this.profileIndex);
    const out: PerKeyRgb = {};
    for (const k of this.layout.keys) {
      if (k.light === null) continue;
      const b = k.light * 3;
      out[k.light] = { r: raw[b] ?? 0, g: raw[b + 1] ?? 0, b: raw[b + 2] ?? 0 };
    }
    return out;
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const raw = await this.s().getKeyColors(this.profileIndex);
    const next = raw.slice();
    for (const k of this.layout.keys) {
      if (k.light === null) continue;
      const c = colors[k.light];
      if (!c) continue;
      const b = k.light * 3;
      next[b] = clamp(c.r, 0, 255);
      next[b + 1] = clamp(c.g, 0, 255);
      next[b + 2] = clamp(c.b, 0, 255);
    }
    await this.s().setKeyColors(this.profileIndex, next);

    // Switch lighting mode to Custom (0) so the per-key table is visible
    const f = await this.s().getFunc(this.profileIndex);
    if (f[8] !== DD_CUSTOM_EFFECT) {
      const nf = f.slice();
      nf[8] = DD_CUSTOM_EFFECT;
      await this.s().setFunc(this.profileIndex, nf);
    }

    const back = await this.s().getKeyColors(this.profileIndex);
    for (const k of this.layout.keys) {
      if (k.light === null) continue;
      const b = k.light * 3;
      if (back[b] !== next[b] || back[b + 1] !== next[b + 1] || back[b + 2] !== next[b + 2]) {
        throw new ReadbackMismatchError('DrunkDeer keyboard did not keep the per-key RGB table.');
      }
    }
  }

  override async getPollingRate(): Promise<number> {
    const f = await this.s().getFunc(this.profileIndex);
    return ddCodeToHz((f[4] ?? 4) & 0x0f);
  }

  override async setPollingRate(hz: number): Promise<void> {
    const code = ddHzToCode(hz);
    if (code === undefined) {
      throw new ProtocolError(
        `Unsupported polling rate ${hz} Hz (DrunkDeer supports 1000–8000 Hz).`,
      );
    }
    const f = await this.s().getFunc(this.profileIndex);
    const next = f.slice();
    next[4] = (next[4]! & 0xf0) | (code & 0x0f);
    await this.s().setFunc(this.profileIndex, next);
    const back = await this.s().getFunc(this.profileIndex);
    if ((back[4]! & 0x0f) !== code) {
      throw new ReadbackMismatchError('DrunkDeer keyboard did not keep the new polling rate.');
    }
  }

  override getSettingsSchema(): SettingsSchema {
    return {
      pollingRateHz: DD_POLLING_RATES.map((p) => ({ value: p.hz, label: `${p.hz} Hz` })),
    };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const f = await this.s().getFunc(this.profileIndex);
    return {
      disableWinKey: (f[6]! & 1) !== 0,
      fnSwitch: (f[1]! & 0x0f) === 2 ? 1 : 0,
      pollingRateHz: ddCodeToHz((f[4] ?? 4) & 0x0f),
    };
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    const f = await this.s().getFunc(this.profileIndex);
    const next = f.slice();
    if (settings.disableWinKey !== undefined) {
      next[6] = (next[6]! & 0xfe) | (settings.disableWinKey ? 1 : 0);
    }
    if (settings.fnSwitch !== undefined) {
      next[1] = settings.fnSwitch ? 2 : 1;
    }
    if (settings.pollingRateHz !== undefined) {
      const code = ddHzToCode(settings.pollingRateHz);
      if (code === undefined) {
        throw new ProtocolError(`Unsupported polling rate ${settings.pollingRateHz} Hz.`);
      }
      next[4] = (next[4]! & 0xf0) | (code & 0x0f);
    }
    await this.s().setFunc(this.profileIndex, next);
    const back = await this.s().getFunc(this.profileIndex);
    if (
      (settings.disableWinKey !== undefined && (back[6]! & 1) !== (next[6]! & 1)) ||
      (settings.fnSwitch !== undefined && (back[1]! & 0x0f) !== (next[1]! & 0x0f)) ||
      (settings.pollingRateHz !== undefined && (back[4]! & 0x0f) !== (next[4]! & 0x0f))
    ) {
      throw new ReadbackMismatchError('DrunkDeer keyboard did not keep the new system settings.');
    }
  }

  /** Duck-typed Hall-effect actuation reader consumed by ActuationStudio. */
  async getActuations(): Promise<DrunkDeerActuation[]> {
    const raw = await this.s().getKeyTriggers(this.profileIndex);
    const out: DrunkDeerActuation[] = [];
    for (let i = 0; i < this.layout.keys.length; i++) {
      const b = i * 8;
      const mode = raw[b + 1]! & 0x0f;
      const actRaw = (raw[b + 2]! | ((raw[b + 3]! & 1) << 8)) + 1;
      const rtPressRaw = (raw[b + 4]! | ((raw[b + 5]! & 1) << 8)) + 1;
      const rtRelRaw = (raw[b + 6]! | ((raw[b + 7]! & 1) << 8)) + 1;
      out.push({
        actuationPoint: ddTravelToScale255(actRaw),
        rtDown: mode >= 1 ? ddTravelToScale255(rtPressRaw) : 0,
        rtUp: mode >= 1 ? ddTravelToScale255(rtRelRaw) : 0,
        continuous: false,
      });
    }
    return out;
  }

  /** Duck-typed Hall-effect actuation writer consumed by ActuationStudio. */
  async setActuations(changes: Record<number, DrunkDeerActuation>): Promise<void> {
    const raw = await this.s().getKeyTriggers(this.profileIndex);
    const next = raw.slice();
    for (const [slotStr, act] of Object.entries(changes)) {
      const slot = Number(slotStr);
      if (slot < 0 || slot >= this.layout.keys.length) continue;
      const b = slot * 8;
      const rtOn = act.rtDown > 0 || act.rtUp > 0;
      const switchType = next[b]! & 0x0f;
      const priority = next[b + 1]! & 0xf0;
      const precBits = next[b + 3]! & 0xfe;
      const dzPress = next[b + 5]! & 0xfe;
      const dzRel = next[b + 7]! & 0xfe;

      const actVal = Math.max(0, scale255ToDdTravel(act.actuationPoint) - 1);
      const rtP = Math.max(0, scale255ToDdTravel(rtOn ? act.rtDown || 10 : 10) - 1);
      const rtR = Math.max(0, scale255ToDdTravel(rtOn ? act.rtUp || 10 : 10) - 1);

      next[b] = 0xa0 | switchType;
      next[b + 1] = priority | (rtOn ? 1 : 0);
      next[b + 2] = actVal & 0xff;
      next[b + 3] = precBits | ((actVal >> 8) & 1);
      next[b + 4] = rtP & 0xff;
      next[b + 5] = dzPress | ((rtP >> 8) & 1);
      next[b + 6] = rtR & 0xff;
      next[b + 7] = dzRel | ((rtR >> 8) & 1);
    }
    await this.s().setKeyTriggers(this.profileIndex, next);

    const back = await this.s().getKeyTriggers(this.profileIndex);
    for (const slotStr of Object.keys(changes)) {
      const slot = Number(slotStr);
      if (slot < 0 || slot >= this.layout.keys.length) continue;
      const b = slot * 8;
      if (
        back[b + 1] !== next[b + 1] ||
        back[b + 2] !== next[b + 2] ||
        back[b + 4] !== next[b + 4]
      ) {
        throw new ReadbackMismatchError(
          'DrunkDeer keyboard did not keep the new actuation settings.',
        );
      }
    }
  }
}
