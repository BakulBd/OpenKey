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
  layerIdAt,
  encodes,
} from '@openkey/core';
import type {
  DeviceInfo,
  EffectCatalog,
  KeyTravel,
  KeymapState,
  LayerId,
  RgbConfig,
  SystemSettings,
  TransportMode,
  KeyAction,
} from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { LoggingTransport } from '@openkey/hid';
import type { DriverOptions } from '../../registry.js';
import { AE64_EFFECTS, LEVEL, COLS, HZ, ROWS, SOURCE, WUQUE_PROTOCOL_ID } from './constants.js';
import { matrix, width } from './models.js';
import type { WuqueModel } from './models.js';
import { action, basic, distances, encode, pair, specials, word } from './codec.js';
import type { Distances } from './codec.js';
import { check, WuqueSession } from './session.js';
import { adjust, editTravel, limit, point, scaleFor } from './travel.js';
import type { Ae64, Point } from './travel.js';

async function optional<T>(read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof TimeoutError) return undefined;
    throw error;
  }
}

export class WuqueDriver extends BaseKeyboardDriver {
  readonly protocolId = WUQUE_PROTOCOL_ID;
  readonly transport: TransportMode;
  private link?: WuqueSession;
  private layout: ReturnType<typeof matrix>;
  private rates: number[] = [];
  private effect?: number;
  private switches = false;
  travelMm?: KeyTravel;
  private ae64: Ae64 | null = null;
  private minimum: number | undefined;
  private advanced = false;
  private capacity = 0;
  private slots = 0;
  private firmware: string | null = null;
  private pending = Promise.resolve();

  constructor(
    private group: HidDeviceGroup,
    private iface: HidInterfaceInfo,
    private model: WuqueModel,
    private options: DriverOptions,
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = matrix(model, []);
  }

  private get s() {
    if (!this.link || !this.firmware) throw new ProtocolError('Connect first.');
    return this.link;
  }

  private write(work: () => Promise<void>) {
    const task = this.pending.then(() => {
      if (!this.model.board) throw new ProtocolError('Unknown board number.');
      if (!this.options.allowExperimental) throw new ProtocolError('Enable experimental writes.');
      return work();
    });
    this.pending = task.catch(() => undefined);
    return task;
  }

  async connect() {
    if (this.link) throw new ProtocolError('Already connected.');
    const raw = await this.group.openInterface(this.iface);
    const log = new LoggingTransport(raw, this.options.log);
    const s = new WuqueSession(log, undefined, this.model, raw);
    this.link = s;
    try {
      const { rgb, firmware } = await s.identify();
      await this.discover(s, rgb);
      this.firmware = firmware;
    } catch (error) {
      await this.disconnect().catch(() => undefined);
      throw error;
    }
  }

  private async discover(s: WuqueSession, rgb: number) {
    if (this.model.ae64) {
      for (let row = 1; row < ROWS; row++) {
        const style = await optional(() => s.ask(3, 5, row));
        if (!style) break;
        for (let col = 0; 4 + 2 * col < style.length; col++) {
          if (!!(style[3 + 2 * col]! & 15) !== !!width(row, col))
            throw new ProtocolError('Unexpected AE64 sensor layout.');
        }
      }
    }
    const codes = await optional(() => this.rows(s, 0));
    this.layout = matrix(this.model, codes ?? []);
    if (codes && !this.layout.keys.length) throw new ProtocolError('Empty key matrix.');
    const first = this.layout.keys[0];
    const sample = first && (await optional(() => s.ask(4, 1, ...this.place(first.slot))));
    this.switches = !!sample;
    const range = sample && limit(sample, this.model.ae64);
    this.minimum = this.switches ? (await optional(() => s.ask(2, 12, 0)))?.[3] : undefined;
    if (range) this.travelMm = scaleFor(range, this.minimum);
    else delete this.travelMm;
    if (this.model.ae64) {
      const version = await optional(() => s.ask(1, 1));
      const [major = 0, minor = 0] = version?.slice(2, 4) ?? [];
      this.ae64 = { choosesEnd: major > 1 || (major === 1 && minor >= 3) };
    }
    this.advanced = !!first && !!(await optional(() => s.ask(6, 1, ...this.place(first.slot), 0)));
    const list = this.model.ae64 ? undefined : await optional(() => s.ask(2, 5, 0));
    this.rates =
      list && list[3]! <= HZ.length
        ? [...list.slice(4, 4 + list[3]!)].filter((i) => i < HZ.length)
        : [];
    if (
      this.rates.length &&
      !this.rates.includes((await optional(() => s.ask(2, 5, 1)))?.[3] ?? -1)
    )
      this.rates = [];
    const light = rgb && (await optional(() => s.ask(5, 1, 0, 0)));
    if (light) this.effect = light[5]!;
    else delete this.effect;
    const space = this.model.ae64 ? undefined : await optional(() => s.ask(2, 14, 0));
    this.capacity = space ? word(space, 4) : 0;
    this.slots = Math.min(16, space?.[3] ?? 0);
  }

