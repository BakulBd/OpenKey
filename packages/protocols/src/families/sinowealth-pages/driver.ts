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
  EffectCatalog,
  PerKeyRgb,
  RgbConfig,
  StateStore,
} from '@openkey/core';
import type { HidDeviceGroup } from '@openkey/hid';
import { CUSTOM, catalog, checkColor, config, decode, inspect, select } from './lighting.js';
import { ID, SOURCE } from './constants.js';
import type { Variant } from './constants.js';
import { choices, familyName, picture } from './models.js';
import type { SinoSession } from './session.js';

export class SinowealthPagesDriver extends BaseKeyboardDriver {
  readonly protocolId = ID;
  readonly transport;
  private session?: SinoSession;
  private model: string | null = null;
  private count = 0;
  private frame = new Uint8Array(381);
  private current = config(1);
  private timer?: ReturnType<typeof setTimeout>;
  private pending = Promise.resolve();

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly variant: Variant,
    private readonly store: StateStore,
    private readonly open: () => Promise<SinoSession>,
  ) {
    super();
    this.transport = group.transportHint;
  }

  private get stream() {
    return this.variant === 'stream';
  }

  private get preference() {
    return `${ID}/${this.variant}/${this.group.key}`;
  }

  async connect(): Promise<void> {
    const saved = await this.store.get<string>(this.preference);
    this.model = choices[this.variant].find((m) => m.id === saved)?.id ?? null;
    const s = await this.open();
    this.session = s;
    if (!this.stream) {
      try {
        this.count = inspect(await s.read('settings'));
      } catch (e) {
        if (!(e instanceof TimeoutError)) throw e;
        this.count = 0;
      }
    }
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = undefined;
    clearTimeout(this.timer);
    await this.pending;
    await s?.close();
    this.count = 0;
    this.frame = new Uint8Array(381);
    this.current = config(1);
  }

  // Serialize whole edits, including activation and verification, across both lighting editors.
  private run<T>(work: (s: SinoSession) => Promise<T>): Promise<T> {
    const s = this.session;
    const result = this.pending.then(() => {
      if (!s || s !== this.session) throw new ProtocolError('Not connected.');
      return work(s);
    });
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async chooseModel(id: string | null): Promise<void> {
    if (id !== null && !choices[this.variant].some((m) => m.id === id))
      throw new ProtocolError('Unknown keyboard picture.');
    await this.run(async () => {
      await this.store.set(this.preference, id);
      this.model = id;
    });
  }

  getLayout() {
    return picture(this.variant, this.model);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.group.identity,
      model: familyName(this.variant),
      modelChoices: choices[this.variant].map((m) => ({ ...m })),
      chosenModel: this.model,
      profileId: `${ID}-${this.getLayout().id}`,
      firmware: { version: null, confidence: Evidence.UNKNOWN, source: 'Unavailable' },
      protocol: { id: ID, name: 'SinoWealth', revision: this.variant },
      transport: this.transport,
      fields: [],
    };
  }

  getCapabilities(): Capabilities {
    const caps = emptyCapabilities();
    caps.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.INFERRED,
      source: SOURCE,
    });
    if (this.stream || this.count) {
      const lighting = this.stream
        ? configurable('mirror', true, Evidence.INFERRED, {
            safety: SafetyLevel.SAFE_VOLATILE,
            acknowledged: false,
            source: SOURCE,
            includeInBackup: false,
            note: 'Live while connected. Colours cannot be verified.',
          })
        : configurable('device', true, Evidence.INFERRED, {
            safety: SafetyLevel.SAFE_PERSISTENT,
            source: SOURCE,
          });
      caps.rgb = lighting;
      if (this.model) caps.perKeyRgb = { ...lighting };
    }
    return caps;
  }

  override getRgbEffects(): EffectCatalog {
    if (!this.stream && !this.count) return super.getRgbEffects();
    return catalog(this.count, !!this.model, this.stream);
  }

  private async settings(s: SinoSession) {
    const b = await s.read('settings');
    if (inspect(b) !== this.count) throw new ProtocolError('Lighting table changed. Reconnect.');
    return b;
  }

  override getRgbConfig(): Promise<RgbConfig> {
    if (!this.stream && !this.count) return super.getRgbConfig();
    return this.run(async (s) => {
      if (this.stream) return structuredClone(this.current);
      const b = await this.settings(s);
      const c = decode(b);
      return c.effect && c.effect !== CUSTOM && !c.colorful
        ? decode(b, await s.read('palette'))
        : c;
    });
  }

  private async show(s: SinoSession, frame: Uint8Array, c: RgbConfig) {
    frame.set([10, 0x7a, 1]);
    await s.frame(frame);
    this.frame.set(frame);
    this.current = c;
    clearTimeout(this.timer);
    const schedule = () => {
      if (this.session !== s) return;
      this.timer = setTimeout(() => {
        void this.run(async (active) => {
          if (active !== s || this.current !== c) return;
          const send = () => s.frame(this.frame);
          if (s.transport.routine) await s.transport.routine(send);
          else await send();
          schedule();
        }).catch(() => undefined);
      }, 1000);
    };
    schedule();
  }

  override setRgbConfig(input: RgbConfig): Promise<void> {
    if (!this.stream && !this.count) return super.setRgbConfig(input);
    const c = structuredClone(input);
    return this.run(async (s) => {
      if (!this.getRgbEffects().effects.some((e) => e.id === c.effect))
        throw new ProtocolError('Unsupported lighting effect.');
      if (this.stream) {
        if (c.effect === CUSTOM) return this.show(s, this.frame.slice(), config(CUSTOM));
        checkColor(c.color);
        const frame = this.frame.slice();
        for (let i = 3; i < frame.length; i += 3) frame.set([c.color.r, c.color.g, c.color.b], i);
        return this.show(s, frame, config(1, c.color));
      }
      const b = await this.settings(s);
      const palette =
        c.effect && c.effect !== CUSTOM && !c.colorful ? await s.read('palette') : undefined;
      const before = palette?.slice();
      select(b, c, palette);
      const changed = palette?.some((v, i) => v !== before?.[i]);
      await s.commit(b, changed && palette ? ['palette', palette] : undefined);
    });
  }

  private lights() {
    if (!this.model) throw new ProtocolError('Choose a keyboard picture first.');
    return this.getLayout().keys.map((k) => k.light!);
  }

  override getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.stream && !this.count) return super.getPerKeyRgb();
    return this.run(async (s) => {
      const lights = this.lights();
      if (!this.stream) await this.settings(s);
      const b = this.stream ? this.frame : await s.read('keys');
      const out: PerKeyRgb = {};
      for (const n of lights) {
        const i = 3 + 3 * n;
        out[n] = this.stream
          ? { r: b[i]!, g: b[i + 1]!, b: b[i + 2]! }
          : { r: b[260 + n]!, g: b[134 + n]!, b: b[8 + n]! };
      }
      return out;
    });
  }

  override setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.stream && !this.count) return super.setPerKeyRgb(colors);
    const entries = Object.entries(structuredClone(colors));
    return this.run(async (s) => {
      const lights = this.lights();
      for (const [key, color] of entries) {
        if (!lights.some((n) => String(n) === key)) throw new ProtocolError('Unknown LED.');
        checkColor(color);
      }
      if (!entries.length) return;
      if (this.stream) {
        const frame = this.frame.slice();
        for (const [key, { r, g, b }] of entries) frame.set([r, g, b], 3 + 3 * Number(key));
        return this.show(s, frame, config(CUSTOM));
      }
      const settings = await this.settings(s);
      const page = await s.read('keys');
      for (const [key, { r, g, b }] of entries) {
        const n = Number(key);
        page[8 + n] = b;
        page[134 + n] = g;
        page[260 + n] = r;
      }
      select(settings, config(CUSTOM));
      await s.commit(settings, ['keys', page]);
    });
  }
}
