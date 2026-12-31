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
  encodes,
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
  KeyAction,
} from '@openkey/core';
import type { DrunkDeerActuation } from '../drunkdeer/driver.js';
import { tripleOf } from '../drunkdeer/keys.js';
import { POSITIONS } from './constants.js';
import { layers, plainTriple, priorities, RavenKeys, valid } from './keys.js';
import type { Priority } from './keys.js';
import { limits, pack, unpack } from './macros.js';
import { identify } from './models.js';
import type { RavenModel } from './models.js';
import type { Raven68Session } from './session.js';

const names = 'raven68/macro-names';

function distanceSteps(record: Uint8Array, offset: number) {
  return 1 + record[offset]! + (record[offset + 1]! & 1) * 256;
}

export class GComeDriver extends BaseKeyboardDriver {
  readonly protocolId = 'raven68';
  readonly transport = 'usb';
  get dynamicKeyMm() {
    return this.travelMm.full;
  }
  readonly continuousRt = true;
  get travelMm() {
    return this.model.memory.travel;
  }
  private get he() {
    return this.model.memory.profiles > 1;
  }
  private session?: Raven68Session;
  protected board?: Awaited<ReturnType<typeof identify>>;

  constructor(
    private readonly identity: DeviceIdentity,
    private readonly model: RavenModel,
    private readonly store: StateStore,
    private readonly open: () => Promise<Raven68Session>,
  ) {
    super();
  }

  protected get s() {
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
    this.loaded.clear();
    this.unreadableSlots = [];
    delete this.session;
    await s?.io.close();
  }

  getLayout() {
    if (!this.board) throw new ProtocolError('Read the factory keys first.');
    return this.board.layout;
  }