  async disconnect() {
    this.firmware = null;
    const link = this.link;
    delete this.link;
    await link?.transport.close();
  }

  getLayout() {
    return this.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.group.identity,
      model: this.model.model,
      profileId: this.layout.id,
      protocol: { id: this.protocolId, name: 'Wuque Studio' },
      transport: this.transport,
      firmware: { version: this.firmware, source: SOURCE, confidence: Evidence.OBSERVED },
      battery: null,
      fields: this.slots
        ? [
            {
              key: 'macroSpace',
              label: 'Macro storage',
              value: this.slots + ' slots, ' + this.capacity + ' events',
              source: SOURCE,
              confidence: Evidence.OBSERVED,
            },
          ]
        : [],
    };
  }

  getCapabilities() {
    const c = emptyCapabilities();
    const edit = (note: string) => {
      if (!this.model.board) {
        return feature(FeatureStatus.READ_ONLY, {
          read: 'device',
          confidence: Evidence.INFERRED,
          source: SOURCE,
          note,
        });
      }
      return configurable('device', true, Evidence.INFERRED, {
        source: SOURCE,
        safety: SafetyLevel.SAFE_PERSISTENT,
        note,
      });
    };
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
    });
    if (this.layout.keys.length) c.keymap = c.fnLayer = edit('Four layers in matrix order.');
    if (this.travelMm && this.minimum !== undefined) {
      c.actuation = edit('Per-key distances and dead zones in millimetres.');
      c.rapidTrigger = edit(
        this.model.ae64
          ? 'On or off and both distances for each key.'
          : 'Sensitivity only. Trigger mode stays unchanged.',
      );
    }
    if (this.rates.length) c.pollingRate = edit('Only rates reported by this keyboard.');
    if (this.effect !== undefined)
      c.rgb = edit(
        this.model.ae64
          ? 'Effect, brightness and speed. The colours stay as they are.'
          : 'Brightness and speed of the current effect.',
      );
    return c;
  }

  private place(slot: number) {
    if (!this.layout.keys.some((k) => k.slot === slot)) throw new ProtocolError('No key here.');
    return [Math.floor(slot / COLS), slot % COLS];
  }

  private async rows(s: WuqueSession, layer: number) {
    const first = this.model.ae64 ? 1 : 0;
    const codes = Array<number>(first * COLS).fill(0);
    for (let row = first; row < ROWS; row++) {
      const b = await s.ask(3, 1, layer, row);
      if (b.slice(4 + 2 * COLS).some(Boolean)) throw new ProtocolError('Unexpected matrix width.');
      for (let col = 0; col < COLS; col++) codes.push(word(b, 4 + 2 * col));
    }
    return codes;
  }

  override getLayerIds() {
    return Array.from({ length: 4 }, (_, i) => layerIdAt(i));
  }
  override canAssign(action: KeyAction): boolean {
    return encodes(action, encode);
  }
  override getKeyActionKinds() {
    return ['keyboard', 'mouse', 'consumer', 'special'] as const;
  }
  override getSpecialActions() {
    return specials;
  }

  private layer(id: LayerId) {
    const n = this.getLayerIds().indexOf(id);
    if (n < 0) throw new ProtocolError('Invalid layer.');
    return n;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const codes = await this.rows(this.s, this.layer(layer));
    const slots = Object.fromEntries(
      this.layout.keys.map(({ slot }) => [slot, action(codes[slot]!)]),
    );
    return { layer, slots, provenance: 'device' };
  }

  override async setKeymap(state: KeymapState) {
    const n = this.layer(state.layer);
    return this.write(async () => {
      const current = await this.rows(this.s, n);
      const edits = [];
      for (const [key, a] of Object.entries(state.slots)) {
        const slot = Number(key);
        const where = [n, ...this.place(slot)];
        const old = current[slot]!;
        if (a.kind === 'raw' && action(old).kind === 'raw' && a.bytes.join() === pair(old).join())
          continue;
        const code = encode(a);
        if (code !== old) edits.push({ where, code });
      }
      if (!edits.length) return;
      for (const { where, code } of edits) {
        const ack = await this.s.ask(3, 4, ...where, ...pair(code));
        if (!this.model.ae64) check(word(ack, 5) === code);
      }
      await this.s.save(0x0304);
      for (const { where, code } of edits) {
        check(word(await this.s.ask(3, 3, ...where), 5) === code);
      }
    });
  }

  override async getFnLayers() {
    return Promise.all(
      this.getLayerIds()
        .slice(1)
        .map((id) => this.getKeymap(id)),
    );
  }

  override async setFnLayers(layers: KeymapState[]) {
    for (const layer of layers) await this.setKeymap(layer);
  }

  override getSettingsSchema() {
    return { pollingRateHz: this.rates.map((i) => ({ value: HZ[i]!, label: HZ[i] + ' Hz' })) };
  }

  override async getPollingRate() {
    if (!this.rates.length) return super.getPollingRate();
    const i = (await this.s.ask(2, 5, 1))[3]!;
    if (!this.rates.includes(i)) throw new ProtocolError('Unknown polling rate.');
    return HZ[i]!;
  }

  override async setPollingRate(hz: number) {
    const i = HZ.indexOf(hz);
    if (!this.rates.includes(i)) throw new ProtocolError('Rate unavailable.');
    return this.write(async () => {
      await this.s.ask(2, 5, 2, i);
      check((await this.getPollingRate()) === hz);
    });
  }

  override async getSystemSettings() {
    return { pollingRateHz: await this.getPollingRate() };
  }
  override async setSystemSettings(settings: SystemSettings) {
    if (settings.pollingRateHz !== undefined) await this.setPollingRate(settings.pollingRateHz);
  }

  async getTravel(slot: number) {
    const b = await this.s.ask(4, 1, ...this.place(slot));
    return { mode: b[4]!, mm: distances(b) };
  }

  private changeTravel(
    slots: number[],
    patch: (b: Uint8Array, i: number) => { changes: Partial<Distances>; mode?: number },
  ) {
    return this.write(async () => {
      if (!this.switches) throw new ProtocolError('Switch settings unavailable.');
      const records = [];
      for (const slot of slots) {
        const b = await this.s.ask(4, 1, ...this.place(slot));
        const { changes, mode } = patch(b, slot);
        if (editTravel(b, changes, this.minimum, this.model.ae64, mode)) records.push(b);
      }
      await this.s.replace(records);
    });
  }

  setTravel(slot: number, mm: Partial<Distances>) {
    return this.changeTravel([slot], () => ({ changes: mm }));
  }

  private scale() {
    if (!this.travelMm || this.minimum === undefined)
      throw new ProtocolError('Switch scale unavailable.');
    return this.travelMm;
  }

  get continuousRt(): boolean {
    return !!this.ae64?.choosesEnd;
  }
  /** What the mode byte of the other keyboards means is not known, so Rapid Trigger stays as it is. */
  get rtFixed(): boolean {
    return !this.model.ae64;
  }

  async getActuations() {
    const scale = this.scale();
    const points = Array.from({ length: ROWS * COLS }, (): Point => ({
      locked: true,
      actuationPoint: 0,
      rtDown: 0,
      rtUp: 0,
      continuous: false,
    }));
    for (const { slot } of this.layout.keys) {
      const b = await this.s.ask(4, 1, ...this.place(slot));
      points[slot] = point(b, scale, this.ae64);
    }
    return points;
  }

  async setActuations(changes: Record<number, Point>) {
    const scale = this.scale();
    const slots = Object.keys(changes)
      .map(Number)
      .filter((i) => !changes[i]?.locked || this.layout.keys.some((k) => k.slot === i));
    return this.changeTravel(slots, (b, i) => adjust(b, scale, this.ae64, changes[i]!));
  }

  async getGlobalDb() {
    if (!this.switches) throw new ProtocolError('Switch settings unavailable.');
    const values: Distances[] = [];
    for (const { slot } of this.layout.keys) values.push((await this.getTravel(slot)).mm);
    const median = (key: keyof Distances) => {
      const sorted = values.map((v) => v[key]);
      sorted.sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)]!;
    };
    return {
      globalTouchTravelMm: median('press'),
      pressDeadMm: median('pressDead'),
      releaseDeadMm: median('releaseDead'),
    };
  }

  setGlobalDb(db: { pressDeadMm: number; releaseDeadMm: number; globalTouchTravelMm?: number }) {
    return this.changeTravel(
      this.layout.keys.map((k) => k.slot),
      () => ({ changes: { pressDead: db.pressDeadMm, releaseDead: db.releaseDeadMm } }),
    );
  }

  override getRgbEffects(): EffectCatalog {
    const names = new Map(this.model.ae64 ? AE64_EFFECTS : []);
    if (this.effect !== undefined && !names.has(this.effect))
      names.set(this.effect, this.model.ae64 ? 'Effect ' + (this.effect + 1) : 'Current effect');
    return {
      brightness: LEVEL,
      speed: LEVEL,
      effects: [...names].map(([id, name]) => ({
        id,
        name,
        controls: { color: false, colorful: false, brightness: true, speed: true, direction: [] },
      })),
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    if (this.effect === undefined) return super.getRgbConfig();
    const r = await this.s.ask(5, 1, 0, 0);
    this.effect = r[5]!;
    return {
      effect: r[5]!,
      brightness: r[6]!,
      speed: r[7]!,
      color: { r: 0, g: 0, b: 0 },
      colorful: false,
      direction: 'left',
    };
  }

  override setRgbConfig(config: RgbConfig) {
    return this.write(async () => {
      if (this.effect === undefined) throw new ProtocolError('Lighting unavailable.');
      const r = await this.s.ask(5, 1, 0, 0);
      const known = r[5] === config.effect || (this.model.ae64 && AE64_EFFECTS.has(config.effect));
      const valid = [config.brightness, config.speed].every(
        (v) => Number.isInteger(v) && v >= LEVEL.min && v <= LEVEL.max,
      );
      if (!known || !valid) throw new ProtocolError('Invalid lighting change.');
      r.set([config.effect, config.brightness, config.speed], 5);
      await this.s.replace([r]);
      this.effect = r[5]!;
    });
  }

  async getMacroRecord(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= this.slots)
      throw new ProtocolError('Invalid macro.');
    const h = await this.s.ask(7, 1, index);
    const count = h[3] === 1 ? word(h, 4) : 0;
    if (count > this.capacity || count > 256 * 15) throw new ProtocolError('Invalid macro length.');
    const events = [];
    for (let i = 0; i < count; i += 15) {
      const b = await this.s.ask(7, 3, index, i / 15);
      for (let j = 0; j < Math.min(15, count - i); j++) {
        const ticks = word(b, 6 + j * 4);
        events.push({ code: word(b, 4 + j * 4), flag: ticks >>> 15, delay: ticks & 32767 });
      }
    }
    return { valid: h[3] === 1, repeats: word(h, 6), mode: h[8], events };
  }

  async getAdvanced(slot: number) {
    const b = await this.s.ask(6, 1, ...this.place(slot), 0);
    const mode = b[4]!;
    const size = [5, 21, 17, 11, 9, 11, 14, 13][mode];
    if (!size) throw new ProtocolError('Unknown advanced key.');
    return { mode, data: [...b.slice(5, size)] };
  }

  // Parameters follow the usages. Modes 1 and 2 carry points and bands or bands alone.
  // Modes 3 and 4 carry one little-endian timing word.
  setAdvanced(slot: number, mode: number, usages: number[], parameters: number[]) {
    return this.write(async () => {
      const where = this.place(slot);
      if (
        !this.advanced ||
        ![0, 1, 2, 3, 4].includes(mode) ||
        usages.length !== (mode ? 5 - mode : 0) ||
        !usages.every(basic)
      )
        throw new ProtocolError('Unsupported advanced key.');
      const old = await this.getAdvanced(slot);
      if (old.mode && old.mode !== mode && (mode || old.mode >= 6))
        throw new ProtocolError('Key already assigned.');
      const data = [...usages.flatMap(pair), ...parameters];
      await this.s.ask(6, 2, ...where, mode, ...data);
      await this.s.save(0x0602);
      const after = await this.getAdvanced(slot);
      check(after.mode === mode && data.every((v, i) => after.data[i] === v));
    });
  }
}
