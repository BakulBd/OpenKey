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
  encodes,
} from '@openkey/core';
import type {
  DeviceIdentity,
  DeviceInfo,
  KeyboardLayout,
  KeyActionKind,
  KeymapState,
  LayerId,
  Macro,
  MacroPlayMode,
  PerKeyRgb,
  RgbConfig,
  SystemSettings,
  KeyAction,
} from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { check, integer, rates, source } from './constants.js';
import type { Region } from './constants.js';
import { encode } from './keys.js';
import type { Table } from './keys.js';
import { catalog, channels, lights, rgb } from './lighting.js';
import { limits, pack, unpack } from './macros.js';
import { layers, maps } from './maps.js';
import { identify } from './models.js';
import type { Board } from './models.js';
import { MchoseSession } from './session.js';
import { pair, pairs } from './pairs.js';
import type { Rule } from './pairs.js';
import { sensor, travelMm } from './travel.js';
import type { Point } from './travel.js';

export function profiles(b: Uint8Array) {
  const order = [...b.slice(2, 6)];
  check(order.slice().sort().join('') === '0123');
  const enabled = order.slice(0, integer(b[1]!, 4, 1));
  const active = enabled[b[0]!];
  check(active !== undefined, 'Unknown active profile.');
  return { active, enabled };
}

export function mode(b: Uint8Array, p: number) {
  // Bit 0 stays set when the Fn key was held during a save; it is no other layer.
  check([4 * p, 4 * p + 2].includes(b[1]! & 14) && !(b[7]! & 8), 'Unsupported keyboard mode.');
}

export class MchoseDriver extends BaseKeyboardDriver {
  readonly protocolId = 'mchose';
  readonly transport = 'usb';
  readonly travelMm = travelMm;
  readonly continuousRt = false;
  readonly deadZoneRangeMm = { min: 0, max: 0.5 };
  readonly dynamicKeyMm = 3.4;
  private session?: MchoseSession;
  private shape!: KeyboardLayout;
  private version = '';
  private ready = new Set<Region>();
  private tables: Table[] = [];

  constructor(
    private identity: DeviceIdentity,
    private board: Board,
    private open: () => Promise<HidTransport>,
  ) {
    super();
  }

  async connect() {
    await this.disconnect();
    const s = new MchoseSession(await this.open());
    this.session = s;
    try {
      const info = await identify(s, this.board);
      this.shape = info.shape;
      this.version = info.version;
      const optional = async (r: Region, index = 0) => {
        try {
          const b = await s.read(r, index);
          this.ready.add(r);
          return b;
        } catch (e) {
          if (!(e instanceof TimeoutError)) throw e;
          return undefined;
        }
      };
      const bank = await optional('macros');
      if (bank) {
        try {
          unpack(bank);
        } catch {
          this.ready.delete('macros');
        }
        if (bank[32] !== 129 || bank[33] !== 126) this.ready.delete('macros');
      }
      const list = await optional('profiles');
      if (!list) return;
      const p = profiles(list).active;
      const config = await optional('config', p);
      if (config) mode(config, p);
      const labels = await optional('names');
      if (labels) {
        try {
          names(labels);
        } catch (error) {
          if (!(error instanceof ProtocolError)) throw error;
          this.ready.delete('names');
        }
      }
      await optional('colors', p);
      await optional('travel', p);
      if (await optional('map', 4 * p)) {
        for (const name of ['dynamic', 'hold', 'toggle'] as const)
          if (await optional(name, p)) this.tables.push(name);
      }
    } catch (e) {
      await this.disconnect();
      throw e;
    }
  }

  async disconnect() {
    const s = this.session;
    this.session = undefined;
    this.ready.clear();
    this.tables = [];
    if (s) await s.io.close();
  }

