import {
  BaseKeyboardDriver,
  configurable,
  emptyCapabilities,
  Evidence,
  feature,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  travelScale,
} from '@openkey/core';
import type {
  DeviceIdentity,
  DeviceInfo,
  KeyActionKind,
  KeymapState,
  LayerId,
  Macro,
  PerKeyRgb,
  RgbConfig,
  StateStore,
  SystemSettings,
} from '@openkey/core';
import type { DrunkDeerActuation } from '../drunkdeer/driver.js';
import { tripleOf } from '../drunkdeer/keys.js';
import { lighting, POSITIONS, rates, SOURCE } from './constants.js';
import { layers, priorities, RavenKeys, valid } from './keys.js';
import type { Priority } from './keys.js';
import { limits, pack, unpack } from './macros.js';
import { identify } from './models.js';
import type { RavenModel } from './models.js';
import type { Raven68Session } from './session.js';

const names = 'raven68/macro-names';

export class Raven68Driver extends BaseKeyboardDriver {
  readonly protocolId = 'raven68';
  readonly transport = 'usb';
  readonly dynamicKeyMm = 4;
  readonly continuousRt = true;
  readonly socdPairs = true;
  readonly socdModes = ['last-input', 'key-a', 'key-b'] as const;
  readonly travelMm = { full: 4, min: 0.1, max: 2.86, step: 0.02, rtMax: 2 };
  private session?: Raven68Session;
  private board?: Awaited<ReturnType<typeof identify>>;

  constructor(
    private readonly identity: DeviceIdentity,
    private readonly model: RavenModel,
    private readonly store: StateStore,
    private readonly open: () => Promise<Raven68Session>,
  ) {
    super();
  }

  private get s() {
    if (!this.session) throw new ProtocolError('Raven68 is disconnected.');
    return this.session;
  }

  async connect() {
    const s = await this.open();
    try {
      this.board = await identify(s, this.model);
      this.session = s;
    } catch (error) {
      await s.io.close().catch(() => undefined);
      throw error;
    }
  }

  async disconnect() {
    const s = this.session;
    delete this.session;
    await s?.io.close();
  }

