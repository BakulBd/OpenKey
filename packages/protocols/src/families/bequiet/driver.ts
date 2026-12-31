import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  TimeoutError,
  configurable,
  emptyCapabilities,
  feature,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  DeviceIdentity,
  EffectCatalog,
  KeyShape,
  PerKeyRgb,
  RgbConfig,
} from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { DirectEffect } from '../common/direct-lighting.js';
import { batches } from './codec.js';
import { BEQUIET_PROTOCOL_ID, CUSTOM, EFFECT, SOURCE, VERSION } from './constants.js';
import { LIGHT_MOUNT, lightMountLayout } from './models.js';
import { BeQuietSession } from './session.js';

export class BeQuietDriver extends BaseKeyboardDriver {
  readonly protocolId = BEQUIET_PROTOCOL_ID;
  readonly transport = 'usb';
  private shape = 'iso-fr';
  private session?: BeQuietSession;
  private enabled = false;
  private mirror: PerKeyRgb = {};
  private solid?: RgbConfig;
  /** The lights may differ from `mirror`: after connecting, and after a write that broke off. */
  private stale = true;
  private pending = Promise.resolve();

  constructor(
    private readonly identity: DeviceIdentity,
    private readonly open: () => Promise<HidTransport>,
    private readonly sleep?: (ms: number) => Promise<void>,
  ) {
    super();
  }

  async connect(): Promise<void> {
    await this.disconnect();
    const session = new BeQuietSession(await this.open(), this.sleep);
    try {
      await session.identify();
      try {
        await session.mode();
        this.enabled = true;
      } catch (e) {
        if (!(e instanceof TimeoutError)) throw e;
      }
      this.session = session;
    } catch (e) {
      await session.transport.close();
      throw e;
    }
  }

  async disconnect(): Promise<void> {
    this.enabled = false;
    await this.pending;
    this.mirror = {};
    this.solid = undefined;
    this.stale = true;
    await this.session?.transport.close();
    this.session = undefined;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: LIGHT_MOUNT.productName,
      profileId: this.getLayout().id,
      identity: this.identity,
      firmware: {
        version: this.session ? VERSION : null,
        source: '03 01',
        confidence: this.session ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'be quiet! lighting' },
      battery: null,
      fields: [],
    };
  }

  getCapabilities(): Capabilities {
    const caps = emptyCapabilities();
    caps.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: SOURCE,
    });
    if (this.enabled) {
      caps.rgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: SOURCE,
        note: 'The keyboard keeps the solid colour. It cannot report it; OpenKey shows what it last sent.',
      });
      caps.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_VOLATILE,
        includeInBackup: false,
        source: SOURCE,
        note: 'Choose the correct layout first. Colours for single lights are gone after unplugging, and OpenKey cannot read them back.',
      });
    }
    return caps;
  }

  getKeyShapes(): readonly KeyShape[] {
    return [
      { id: 'iso-fr', shape: 'iso' },
      { id: 'ansi-us', shape: 'ansi' },
    ];
  }

  get keyShape(): string {
    return this.shape;
  }

  async setKeyShape(id: string): Promise<void> {
    if (!this.getKeyShapes().some((s) => s.id === id)) throw new ProtocolError('Unknown layout.');
    await this.pending;
    if (this.shape === id) return;
    this.shape = id;
    this.mirror = {};
    this.stale = true;
  }

  getLayout() {
    return lightMountLayout(this.shape);
  }

  override getRgbEffects(): EffectCatalog {
    const none = { color: false, colorful: false, brightness: false, speed: false, direction: [] };
    return {
      effects: [
        { id: DirectEffect.KEYBOARD, name: 'Keyboard’s own lighting', controls: none },
        {
          id: DirectEffect.SOLID,
          name: 'Solid colour',
          controls: { ...none, color: true, brightness: true },
        },
        { id: DirectEffect.PER_KEY, name: 'Per-key colours', controls: none },
      ],
      brightness: { min: 0, max: 100 },
      speed: { min: 0, max: 0 },
      customEffect: DirectEffect.PER_KEY,
    };
  }

  private run<T>(work: (session: BeQuietSession) => Promise<T>): Promise<T> {
    const result = this.pending.then(() => {
      if (!this.enabled || !this.session) throw new ProtocolError('Lighting is unavailable.');
      return work(this.session);
    });
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  override getRgbConfig(): Promise<RgbConfig> {
    return this.run(async (session) => {
      const custom = (await session.mode()) === CUSTOM;
      const last = this.solid ?? {
        effect: DirectEffect.KEYBOARD,
        color: { r: 255, g: 255, b: 255 },
        colorful: false,
        brightness: 100,
        speed: 0,
        direction: 'right',
      };
      return { ...structuredClone(last), ...(custom ? { effect: DirectEffect.PER_KEY } : {}) };
    });
  }

  override setRgbConfig(config: RgbConfig): Promise<void> {
    const next = structuredClone(config);
    return this.run(async (session) => {
      if (next.effect === DirectEffect.PER_KEY) return this.show(session, this.mirror);
      if (next.effect === DirectEffect.KEYBOARD) {
        await session.setMode(EFFECT);
        // The solid colour sent before is the keyboard's own lighting now.
        this.solid = this.solid && { ...this.solid, effect: DirectEffect.KEYBOARD };
        return;
      }
      if (next.effect !== DirectEffect.SOLID) throw new ProtocolError('Unknown lighting effect.');
      const { r, g, b } = next.color;
      if (![r, g, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 255))
        throw new ProtocolError('Use whole colour values from 0 to 255.');
      const { brightness } = next;
      if (!Number.isInteger(brightness) || brightness < 0 || brightness > 100)
        throw new ProtocolError('Brightness goes from 0 to 100.');
      await session.solid(next.color, brightness);
      this.solid = next;
    });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return structuredClone(this.mirror);
  }

  override setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const patch = structuredClone(colors);
    return this.run((session) => this.show(session, patch));
  }

  /** Adds `patch` to the colours shown, or draws all of them anew where the lights were cleared. */
  private async show(session: BeQuietSession, patch: PerKeyRgb): Promise<void> {
    const ids = new Set(this.getLayout().keys.map((k) => k.slot));
    const all = { ...this.mirror, ...patch };
    const everything = batches(all, ids);
    const custom = (await session.mode()) === CUSTOM;
    const keep = custom && !this.stale;
    this.stale = true;
    // Leaving custom colours and coming back clears the lights and anything half sent.
    if (custom && !keep) await session.setMode(EFFECT);
    if (!keep) await session.setMode(CUSTOM);
    await session.paint(keep ? batches(patch, ids) : everything);
    this.mirror = all;
    this.stale = false;
  }
}