  getLayout() {
    return this.shape;
  }
  private get slots() {
    return this.shape.keys.map((k) => k.slot);
  }
  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.identity,
      model: 'MCHOSE ' + this.board.model,
      profileId: this.shape.id,
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'MCHOSE' },
      fields: [],
      firmware: { version: this.version, source, confidence: Evidence.OBSERVED },
    };
  }

  getCapabilities() {
    const caps = emptyCapabilities();
    const writable = () =>
      configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source,
      });
    caps.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      source,
      confidence: Evidence.OBSERVED,
    });
    if (this.ready.has('profiles'))
      caps.profiles = this.ready.has('config')
        ? writable()
        : feature(FeatureStatus.READ_ONLY, {
            read: 'device',
            confidence: Evidence.OBSERVED,
            source,
          });
    if (this.ready.has('config')) {
      caps.rgb = writable();
      caps.winLock = writable();
      caps.altLocks = writable();
      caps.pollingRate = writable();
    }
    if (this.ready.has('colors')) caps.perKeyRgb = writable();
    if (this.ready.has('macros')) caps.macros = writable();
    if (this.ready.has('map')) caps.keymap = caps.fnLayer = writable();
    if (this.tables.length) caps.advancedKeys = writable();
    if (this.tables.includes('dynamic')) caps.dks = writable();
    if (this.ready.has('travel')) caps.actuation = caps.rapidTrigger = writable();
    if (this.tables.includes('hold') && this.ready.has('travel')) caps.socd = writable();
    return caps;
  }

  private use<T>(r: Region, job: (s: MchoseSession, p: number) => Promise<T>) {
    const s = this.session;
    check(s && this.ready.has(r), 'Feature unavailable.');
    return s.run(async () => {
      const p = r === 'macros' || r === 'profiles' ? 0 : profiles(await s.read('profiles')).active;
      return job(s, p);
    });
  }

  private block<T>(r: Region, write: boolean, edit: (b: Uint8Array) => T) {
    return this.use(r, async (s, p) => {
      const index = r === 'names' ? 0 : p;
      const before = await s.read(r, index);
      if (r === 'config') mode(before, p);
      const next = before.slice();
      const result = edit(next);
      if (write) await s.save(r, index, before, next);
      return result;
    });
  }

  getProfiles() {
    return this.block('profiles', false, profiles);
  }
  setProfile(id: number) {
    return this.use('profiles', async (s) => {
      const b = await s.read('profiles');
      const next = b.slice();
      next[0] = integer(profiles(b).enabled.indexOf(id), 3);
      mode(await s.read('config', id), id);
      await s.save('profiles', 0, b, next);
    });
  }

  getProfileNames() {
    return this.block('names', false, names);
  }
  setProfileName(id: number, name: string) {
    return this.block('names', true, (b) => {
      const list = names(b);
      list[integer(id, 3)] = name;
      const bytes = new TextEncoder().encode(JSON.stringify(list));
      check(bytes.length < b.length);
      // Leave frames beyond the terminated JSON untouched.
      b.fill(255, 0, Math.ceil((bytes.length + 1) / 56) * 56);
      b.set(bytes);
    });
  }

  override getLayerIds() {
    return layers;
  }
  override getLayerLabel(layer: LayerId) {
    return ['Windows', 'Windows Fn', 'Mac', 'Mac Fn'][layers.indexOf(layer)];
  }
  override canAssign(action: KeyAction): boolean {
    return encodes(action, encode);
  }
  override getKeyActionKinds(): KeyActionKind[] {
    const kinds: KeyActionKind[] = [
      'default',
      'disabled',
      'keyboard',
      'consumer',
      'system',
      'mouse',
    ];
    if (this.ready.has('macros')) kinds.push('macro');
    if (this.tables.includes('dynamic')) kinds.push('dynamic');
    if (this.tables.includes('hold')) kinds.push('tap-hold');
    if (this.tables.includes('toggle')) kinds.push('key-toggle');
    return kinds;
  }
  override getKeymap(layer: LayerId = 'base') {
    return this.use('map', (s, p) => maps(s, p, layer, this.slots, this.tables));
  }
  override async setKeymap(state: KeymapState) {
    await this.use('map', (s, p) => maps(s, p, state.layer, this.slots, this.tables, state));
  }
  override getFnLayers() {
    return Promise.all(layers.slice(1).map((l) => this.getKeymap(l)));
  }
  override async setFnLayers(states: KeymapState[]) {
    for (const state of states) await this.setKeymap(state);
  }

  override getMacroPlayModes(): MacroPlayMode[] {
    return ['once', 'toggle', 'while-held'];
  }
  override getMacroLimits() {
    return limits;
  }
  override getMacros() {
    return this.block('macros', false, unpack);
  }
  override setMacros(list: Macro[]) {
    return this.block('macros', true, (b) => {
      b.set(pack(b, list));
    });
  }

  override getSettingsSchema() {
    return { pollingRateHz: rates.map((value) => ({ value, label: value + ' Hz' })) };
  }
  override getSystemSettings() {
    return this.block('config', false, (b) => ({
      disableWinKey: !!(b[6]! & 1),
      disableAltTab: !!(b[6]! & 2),
      disableAltF4: !!(b[6]! & 4),
      pollingRateHz: rates[integer((b[4]! & 15) - 1, 3)]!,
    }));
  }
  override setSystemSettings(settings: SystemSettings) {
    return this.block('config', true, (b) => {
      if (settings.pollingRateHz !== undefined)
        b[4] = (b[4]! & 240) | (1 + integer(rates.indexOf(settings.pollingRateHz), 3));
      [settings.disableWinKey, settings.disableAltTab, settings.disableAltF4].forEach((v, i) => {
        if (v === undefined) return;
        check(typeof v === 'boolean');
        b[6] = (b[6]! & ~(1 << i)) | (Number(v) << i);
      });
    });
  }
  override async getPollingRate() {
    return (await this.getSystemSettings()).pollingRateHz;
  }
  override setPollingRate(pollingRateHz: number) {
    return this.setSystemSettings({ pollingRateHz });
  }
  override getRgbEffects() {
    return catalog();
  }
  override getRgbConfig() {
    return this.block('config', false, lights);
  }
  override setRgbConfig(c: RgbConfig) {
    return this.block('config', true, (b) => {
      lights(b, c);
    });
  }
  override getPerKeyRgb(): Promise<PerKeyRgb> {
    return this.block('colors', false, (b) =>
      Object.fromEntries(this.slots.map((i) => [i, rgb(b, i * 3)])),
    );
  }
  override setPerKeyRgb(colors: PerKeyRgb) {
    return this.block('colors', true, (b) => {
      for (const [k, c] of Object.entries(colors)) {
        check(this.slots.includes(+k));
        b.set(channels(c), 3 * Number(k));
      }
    });
  }

  readonly socdPairs = true;
  getSocdPairs() {
    return this.use('hold', async (s, p) =>
      pairs(this.shape, await s.read('map', 4 * p), await s.read('travel', p)),
    );
  }
  setSocdPair(a: number, b: number, rule: Rule | 'off' | 'snap') {
    return this.use('hold', (s, p) => pair(s, p, this.shape, a, b, rule));
  }

  getActuations() {
    return this.block('travel', false, (b) =>
      Array.from({ length: 128 }, (_, i): Point =>
        this.slots.includes(i)
          ? sensor(b, i).point
          : { locked: true, actuationPoint: 0, rtDown: 0, rtUp: 0, continuous: false },
      ),
    );
  }
  setActuations(points: Record<number, Point>) {
    return this.block('travel', true, (b) => {
      for (const [k, v] of Object.entries(points)) {
        if (v.locked && !this.slots.includes(+k)) continue;
        check(this.slots.includes(+k));
        sensor(b, +k).change(v);
      }
    });
  }
  getKeyTravel(slot: number) {
    return this.block('travel', false, (b) => {
      check(this.slots.includes(slot));
      return sensor(b, slot).exact();
    });
  }
  setKeyTravel(slot: number, update: Parameters<ReturnType<typeof sensor>['adjust']>[0]) {
    return this.block('travel', true, (b) => {
      check(this.slots.includes(slot));
      sensor(b, slot).adjust(update);
    });
  }
  getGlobalDb() {
    return this.block('travel', false, (b) => {
      const values = this.slots.map((i) => sensor(b, i));
      const median = (field: 'globalTouchTravelMm' | 'pressDeadMm' | 'releaseDeadMm') =>
        values.map((v) => v[field]).sort((a, c) => a - c)[Math.floor(values.length / 2)]!;
      return {
        globalTouchTravelMm: median('globalTouchTravelMm'),
        pressDeadMm: median('pressDeadMm'),
        releaseDeadMm: median('releaseDeadMm'),
      };
    });
  }
  setGlobalDb(db: { pressDeadMm: number; releaseDeadMm: number }) {
    return this.block('travel', true, (b) => {
      for (const i of this.slots) sensor(b, i).zones(db.pressDeadMm, db.releaseDeadMm);
    });
  }
}

function names(b: Uint8Array): (string | null)[] {
  const end = b.findIndex((x) => x === 255 || x === 0);
  if (end === 0) return [];
  let data: unknown;
  try {
    const json = end < 0 ? b : b.subarray(0, end);
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw new ProtocolError('Invalid profile names.');
  }
  check(Array.isArray(data) && data.every((x) => x === null || typeof x === 'string'));
  return data;
}
