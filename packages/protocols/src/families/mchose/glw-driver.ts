import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  TimeoutError,
  configurable,
  deepEqual,
  emptyCapabilities,
  feature,
  travelScale,
  encodes,
} from '@openkey/core';
import type {
  DeviceIdentity,
  DeviceInfo,
  KeyboardLayout,
  KeyAction,
  KeymapState,
  LayerId,
  PerKeyRgb,
} from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { check, integer } from './constants.js';
import { mode, profiles } from './driver.js';
import { glwSource as source, isJet } from './glw.js';
import type { GlwBoard } from './glw.js';
import { encode, plain, record, table } from './keys.js';
import { channels, rgb } from './lighting.js';
import { identify } from './models.js';
import { equal, MchoseSession } from './session.js';
import type { Point } from './travel.js';

type Area = 'map' | 'colors' | 'travel';

export class GlwDriver extends BaseKeyboardDriver {
  readonly protocolId = 'mchose';
  readonly transport = 'usb';
  private session?: MchoseSession;
  private shape!: KeyboardLayout;
  private version = '';
  private factory!: Uint8Array;
  private slots = new Set<number>();
  private ready = new Set<Area>();
  private snapshots = new Map<Area, number>();
  private observedMax?: number;
  private reason = '';
  private macMode = false;

  constructor(
    private identity: DeviceIdentity,
    private board: GlwBoard,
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
      this.version = info.version;
      // On reconnect, only explicit reads can replace the editor's old snapshots.
      const initial = !this.shape;
      this.shape = info.shape;
      this.factory = info.factory;
      this.slots = new Set(this.shape.keys.map((k) => k.slot));
      if (!this.slots.size) {
        this.reason = 'Read only. Factory keys do not match this layout.';
        return;
      }
      let p: number;
      try {
        p = await this.profile(s);
      } catch (error) {
        if (!(error instanceof TimeoutError || error instanceof ProtocolError)) throw error;
        this.reason = `Read only. Could not check the active profile. ${error.message}`;
        return;
      }
      for (const area of ['map', 'colors', 'travel'] as const) {
        try {
          const b = await s.read(area, area === 'map' ? p * 4 : p);
          if (area === 'travel') this.updateRange(b);
          if (area !== 'travel' || [...this.slots].some((i) => this.valid(b, i))) {
            this.ready.add(area);
            if (initial) this.snapshots.set(area, p);
          }
        } catch (error) {
          if (!(error instanceof TimeoutError)) throw error;
        }
      }
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  async disconnect() {
    const s = this.session;
    this.session = undefined;
    this.observedMax = undefined;
    this.ready.clear();
    this.snapshots.clear();
    this.reason = '';
    if (s) await s.io.close();
  }

  private get jetII() {
    return isJet(this.board) && this.identity.productName === 'Jet75-II';
  }

  private async profile(s: MchoseSession) {
    const p = profiles(await s.read('profiles')).active;
    for (const previous of this.snapshots.values()) {
      if (previous !== p) {
        this.snapshots.clear();
        break;
      }
    }
    // Four profiles were checked on hardware reporting Jet75-II.
    check(p < (this.jetII ? 4 : 3));
    const config = await s.read('config', p);
    mode(config, p);
    this.macMode = !!(config[1]! & 2);
    return p;
  }

  getLayout() {
    return this.shape;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.identity,
      model: 'MCHOSE ' + this.board.model,
      profileId: this.shape.id,
      protocol: { id: this.protocolId, name: 'MCHOSE' },
      transport: this.transport,
      firmware: { version: this.version, source, confidence: Evidence.OBSERVED },
      fields: this.reason
        ? [
            {
              key: 'access',
              label: 'Access',
              value: this.reason,
              confidence: Evidence.OBSERVED,
              source,
            },
          ]
        : [],
    };
  }