  getLayout() {
    if (!this.board) throw new ProtocolError('Read the factory keys first.');
    return this.board.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      profileId: this.model.id,
      model: this.model.name,
      identity: this.identity,
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'G-COME Raven driver' },
      fields: [],
      firmware: {
        version: this.board?.firmware ?? null,
        confidence: Evidence.OBSERVED,
        source: 'Firmware reply',
      },
    };
  }

  getCapabilities() {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
    });
    const write = (note: string) =>
      configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: SOURCE,
        note,
      });
    c.keymap = write('Every change is read back.');
    c.fnLayer = write('Three extra layers.');
    c.macros = write('Ten keyboard macros. Binding is unconfirmed.');
    c.actuation = write('0.10 to 2.86 mm.');
    c.rapidTrigger = write('0.02 to 2 mm.');
    c.dks = write('Four depths.');
    c.socd = write('Last input or a preferred key.');
    c.advancedKeys = write('Tap or hold, toggle and key pairs.');
    c.rgb = write('Effect, brightness and speed.');
    c.perKeyRgb = write('Select Per-key to display colours.');
    c.pollingRate = write('The keyboard may disconnect after a rate change.');
    return c;
  }

  override getLayerIds() {
    return layers;
  }
  override getKeyActionKinds(layer: LayerId = 'base'): KeyActionKind[] {
    const kinds: KeyActionKind[] = [
      'disabled',
      'keyboard',
      'consumer',
      'layer',
      'dynamic',
      'tap-hold',
      'key-toggle',
    ];
    if (layer === 'base' || layer === 'fn') kinds.push('default');
    return kinds;
  }
  private keys() {
    return new RavenKeys(this.s, this.board!.base, this.board!.usages);
  }
  override getKeymap(layer: LayerId = 'base') {
    return this.keys().get(layer);
  }
  override setKeymap(state: KeymapState) {
    return this.keys().set(state);
  }

  override async getFnLayers() {
    return Promise.all(layers.slice(1).map((layer) => this.getKeymap(layer)));
  }
  override async setFnLayers(states: KeymapState[]) {
    for (const state of states) {
      if (layers.indexOf(state.layer) < 1) throw new ProtocolError('Expected an Fn layer.');
      await this.setKeymap(state);
    }
  }

  async setSocdPair(a: number, b: number, mode: Priority | 'off' | 'deeper') {
    const slot = (u: number) => this.getLayout().keys.find((k) => k.usage === u)?.slot;
    const x = slot(a);
    const y = slot(b);
    if (
      !a ||
      !b ||
      x === undefined ||
      y === undefined ||
      x === y ||
      !(mode === 'off' || mode === 'deeper' || Object.hasOwn(priorities, mode))
    )
      throw new ProtocolError('Invalid Raven68 pair.');
    await this.keys().set({ layer: 'base', slots: {}, provenance: 'device' }, { a: x, b: y, mode });
  }

  async getSocdPairs() {
    const table = await this.s.read('keys');
    const travel = await this.s.read('travel');
    const keys = this.getLayout().keys;
    return keys.flatMap(({ slot, usage }) => {
      const [type, , other] = tripleOf(table, slot);
      const partner = this.board!.usages.get(other);
      if (type !== 0x94 || other <= slot || !usage || !partner) return [];
      const [peer, , back] = tripleOf(table, other);
      if (peer !== type || back !== slot) return [];
      const mode = this.socdModes.find((m) =>
        priorities[m].every((v, i) => v === travel[(i ? other : slot) * 8 + 1]! >> 4),
      );
      return mode ? [{ a: usage, b: partner, mode }] : [];
    });
  }

  override getMacroLimits() {
    return limits;
  }
  override async getMacros() {
    const labels = await this.store.get<Record<number, string>>(names);
    return unpack(await this.s.read('macros')).macros.map((m) =>
      labels?.[m.index] ? { ...m, name: labels[m.index]! } : m,
    );
  }
  override async setMacros(list: Macro[]) {
    const old = await this.s.read('macros');
    if (!unpack(old).complete) throw new ProtocolError('Unrecognised Raven68 macro storage.');
    await this.s.commit('macros', old, pack(list, old));
    await this.store.set(names, Object.fromEntries(list.map((m) => [m.index, m.name ?? ''])));
  }

  override getSettingsSchema() {
    return { pollingRateHz: rates.map((value) => ({ value, label: value + ' Hz' })) };
  }
  override async getPollingRate() {
    const rate = rates[(await this.s.read('settings'))[4]! - 1];
    if (!rate) throw new ProtocolError('Unknown polling rate.');
    return rate;
  }
  override async getSystemSettings() {
    return { pollingRateHz: await this.getPollingRate() };
  }
  override async setSystemSettings(v: SystemSettings) {
    if (v.pollingRateHz === undefined || Object.keys(v).some((k) => k !== 'pollingRateHz'))
      throw new ProtocolError('Only polling rate is supported.');
    await this.setPollingRate(v.pollingRateHz);
  }
  override async setPollingRate(hz: number) {
    if (!rates.includes(hz)) throw new ProtocolError('Invalid polling rate.');
    const old = await this.s.read('settings');
    const next = old.slice();
    next[4] = rates.indexOf(hz) + 1;
    await this.s.commit('settings', old, next);
  }

  override getRgbEffects() {
    return lighting();
  }
  override async getRgbConfig(): Promise<RgbConfig> {
    const b = await this.s.read('settings');
    return {
      effect: b[8]!,
      brightness: Math.min(100, b[9]!),
      speed: Math.max(0, 4 - b[10]!),
      direction: 'right',
      colorful: false,
      color: { r: 0, g: 0, b: 0 },
    };
  }
  override async setRgbConfig(v: RgbConfig) {
    const use = lighting().effects.find((e) => e.id === v.effect)?.controls;
    if (
      !use ||
      (use.brightness && !valid(v.brightness, 0, 100)) ||
      (use.speed && !valid(v.speed, 0, 4))
    )
      throw new ProtocolError('Invalid Raven68 lighting.');
    const old = await this.s.read('settings');
    const next = old.slice();
    next[8] = v.effect;
    if (use.brightness) next[9] = v.brightness;
    if (use.speed) next[10] = 4 - v.speed;
    await this.s.commit('settings', old, next);
  }
  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const bytes = await this.s.read('colors');
    return Object.fromEntries(
      this.getLayout().keys.map(({ slot }) => {
        const [r, g, b] = tripleOf(bytes, slot);
        return [slot, { r, g, b }];
      }),
    );
  }
  override async setPerKeyRgb(colors: PerKeyRgb) {
    const old = await this.s.read('colors');
    const next = old.slice();
    for (const [id, c] of Object.entries(colors)) {
      const rgb = [c.r, c.g, c.b];
      if (!this.board!.usages.has(Number(id)) || !rgb.every((v) => valid(v, 0, 255)))
        throw new ProtocolError('Invalid key colour.');
      next.set(rgb, Number(id) * 3);
    }
    await this.s.commit('colors', old, next);
  }

  async getActuations(): Promise<(DrunkDeerActuation & { locked?: true })[]> {
    const b = await this.s.read('travel');
    const scale = travelScale(this.travelMm);
    return Array.from({ length: POSITIONS }, (_, slot) => {
      const r = b.subarray(slot * 8);
      const mode = r[1]! & 15;
      const value = (i: number) => scale.fromStep(1 + r[i]! + (r[i + 1]! & 1) * 256);
      return {
        actuationPoint: value(2),
        continuous: mode === 2,
        rtDown: mode ? value(4) : 0,
        rtUp: mode ? value(6) : 0,
        ...(this.board!.usages.has(slot) ? {} : { locked: true as const }),
      };
    });
  }

  async setActuations(changes: Record<number, DrunkDeerActuation>) {
    const old = await this.s.read('travel');
    const next = old.slice();
    const scale = travelScale(this.travelMm);
    for (const [id, v] of Object.entries(changes)) {
      if (!this.board!.usages.has(Number(id))) throw new ProtocolError('Unknown switch.');
      const r = next.subarray(Number(id) * 8);
      const put = (i: number, value: number) => {
        const steps = scale.toStep(value);
        if (
          !valid(value, 1, 255) ||
          !valid(steps, i === 2 ? scale.min : 1, i === 2 ? scale.max : scale.rtMax)
        )
          throw new ProtocolError('Distance outside Raven68 limits.');
        r[i] = steps - 1;
        r[i + 1]! &= 254;
      };
      put(2, v.actuationPoint);
      const on = v.rtDown || v.rtUp;
      r[1] = (r[1]! & 240) | (on ? (v.continuous ? 2 : 1) : 0);
      if (on) {
        put(4, v.rtDown || v.rtUp);
        put(6, v.rtUp || v.rtDown);
      }
    }
    await this.s.commit('travel', old, next);
  }
}
