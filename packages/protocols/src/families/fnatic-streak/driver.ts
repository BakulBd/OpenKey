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
import { KeepAlive } from '../common/keep-alive.js';
import { Mutex } from '../common/mutex.js';
import {
  FNATIC_DIR_CODES,
  FNATIC_EFFECTS,
  FNATIC_REPORT_BYTES,
  FNATIC_STREAK_PROTOCOL_ID,
  FnaticCmd,
  FnaticEffectId,
  fnaticFrames,
} from './constants.js';
import type { FnaticModel } from './constants.js';

const SOURCE = 'OpenRGB FnaticStreakController (based on leddy, facts only)';
/** Direct colours fall back to the profile effect without a keep-alive; OpenRGB sends it this often. */
const KEEP_ALIVE_MS = 500;
const DEFAULT_RGB: RgbConfig = {
  effect: FnaticEffectId.DIRECT,
  color: { r: 255, g: 90, b: 0 },
  color2: { r: 255, g: 200, b: 0 },
  colorful: false,
  brightness: 100,
  speed: 5,
  direction: 'right',
};

export class FnaticStreakDriver extends BaseKeyboardDriver {
  readonly protocolId = FNATIC_STREAK_PROTOCOL_ID;
  readonly transport: TransportMode;
  private t: HidTransport | null = null;
  /** Holds the direct colours; one per connection. */
  private alive: KeepAlive | null = null;
  /** Connecting, changes and keep-alives run one at a time, so none can reach another connection. */
  private readonly queue = new Mutex();
  private readonly layout: KeyboardLayout;
  private profile = 1;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly modelInfo: FnaticModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    let nextIdx = 0;
    this.layout = ansiLayout({
      id: `fnatic-${modelInfo.variant}`,
      name: `Fnatic ${modelInfo.model}`,
      size: modelInfo.size === 'full' ? 'full' : 'tkl',
      rightMods: 'fn',
      light: () => nextIdx++,
      slot: () => -1,
      source:
        'Fnatic Streak / miniSTREAK / Streak65 LED layout (OpenRGB FnaticStreakController, facts only).',
    });
  }

  private get key(): string {
    return `fnatic-streak/${this.modelInfo.productId.toString(16)}`;
  }

  private async sendRequest(prefix: number[], data: Uint8Array | number[] = []): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    for (const pkt of fnaticFrames(prefix, data)) {
      await this.t.sendOutputReport(0, pkt);
    }
    if (prefix[0] === FnaticCmd.SET_EFFECT) {
      for (const pkt of fnaticFrames([FnaticCmd.SAVE])) await this.t.sendOutputReport(0, pkt);
      for (const pkt of fnaticFrames([FnaticCmd.REFRESH_PROFILE], [this.profile])) {
        await this.t.sendOutputReport(0, pkt);
      }
    }
  }

  connect(): Promise<void> {
    return this.queue.run(async () => {
      await this.closeLink();
      const t = await this.opts.open(this.iface);
      const repeat = () => this.sendRequest([FnaticCmd.KEEPALIVE]);
      this.alive = new KeepAlive(t, repeat, KEEP_ALIVE_MS, this.queue);
      this.t = t;
    });
  }

  disconnect(): Promise<void> {
    return this.queue.run(() => this.closeLink());
  }

  /** Runs inside the queue: a change that waited behind it finds the connection stopped. */
  private async closeLink(): Promise<void> {
    const { t, alive } = this;
    if (!t || !alive) return;
    alive.stop();
    if (alive.holding)
      await this.sendRequest([FnaticCmd.REFRESH_PROFILE], [this.profile]).catch(() => undefined);
    this.t = null;
    this.alive = null;
    await t.close().catch(() => undefined);
  }

  /** Shows direct colours and keeps them until an effect is chosen or the keyboard disconnects. */
  private direct(send: () => Promise<void>): Promise<void> {
    const { alive } = this;
    if (!alive) return Promise.reject(new ProtocolError('Not connected'));
    return alive.run(async () => {
      await send();
      alive.holding = true;
    });
  }

  private saveEffect(data: number[]): Promise<void> {
    const { alive } = this;
    if (!alive) return Promise.reject(new ProtocolError('Not connected'));
    return alive.run(async () => {
      await this.sendRequest([FnaticCmd.SET_EFFECT, this.profile, 0x02], data);
      alive.holding = false;
    });
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: `Fnatic ${this.modelInfo.model}`,
      profileId: this.key.replace('/', '-'),
      identity: this.group.identity,
      firmware: { version: null, source: SOURCE, confidence: Evidence.UNKNOWN },
      transport: this.transport,
      protocol: { id: FNATIC_STREAK_PROTOCOL_ID, name: 'Fnatic Streak USB HID' },
      battery: null,
      fields: [],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'USB identity (2F0E)',
    });
    c.rgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value:
        '8 lighting effects (Direct/Static, Pulse, Wave, Reactive, Ripple, Rain, Gradient, Fade)',
      note: 'Hardware effects are saved to the active onboard profile (0x05 + 0x13 + 0x04).',
    });
    if (this.modelInfo.perKey) {
      c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_VOLATILE,
        source: SOURCE,
        value: `${this.modelInfo.ledCount} LEDs (direct streaming, profile restored on disconnect)`,
      });
    }
    return c;
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: [...FNATIC_EFFECTS],
      brightness: { min: 0, max: 100 },
      speed: { min: 1, max: 10 },
      customEffect: FnaticEffectId.DIRECT,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (await this.opts.store.get<RgbConfig>(this.key)) ?? DEFAULT_RGB;
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    const r = clamp(Math.round(config.color.r), 0, 255);
    const g = clamp(Math.round(config.color.g), 0, 255);
    const b = clamp(Math.round(config.color.b), 0, 255);
    const c2 = config.color2 ?? config.color;
    const speed = clamp(Math.round(config.speed), 1, 10);
    const brightness = clamp(Math.round(config.brightness), 0, 100);
    const colorMode = config.colorful ? 0x01 : 0x00;
    const dir = FNATIC_DIR_CODES[config.direction] ?? 0x01;

    if (config.effect === FnaticEffectId.DIRECT) {
      const sr = Math.round((r * brightness) / 100);
      const sg = Math.round((g * brightness) / 100);
      const sb = Math.round((b * brightness) / 100);
      if (this.modelInfo.variant === '65') {
        const p = new Uint8Array(FNATIC_REPORT_BYTES);
        p[0] = 0x0f;
        p[1] = 0x15;
        p[7] = 0x0f;
        p[8] = 0x03;
        p.fill(0xff, 9, 25);
        p[25] = sr;
        p[26] = sg;
        p[27] = sb;
        const { t } = this;
        await this.direct(() => t.sendOutputReport(0, p));
      } else {
        const solid: PerKeyRgb = {};
        for (let i = 0; i < this.modelInfo.ledCount; i++) solid[i] = { r: sr, g: sg, b: sb };
        await this.setPerKeyRgb(solid);
      }
      await this.opts.store.set(this.key, { ...config, brightness, speed });
      return;
    }

    switch (config.effect) {
      case FnaticEffectId.PULSE:
        await this.saveEffect([FnaticEffectId.PULSE, colorMode, r, g, b, speed]);
        break;
      case FnaticEffectId.WAVE:
        await this.saveEffect([FnaticEffectId.WAVE, colorMode, r, g, b, speed, dir]);
        break;
      case FnaticEffectId.REACTIVE:
        await this.saveEffect([FnaticEffectId.REACTIVE, colorMode, r, g, b, speed, 1]);
        break;
      case FnaticEffectId.REACTIVE_RIPPLE:
        await this.saveEffect([FnaticEffectId.REACTIVE_RIPPLE, colorMode, r, g, b, speed, 1]);
        break;
      case FnaticEffectId.RAIN:
        await this.saveEffect([FnaticEffectId.RAIN, colorMode, r, g, b, speed, dir]);
        break;
      case FnaticEffectId.GRADIENT:
        await this.saveEffect([
          FnaticEffectId.GRADIENT,
          2,
          r,
          g,
          b,
          0,
          clamp(Math.round(c2.r), 0, 255),
          clamp(Math.round(c2.g), 0, 255),
          clamp(Math.round(c2.b), 0, 255),
          100,
        ]);
        break;
      case FnaticEffectId.FADE:
        await this.saveEffect([
          FnaticEffectId.FADE,
          colorMode,
          speed,
          2,
          r,
          g,
          b,
          0,
          clamp(Math.round(c2.r), 0, 255),
          clamp(Math.round(c2.g), 0, 255),
          clamp(Math.round(c2.b), 0, 255),
          100,
        ]);
        break;
      default:
        throw new ProtocolError(`Unsupported Fnatic lighting effect ${config.effect}.`);
    }
    await this.opts.store.set(this.key, { ...config, brightness, speed });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return (await this.opts.store.get<PerKeyRgb>(`${this.key}/per-key`)) ?? {};
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    const buf = new Uint8Array(this.modelInfo.ledCount * 3);
    for (const [idxStr, rgb] of Object.entries(colors)) {
      const idx = Number(idxStr);
      if (idx < 0 || idx >= this.modelInfo.ledCount) continue;
      buf[idx * 3] = clamp(Math.round(rgb.r), 0, 255);
      buf[idx * 3 + 1] = clamp(Math.round(rgb.g), 0, 255);
      buf[idx * 3 + 2] = clamp(Math.round(rgb.b), 0, 255);
    }
    await this.direct(() => this.sendRequest([FnaticCmd.DIRECT_RGB, 0x03], buf));
    await this.opts.store.set(`${this.key}/per-key`, colors);
  }
}