  getCapabilities() {
    const caps = emptyCapabilities();
    caps.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      note: this.reason,
      source,
    });
    for (const [area, id] of [
      ['map', 'keymap'],
      ['colors', 'perKeyRgb'],
      ['travel', 'actuation'],
      ['travel', 'rapidTrigger'],
    ] as const) {
      if (this.ready.has(area))
        caps[id] = configurable('device', true, Evidence.INFERRED, {
          source,
          safety: SafetyLevel.SAFE_PERSISTENT,
        });
      else if (this.reason) caps[id].blockedReason = this.reason;
    }
    return caps;
  }

  /** `whole`: this read shows the page everything of the area, so an edit may follow it. */
  private access<T>(
    area: Area,
    write: boolean,
    edit: (data: Uint8Array, p: number) => T,
    whole = true,
  ) {
    const s = this.session;
    check(s && this.ready.has(area), 'Feature unavailable.');
    return s.run(async () => {
      const p = await this.profile(s);
      if (write) check(this.snapshots.get(area) === p, 'Refresh this feature before saving.');
      check(
        !write || area !== 'map' || !this.macMode,
        'Switch the keyboard to Windows mode to change its keys.',
      );
      const index = area === 'map' ? 4 * p : p;
      const before = await s.read(area, index);
      const after = before.slice();
      if (area === 'travel') this.updateRange(before);
      const result = edit(after, p);
      if (write) await s.saveKeys(area, index, before, after, this.slots);
      else if (whole) this.snapshots.set(area, p);
      return result;
    });
  }

  override canAssign(action: KeyAction): boolean {
    return encodes(action, encode);
  }
  override getKeyActionKinds() {
    return ['default', 'keyboard'] as const;
  }

  private baseRecord(i: number, p: number) {
    const f = record(this.factory, i);
    return f[0] === 240 && f[1] === 255 && f[2] === 1 ? Uint8Array.of(240, 255, 4 * p + 1) : f;
  }

  override async getKeymap(layer: LayerId = 'base') {
    check(layer === 'base');
    return this.access('map', false, (b, p) => {
      const factory: Record<number, KeyAction> = {};
      const slots: Record<number, KeyAction> = {};
      for (const i of this.slots) {
        const f = this.baseRecord(i, p);
        const current = record(b, i);
        factory[i] = plain(f);
        slots[i] = equal(current, f) ? { kind: 'default' } : plain(current);
      }
      return { layer, slots, factory, provenance: 'device' } as const;
    });
  }

  override async setKeymap(state: KeymapState) {
    check(state.layer === 'base');
    await this.access('map', true, (b, p) => {
      for (const [key, action] of Object.entries(state.slots)) {
        const i = Number(key);
        check(this.slots.has(i));
        const current = record(b, i);
        const f = this.baseRecord(i, p);
        if (deepEqual(action, equal(current, f) ? { kind: 'default' } : plain(current))) continue;
        check(!table(current[0]!), 'Advanced binding is protected.');
        check(action.kind === 'default' || action.kind === 'keyboard');
        current.set(action.kind === 'default' ? f : encode(action));
      }
    });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return this.access('colors', false, (b) =>
      Object.fromEntries([...this.slots].map((i) => [i, rgb(b, i * 3)])),
    );
  }

  override async setPerKeyRgb(colors: PerKeyRgb) {
    await this.access('colors', true, (b) => {
      for (const [key, color] of Object.entries(colors)) {
        check(this.slots.has(+key));
        record(b, +key).set(channels(color));
      }
    });
  }

  private get fallbackMax() {
    return this.board.step === 0.02 ? 3.3 : 3.31;
  }

  private maximum(b: Uint8Array, i: number) {
    if (!this.jetII) return this.fallbackMax;
    const type = record(b, i, 8)[0]! & 15;
    if (type <= 7) return 3.41;
    return type === 8 ? 3.51 : this.fallbackMax;
  }

  private updateRange(b: Uint8Array) {
    let max: number = this.fallbackMax;
    for (const i of this.slots) {
      if (this.valid(b, i)) max = Math.max(max, this.maximum(b, i));
    }
    this.observedMax = max;
  }

  get travelMm() {
    // The normalized editor needs whole steps that round-trip through one byte.
    const limit = this.observedMax ?? this.fallbackMax;
    const max = Math.floor(limit * 50) / 50;
    return { min: 0.1, max, full: max, step: 0.02, rtMax: max };
  }

  private valid(b: Uint8Array, i: number) {
    const entry = record(b, i, 8);
    return entry[0]! >> 4 === 10 && (entry[1]! & 15) <= 2;
  }

  private distance(b: Uint8Array, i: number) {
    check(this.slots.has(i) && this.valid(b, i));
    const entry = record(b, i, 8);
    const steps = 1 + entry[2]! + ((entry[3]! & 1) << 8);
    return Math.round(steps * this.board.step * 100) / 100;
  }

  private adjust(b: Uint8Array, i: number, mm: number) {
    check(this.slots.has(i) && this.valid(b, i));
    const { min } = this.travelMm;
    const step = this.board.step;
    const max = this.maximum(b, i);
    const n = Math.round(mm / step);
    check(mm >= min && mm <= max && Math.abs(n * step - mm) < 1e-6);
    const entry = record(b, i, 8);
    entry[2] = (n - 1) & 255;
    entry[3] = (entry[3]! & 254) | ((n - 1) >> 8);
  }

  getKeyTravel(slot: number) {
    return this.access('travel', false, (b) => ({ actuationMm: this.distance(b, slot) }), false);
  }

  setKeyTravel(slot: number, update: { actuationMm: number }) {
    return this.access('travel', true, (b) => {
      check(Object.keys(update).every((key) => key === 'actuationMm'));
      this.adjust(b, slot, update.actuationMm);
    });
  }

  /**
   * Micrometres of one Rapid Trigger step, for the way down (4) and up (6). Boards of 0.01 mm say in
   * byte 3 when they count finer; what these bits mean on the 0.02 mm board is not known.
   */
  private unit(entry: Uint8Array, at: 4 | 6): number | undefined {
    const finer = (entry[3]! >> (at === 4 ? 3 : 1)) & 3;
    return this.board.step === 0.02 ? (finer ? undefined : 20) : [10, 5, 1][finer];
  }

  private rapidMm(entry: Uint8Array, at: 4 | 6) {
    return ((1 + entry[at]! + ((entry[at + 1]! & 1) << 8)) * this.unit(entry, at)!) / 1000;
  }

  private point(b: Uint8Array, i: number): Point {
    const locked = { rtDown: 0, rtUp: 0, continuous: false, locked: true, actuationPoint: 0 };
    if (!this.slots.has(i) || !this.valid(b, i)) return locked;
    const entry = record(b, i, 8);
    if (!this.unit(entry, 4) || !this.unit(entry, 6)) return locked;
    const range = this.travelMm;
    const scale = travelScale(range);
    const limit = Math.floor(this.maximum(b, i) / range.step + 1e-6);
    const shown = (mm: number, max: number) =>
      scale.fromStep(Math.max(1, Math.min(max, Math.round(mm / range.step))));
    const rapid = !!(entry[1]! & 15);
    return {
      actuationPoint: shown(this.distance(b, i), limit),
      rtDown: rapid ? shown(this.rapidMm(entry, 4), scale.rtMax) : 0,
      rtUp: rapid ? shown(this.rapidMm(entry, 6), scale.rtMax) : 0,
      // The editor has no switch for mode 2; it stays as it is until Rapid Trigger is switched off.
      continuous: false,
    };
  }

  getActuations() {
    return this.access('travel', false, (b) =>
      Array.from({ length: 128 }, (_, i) => this.point(b, i)),
    );
  }

  setActuations(points: Record<number, Point>) {
    return this.access('travel', true, (b) => {
      const scale = travelScale(this.travelMm);
      const mm = (v: number) => scale.mm(scale.toStep(integer(v)));
      for (const [key, point] of Object.entries(points)) {
        const i = Number(key);
        const old = this.point(b, i);
        if (deepEqual(old, point)) continue;
        check(!old.locked && !point.locked && !point.continuous);
        if (point.actuationPoint !== old.actuationPoint)
          this.adjust(b, i, mm(point.actuationPoint));
        const entry = record(b, i, 8);
        const rapid = point.rtDown || point.rtUp;
        entry[1] = (entry[1]! & 240) | (rapid ? entry[1]! & 15 || 1 : 0);
        if (!rapid) continue;
        for (const at of [4, 6] as const) {
          const field = at === 4 ? 'rtDown' : 'rtUp';
          const next = point[field] || rapid;
          if (next === old[field]) continue;
          const n = Math.round((mm(next) * 1000) / this.unit(entry, at)!);
          check(n >= 1 && n <= 512 && mm(next) <= this.travelMm.rtMax, 'Distance out of range.');
          entry[at] = (n - 1) & 255;
          entry[at + 1] = (entry[at + 1]! & 254) | ((n - 1) >> 8);
        }
      }
    });
  }
}