  async getActiveProfile() {
    return (await this.s.active()).profile;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      profileId: this.model.id,
      model: this.model.name,
      identity: this.identity,
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'G-COME Raven driver' },
      fields:
        this.he && this.session
          ? [
              {
                key: 'profile',
                label: 'Active profile',
                value: 1 + (await this.getActiveProfile()),
                confidence: Evidence.OBSERVED,
                source: 'Keyboard identity',
              },
            ]
          : [],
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
        source: this.model.source,
        note,
      });
    c.keymap = write('Every change is read back.');
    c.fnLayer = write('Three extra layers.');
    c.macros = write('Ten keyboard macros. Binding is unconfirmed.');
    c.actuation = write('0.10 to 2.86 mm.');
    c.rapidTrigger = write('0.02 to 2 mm.');
    c.dks = write('Four depths.');
    if (!this.he) c.socd = write('Last input or a preferred key.');
    c.advancedKeys = write(
      this.he ? 'Tap or hold and toggle.' : 'Tap or hold, toggle and key pairs.',
    );
    c.rgb = write('Effect, brightness and speed.');
    c.perKeyRgb = write('Select Per-key to display colours.');
    c.pollingRate = write('The keyboard may disconnect after a rate change.');
    if (this.he) {
      c.profiles = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        source: this.model.source,
        value: 'Three profiles. Switch with Fn + Q, W or E.',
      });
      c.macros = write('32 macros. Play once or repeat.');
      c.actuation = write('0.02 to 2.86 mm.');
      c.rapidTrigger = write('Editor range 0.02 to 2.86 mm. RT distances have not been measured.');
      c.dks = write('Two depths. Vendor scale, physical distances unconfirmed.');
      c.rgb = write('Effect, colour, brightness and speed.');
    }
    return c;
  }

  override getLayerIds() {
    return layers;
  }
  override canAssign(action: KeyAction): boolean {
    if (action.kind === 'layer')
      return action.mode === 'momentary' && action.layer >= 1 && action.layer <= 3;
    return (
      (action.kind !== 'keyboard' && action.kind !== 'consumer') || encodes(action, plainTriple)
    );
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
    if (this.he) kinds.push('special', 'macro');
    if (layer === 'base' || (!this.he && layer === 'fn')) kinds.push('default');
    return kinds;
  }
  override getSpecialActions() {
    return this.he ? [253, 252, 251].map((code, i) => ({ code, label: 'Profile ' + (i + 1) })) : [];
  }
  protected keys(s: Awaited<ReturnType<Raven68Session['active']>>) {
    return new RavenKeys(s, this.board!.base, this.board!.usages);
  }

  private readonly loaded = new Map<string, number>();

  private remember<T>(part: string, profile: number, value: T): T {
    if (this.he) this.loaded.set(part, profile);
    return value;
  }

  private checkProfile(part: string, profile: number) {
    const previous = this.loaded.get(part);
    if (previous !== undefined && previous !== profile)
      throw new ProtocolError('Profile changed. Read the keyboard again.');
  }

  override async getKeymap(layer: LayerId = 'base') {
    const s = await this.s.active();
    return this.remember(layer, s.profile, await this.keys(s).get(layer));
  }
  override async setKeymap(state: KeymapState) {
    const s = await this.s.active();
    this.checkProfile(state.layer, s.profile);
    return this.keys(s).set(state);
  }
  override async setFnLayer(state: KeymapState) {
    return this.he && state.layer === 'fn' ? this.setKeymap(state) : super.setFnLayer(state);
  }

  override async getFnLayers() {
    const s = await this.s.active();
    const states = await Promise.all(layers.slice(1).map((layer) => this.keys(s).get(layer)));
    return states.map((state) => this.remember(state.layer, s.profile, state));
  }
  override async setFnLayers(states: KeymapState[]) {
    const s = await this.s.active();
    for (const state of states) this.checkProfile(state.layer, s.profile);
    for (const state of states) {
      if (layers.indexOf(state.layer) < 1) throw new ProtocolError('Expected an Fn layer.');
      await this.keys(s).set(state);
    }
  }

  override getMacroPlayModes() {
    return this.he ? (['once', 'repeat'] as const) : super.getMacroPlayModes();
  }
  private labels(profile: number) {
    return this.he ? [names, this.model.id, profile].join('/') : names;
  }
  private unreadableSlots: number[] = [];

  override getMacroLimits() {
    return {
      ...limits,
      slots: this.model.memory.macros,
      keysOnly: true,
      ...(this.he ? { unreadableSlots: [...this.unreadableSlots] } : {}),
    };
  }
  override async getMacros() {
    const s = await this.s.active();
    const labels = await this.store.get<Record<number, string>>(this.labels(s.profile));
    const { macros: readable, unreadable } = unpack(await s.read('macros'), s.memory.macros);
    this.unreadableSlots = [...unreadable.keys()];
    const macros = readable.map((m) => (labels?.[m.index] ? { ...m, name: labels[m.index]! } : m));
    return this.remember('macros', s.profile, macros);
  }
  override async setMacros(list: Macro[]) {
    const s = await this.s.active();
    this.checkProfile('macros', s.profile);
    const old = await s.read('macros');
    await s.commit('macros', old, pack(list, old, s.memory.macros));
    await this.store.set(
      this.labels(s.profile),
      Object.fromEntries(list.map((m) => [m.index, m.name ?? ''])),
    );
  }

  override getSettingsSchema() {
    const { rates } = this.model.memory;
    return { pollingRateHz: rates.map((value) => ({ value, label: value + ' Hz' })) };
  }
  override async getPollingRate() {
    const s = await this.s.active();
    const byte = (await s.read('settings'))[4]!;
    const rate = s.memory.rates[(this.he ? byte & 15 : byte) - s.memory.rateBase];
    if (!rate) throw new ProtocolError('Unknown polling rate.');
    return this.remember('rate', s.profile, rate);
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
    const { rates, rateBase } = this.model.memory;
    if (!rates.includes(hz)) throw new ProtocolError('Invalid polling rate.');
    const s = await this.s.active();
    this.checkProfile('rate', s.profile);
    const old = await s.read('settings');
    const next = old.slice();
    next[4] = (this.he ? old[4]! & 240 : 0) | (rates.indexOf(hz) + rateBase);
    await s.commit('settings', old, next);
  }

  override getRgbEffects() {
    return this.model.memory.effects();
  }
  override async getRgbConfig(): Promise<RgbConfig> {
    const s = await this.s.active();
    const b = await s.read('settings');
    return this.remember<RgbConfig>('rgb', s.profile, {
      effect: b[8]!,
      brightness: Math.min(100, b[9]!),
      speed: Math.max(0, 4 - b[10]!),
      direction: 'right',
      colorful: this.he && b[12] === 1,
      color: this.he ? { r: b[14]!, g: b[15]!, b: b[16]! } : { r: 0, g: 0, b: 0 },
    });
  }
  override async setRgbConfig(v: RgbConfig) {
    const use = this.getRgbEffects().effects.find((e) => e.id === v.effect)?.controls;
    if (
      !use ||
      (use.brightness && !valid(v.brightness, 0, 100)) ||
      (use.speed && !valid(v.speed, 0, 4))
    )
      throw new ProtocolError('Invalid Raven68 lighting.');
    const s = await this.s.active();
    this.checkProfile('rgb', s.profile);
    const old = await s.read('settings');
    const next = old.slice();
    next[8] = v.effect;
    if (use.brightness) next[9] = v.brightness;
    if (use.speed) next[10] = 4 - v.speed;
    if (use.color) {
      const rgb = [v.color.r, v.color.g, v.color.b];
      if (!rgb.every((v) => valid(v, 0, 255)) || typeof v.colorful !== 'boolean')
        throw new ProtocolError('Invalid lighting colour.');
      next[12] = Number(v.colorful);
      next.set(rgb, 14);
    }
    await s.commit('settings', old, next);
  }
  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const s = await this.s.active();
    const bytes = await s.read('colors');
    return this.remember(
      'colors',
      s.profile,
      Object.fromEntries(
        this.getLayout().keys.map(({ slot }) => {
          const [r, g, b] = tripleOf(bytes, slot);
          return [slot, { r, g, b }];
        }),
      ),
    );
  }
  override async setPerKeyRgb(colors: PerKeyRgb) {
    const s = await this.s.active();
    this.checkProfile('colors', s.profile);
    const old = await s.read('colors');
    const next = old.slice();
    for (const [id, c] of Object.entries(colors)) {
      const rgb = [c.r, c.g, c.b];
      if (!this.board!.usages.has(Number(id)) || !rgb.every((v) => valid(v, 0, 255)))
        throw new ProtocolError('Invalid key colour.');
      next.set(rgb, Number(id) * 3);
    }
    await s.commit('colors', old, next);
  }

  /** Positions in a stored key pair: the pair needs their Rapid Trigger mode and priority. */
  private async paired(s: Awaited<ReturnType<Raven68Session['active']>>) {
    const slots = new Set<number>();
    if (!this.he) return slots;
    for (let n = 0; n < layers.length; n++) {
      const table = await s.read('keys', n);
      for (let slot = 0; slot < POSITIONS; slot++)
        if ([0x93, 0x94].includes(table[slot * 3]!)) slots.add(slot).add(table[slot * 3 + 2]!);
    }
    return slots;
  }

  async getActuations(): Promise<(DrunkDeerActuation & { locked?: true })[]> {
    const s = await this.s.active();
    const b = await s.read('travel');
    const paired = await this.paired(s);
    const scale = travelScale(this.travelMm);
    this.loaded.set('travel', s.profile);
    return Array.from({ length: POSITIONS }, (_, slot) => {
      const r = b.subarray(slot * 8);
      const mode = r[1]! & 15;
      const unknown = this.he && mode > 2;
      const value = (i: number) => scale.fromStep(distanceSteps(r, i));
      return {
        actuationPoint: value(2),
        continuous: mode === 2,
        rtDown: mode && !unknown ? value(4) : 0,
        rtUp: mode && !unknown ? value(6) : 0,
        ...(unknown || paired.has(slot) || !this.board!.usages.has(slot)
          ? { locked: true as const }
          : {}),
      };
    });
  }

  async setActuations(changes: Record<number, DrunkDeerActuation>) {
    const s = await this.s.active();
    this.checkProfile('travel', s.profile);
    const old = await s.read('travel');
    const next = old.slice();
    const paired = await this.paired(s);
    const scale = travelScale(this.travelMm);
    for (const [id, v] of Object.entries(changes)) {
      if (!this.board!.usages.has(Number(id))) throw new ProtocolError('Unknown switch.');
      const r = next.subarray(Number(id) * 8);
      const mode = r[1]! & 15;
      if (this.he && mode > 2) throw new ProtocolError('Unknown travel mode.');
      if (paired.has(Number(id))) throw new ProtocolError('This key belongs to a key pair.');
      const put = (i: number, value: number) => {
        // The editor scale can round or saturate stored nine-bit distances.
        if (this.he && (i === 2 || mode) && value === scale.fromStep(distanceSteps(r, i))) return;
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
    await s.commit('travel', old, next);
  }
}

export class Raven68Driver extends GComeDriver {
  readonly socdPairs = true;
  readonly socdModes = ['last-input', 'key-a', 'key-b'] as const;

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
    await this.keys(await this.s.active()).set(
      { layer: 'base', slots: {}, provenance: 'device' },
      { a: x, b: y, mode },
    );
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
}
