import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  TimeoutError,
  clamp,
  configurable,
  deepEqual,
  emptyCapabilities,
  feature,
  layerIdAt,
  layerIndex,
  travelScale,
  usageName,
  usedRgbFields,
  validateMacro,
  encodes,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  Direction,
  EffectCatalog,
  KeyAction,
  KeyActionKind,
  KeyTravel,
  KeyboardLayout,
  KeymapState,
  LayerId,
  LightZone,
  LightZoneChange,
  Macro,
  MacroLimits,
  MacroPlayMode,
  PerKeyRgb,
  Rgb,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { LoggingTransport } from '@openkey/hid';
import type { DriverOptions } from '../../registry.js';
import {
  COLORS_PER_PACKET,
  COLS,
  EFFECTS_MAX,
  EFFECT_NAMES,
  EFFECT_OFF,
  HZ,
  LAYERS,
  LEVEL,
  LightTable,
  MAIN_AREA,
  Op,
  PALETTE_COLORS,
  RAINBOW,
  ROWS,
  SIDE_AREA,
  SIDE_MODES,
  XSYD_PROTOCOL_ID,
  XSYD_SOURCE,
} from './constants.js';
import {
  KeyCode,
  RecordType,
  SPECIAL_ACTIONS,
  decodeEntry,
  encodeAction,
  isKey,
  isRecord,
  macroOf,
  pairDelay,
  pairMode,
  pairRecords,
  parseRecord,
  partnerOf,
  playOf,
  sameEntry,
} from './keys.js';
import type { Entry, MacroPlay, PairMode } from './keys.js';
import { STEPS_PER_PACKET, STEP_BYTES, decodeSteps, encodeSteps, macroLimits } from './macros.js';
import type { MacroStorage } from './macros.js';
import { AK680_V3, modelName, shapeOf, xsydLayout } from './models.js';
import type { Shape } from './models.js';
import { XsydSession, bytes16, isSideEffect, u16 } from './session.js';
import type { XsydInfo } from './session.js';

/** In OpenKey's 0–255 distances. */
export interface XsydActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
  /** No key at this place of the matrix. */
  locked?: true;
}

/** Where a key's switch settings are in the answer; distances are thousandths of a millimetre. */
const At = {
  MODE: 4,
  PRESS: 5,
  RELEASE: 7,
  RAPID_START: 9,
  RAPID_PRESS: 11,
  RAPID_RELEASE: 13,
  TOP_DEAD: 15,
  BOTTOM_DEAD: 17,
  /** Writing anything but 0 here starts a calibration. */
  CALIBRATE: 20,
  /** How far the switch goes; 0 when the keyboard does not know its switches. */
  FULL: 23,
  END: 27,
} as const;
const SwitchMode = { NORMAL: 0, RAPID: 1 } as const;
const FULL_MM = 3.4;
const STEP_MM = 0.02;
/** The maker's app sets the AK680 V3 this finely, says an owner (issue #32). */
const FINE_STEP_MM = 0.01;

/** A key's own code, and what it does: that code or the record before it. */
interface Key {
  code: number;
  now: Entry;
}
interface Color extends Rgb {
  /** A fourth byte the keyboard keeps for each colour. */
  extra: number;
}
/** Which ways an effect can run: the keyboard's 0 first, then its 1. */
const WAYS: Record<number, [Direction, Direction]> = {
  1: ['left', 'right'],
  2: ['up', 'down'],
  4: ['clockwise', 'anticlockwise'],
};
const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const slotAt = (row: number, col: number): number => row * COLS + col;

const SIDE_LIGHT = 'side';
function checkSide({ id, on, colorful, mode, brightness, speed, color }: LightZoneChange): void {
  if (id !== SIDE_LIGHT) throw new ProtocolError(`This keyboard has no light called ${id}.`);
  const upTo = (max: number, ...all: (number | undefined)[]) =>
    all.every((v) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= max));
  if (
    ![on, colorful].every((v) => v === undefined || typeof v === 'boolean') ||
    !upTo(SIDE_MODES - 1, mode) ||
    !upTo(LEVEL.max, brightness, speed) ||
    !color ||
    ![color.r, color.g, color.b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
  )
    throw new ProtocolError('Invalid side light settings.');
}

export class XsydDriver extends BaseKeyboardDriver {
  readonly protocolId = XSYD_PROTOCOL_ID;
  readonly transport: TransportMode;
  private layout: KeyboardLayout;
  private session: XsydSession | null = null;
  private info: XsydInfo | null = null;
  private mac = false;
  private profile: [now: number, count: number] | null = null;
  private rates: number[] = [];
  private storage: MacroStorage | null = null;
  private effects = 0;
  private keyColors = false;
  private side = false;
  private records = false;
  private switches = false;
  /** How many lights are below Space. */
  private spaceLights = 1;
  /** Factory codes by layer, for Windows and Mac; null where the keyboard does not tell. */
  private readonly factoryRows = new Map<number, number[] | null>();
  /** Duck-typed: what the switches accept, for the actuation editor. */
  travelMm: KeyTravel = { full: FULL_MM, min: 0.1, max: FULL_MM, step: STEP_MM };

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly opts: Pick<DriverOptions, 'log'> & { store: StateStore; timeoutMs?: number },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = xsydLayout(this.layoutId, modelName(group.identity), null, []);
  }

  private get layoutId(): string {
    const { vendorId, productId } = this.group.identity;
    return `xsyd-${[vendorId, productId].map((n) => n.toString(16).padStart(4, '0')).join('-')}`;
  }
  private s(): XsydSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  async connect(): Promise<void> {
    const raw = await this.group.openInterface(this.iface);
    const { timeoutMs } = this.opts;
    const s = new XsydSession(new LoggingTransport(raw, this.opts.log), {
      quiet: raw,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
    this.session = s;
    this.side = false;
    this.info = await s.identify();
    // Firmware that does not know one of these questions says so or stays silent: that part is left out.
    const ask = async <T>(work: () => Promise<T>): Promise<T | null> => {
      try {
        return await work();
      } catch (e) {
        if (e instanceof TimeoutError) return null;
        throw e;
      }
    };
    const byte = (op: number, ...args: number[]) =>
      ask(async () => (await s.request(op, args))[3]!);
    this.mac = (await byte(Op.SYSTEM, 1)) === 1;
    await this.readLayout(ask);
    const first = this.placeOf(this.slots[0]!);
    this.records = (await ask(() => s.request(Op.RECORD, [...first, 0]))) !== null;
    this.switches = (await ask(() => this.readTravel())) !== null;
    const [profile, profiles] = [await byte(Op.PROFILE, 1), await byte(Op.PROFILE, 0)];
    this.profile = profile === null || !profiles ? null : [profile, profiles];
    this.rates = (await ask(() => this.readRates())) ?? [];
    this.storage = await ask(async () => {
      const r = await s.request(Op.MACRO_SPACE, [0]);
      return { slots: Math.min(r[3]!, 16), steps: u16(r, 4) };
    });
    if (!this.storage?.slots || !this.storage.steps) this.storage = null;
    if (!this.info.rgb) return;
    const areas = await ask(() => s.lightAreas(this.group.identity));
    if (await ask(() => this.light()))
      this.effects = clamp(areas?.mainModes || EFFECT_NAMES.length, 1, EFFECTS_MAX);
    this.keyColors = (await ask(() => s.request(Op.KEY_COLORS, [MAIN_AREA, 0]))) !== null;
    this.spaceLights = [1, 3, 5][(await byte(Op.SPACE_LIGHTS, 0)) ?? 0] ?? 1;
    if (!areas?.side) return;
    // A side light that answers something else stays closed; the rest of the keyboard works.
    const side = await ask(() => this.readSide()).catch((e: unknown) => {
      if (e instanceof ProtocolError) return null;
      throw e;
    });
    this.side = side !== null;
    if (!this.side) s.disableSide();
  }

  private async readLayout(ask: <T>(work: () => Promise<T>) => Promise<T | null>): Promise<void> {
    const s = this.s();
    const shapes = await ask(async () => {
      const out: Shape[] = [];
      for (let row = 0; row < ROWS; row++) {
        const r = await s.request(Op.SHAPE, [row]);
        for (let col = 0; col < COLS; col++) out.push(shapeOf(u16(r, 3 + col * 2)));
      }
      return out.some((k) => k.size) ? out : null;
    });
    const codes = (await this.factory(0)) ?? (await this.rows(Op.KEY_ROW, 0));
    const layout = xsydLayout(this.layoutId, modelName(this.group.identity), shapes, codes);
    if (!layout.keys.length) throw new ProtocolError('The keyboard did not say which keys it has.');
    this.layout = layout;
  }

  private async readRates(): Promise<number[]> {
    const r = await this.s().request(Op.POLLING, [0]);
    const list = [...new Set(r.subarray(4, 4 + r[3]!))].filter((n) => n < HZ.length);
    const now = (await this.s().request(Op.POLLING, [1]))[3]!;
    return list.includes(now) ? list : [];
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }
  private get slots(): number[] {
    return this.layout.keys.map((k) => k.slot);
  }
  private placeOf(slot: number): [row: number, col: number] {
    if (!this.slots.includes(slot)) throw new ProtocolError(`This keyboard has no key ${slot}.`);
    return [Math.floor(slot / COLS), slot % COLS];
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const field = (key: string, label: string, value: string) => ({
      key,
      label,
      value,
      confidence: Evidence.OBSERVED,
      source: 'answer of the keyboard',
    });
    return {
      model: this.layout.name,
      profileId: this.layout.id,
      identity: this.group.identity,
      firmware: {
        version: this.info?.firmware ?? null,
        source: 'answer to 01 02',
        confidence: this.info ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'XSYD Hub' },
      battery: null,
      fields: [
        ...(this.profile
          ? [field('profile', 'Active profile', `${this.profile[0] + 1} of ${this.profile[1]}`)]
          : []),
        field('system', 'Keys arranged for', this.mac ? 'Mac' : 'Windows'),
        ...(this.info ? [field('board', 'Board number', this.info.board)] : []),
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const source = XSYD_SOURCE;
    const write = (extra: Parameters<typeof configurable>[3] = {}) =>
      configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source,
        ...extra,
      });
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source,
    });
    c.keymap = write({
      note: 'Every changed key is read back. Changes apply to the active profile, and to Windows or Mac, whichever the keyboard is set to.',
    });
    c.fnLayer = write({ value: `${LAYERS - 1} more layers` });
    if (this.storage)
      c.macros = write({
        note: `${this.storage.slots} macros that share room for ${this.storage.steps} key presses and releases. How a macro repeats belongs to the macro, so all its keys play it the same way.`,
      });
    if (this.effects) c.rgb = write();
    if (this.keyColors)
      c.perKeyRgb = write({
        note: 'These colours lie on top of the lighting effect; a black key shows the effect.',
      });
    if (this.side)
      c.lightZones = write({
        note: 'The side light has its own switch, effect, brightness, speed and colours. Everything is read back after a change.',
      });
    if (this.rates.length)
      c.pollingRate = write({
        value: `${HZ[Math.max(...this.rates)]}–${HZ[Math.min(...this.rates)]} Hz`,
        note: 'The keyboard may disconnect for a moment after a change. Connect it again then.',
      });
    if (this.switches) {
      c.actuation = write({
        note: `For every key, ${this.travelMm.min}–${this.travelMm.max} mm.`,
      });
      c.rapidTrigger = write({ note: 'For every key, with its own press and release distance.' });
    }
    if (this.records) {
      c.dks = write();
      c.socd = write();
      c.advancedKeys = write({
        note: 'Dynamic keystroke, tap or hold, on/off keys and key pairs.',
      });
    }
    if (this.profile)
      c.profiles = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        value: `${this.profile[1]} (put “Profile 1” to “Profile 4” on keys to switch)`,
        source,
      });
    return c;
  }

  // ── Keys ────────────────────────────────────────────────────────────────────────────────────────

  override getLayerIds(): readonly LayerId[] {
    return Array.from({ length: LAYERS }, (_, n) => layerIdAt(n));
  }
  override getLayerLabel(layer: LayerId): string | undefined {
    const n = layerIndex(layer);
    return n ? `Fn ${n}` : undefined;
  }
  override canAssign(action: KeyAction, layer: LayerId = 'base'): boolean {
    return encodes(action, (a) => encodeAction(a, layerIndex(layer), { macros: 0, dynamicMm: 0 }));
  }
  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    const all: KeyActionKind[] = ['disabled', 'keyboard', 'consumer', 'mouse', 'special'];
    if (this.factoryRows.get(0)) all.unshift('default');
    if (this.storage) all.push('macro');
    if (layer === 'base' && this.records) all.push('tap-hold', 'key-toggle', 'dynamic');
    return all;
  }
  override getSpecialActions(): readonly { code: number; label: string }[] {
    return SPECIAL_ACTIONS;
  }
  get dynamicKeyMm(): number {
    return this.travelMm.max;
  }

  private async rows(op: number, layer: number): Promise<number[]> {
    const out: number[] = [];
    for (let row = 0; row < ROWS; row++) {
      const r = await this.s().request(op, [layer, row]);
      for (let col = 0; col < COLS; col++) out.push(u16(r, 4 + col * 2));
    }
    return out;
  }

  /** What the keys of a layer do from the factory, or null when the keyboard does not tell. */
  private async factory(layer: number): Promise<number[] | null> {
    const known = this.factoryRows.get(layer);
    if (known !== undefined) return known;
    const rows = await this.rows(Op.FACTORY_ROW, (this.mac ? 0x10 : 0) | layer).catch((e) => {
      if (e instanceof TimeoutError) return null;
      throw e;
    });
    this.factoryRows.set(layer, rows?.some(Boolean) || layer ? rows : null);
    return this.factoryRows.get(layer)!;
  }

  private async readRecord(slot: number): Promise<Entry | null> {
    if (!this.records) return null;
    const r = await this.s().request(Op.RECORD, [...this.placeOf(slot), 0]);
    return parseRecord(r.subarray(4));
  }

  /** The keys of a layer; `only` limits the records read, which take one question for each key. */
  private async keys(layer: number, only = this.slots): Promise<Map<number, Key>> {
    const codes = await this.rows(Op.KEY_ROW, layer);
    const out = new Map(codes.map((code, slot): [number, Key] => [slot, { code, now: { code } }]));
    if (layer === 0)
      for (const slot of only) {
        const now = await this.readRecord(slot);
        if (now) out.get(slot)!.now = now;
      }
    return out;
  }

  private async plays(entries: Iterable<Entry>): Promise<MacroPlay[]> {
    const used = new Set(
      [...entries].flatMap((e) => (isRecord(e) ? [] : [macroOf(e.code)])).filter((n) => n !== null),
    );
    const out: MacroPlay[] = [];
    for (const n of used)
      if (this.storage && n < this.storage.slots) out[n] = (await this.macroInfo(n)).play;
    return out;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const n = layerIndex(layer);
    const factory = await this.factory(n);
    const keys = await this.keys(n);
    const plays = await this.plays(this.slots.map((slot) => keys.get(slot)!.now));
    const state: KeymapState & { factory: Record<number, KeyAction> } = {
      layer,
      slots: {},
      factory: {},
      provenance: 'device',
    };
    for (const { slot, usage } of this.layout.keys) {
      const { now } = keys.get(slot)!;
      const own = factory && { code: factory[slot]! };
      state.slots[slot] =
        own && sameEntry(now, own) ? { kind: 'default' } : decodeEntry(now, plays);
      if (!own || (n && own.code <= KeyCode.BELOW)) continue;
      const action = decodeEntry(own);
      if (n || !(action.kind === 'keyboard' && action.usage === usage && !action.modifiers))
        state.factory[slot] = action;
    }
    return state;
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    await this.changeKeys(state);
  }
  override async getFnLayers(): Promise<KeymapState[]> {
    const out: KeymapState[] = [];
    for (const id of this.getLayerIds().slice(1)) out.push(await this.getKeymap(id));
    return out;
  }
  /** Nothing is sent before all layers are known to fit. */
  override async setFnLayers(layers: KeymapState[]): Promise<void> {
    const plans = [];
    for (const layer of layers) plans.push(await this.plan(layer));
    for (const [i, layer] of layers.entries()) await this.carryOut(layer, plans[i]!);
  }

  private async changeKeys(state: KeymapState): Promise<void> {
    await this.carryOut(state, await this.plan(state));
  }

  /** What each key named in `state` becomes. A key that cannot be stored stops everything here. */
  private async plan(state: KeymapState): Promise<{
    wanted: Map<number, Entry>;
    plays: Map<number, MacroPlay>;
  }> {
    const layer = layerIndex(state.layer);
    if (layer >= LAYERS) throw new ProtocolError('This keyboard has no such layer.');
    const factory = await this.factory(layer);
    const limits = { macros: this.storage?.slots ?? 0, dynamicMm: this.dynamicKeyMm };
    const plays = new Map<number, MacroPlay>();
    const wanted = new Map<number, Entry>();
    for (const [key, a] of Object.entries(state.slots)) {
      const slot = Number(key);
      this.placeOf(slot);
      if (a.kind === 'default') {
        if (!factory)
          throw new ProtocolError('This keyboard does not say what its keys do from the factory.');
        wanted.set(slot, { code: factory[slot]! });
        continue;
      }
      const entry = await this.unlessKept(a, layer, slot, limits);
      if (isRecord(entry) && !this.records)
        throw new ProtocolError('This keyboard has no advanced key functions.');
      if (a.kind === 'macro') {
        const play = playOf(a);
        if (!deepEqual(plays.get(a.index) ?? play, play))
          throw new ProtocolError(
            `Macro ${a.index + 1} is on two keys that play it differently. This keyboard keeps one way for each macro.`,
          );
        plays.set(a.index, play);
      }
      wanted.set(slot, entry);
    }
    for (const [slot, entry] of wanted) {
      const other = partnerOf(entry);
      if (!other) continue;
      const at = slotAt(...other);
      const back = this.slots.includes(at) && (wanted.get(at) ?? (await this.readRecord(at)));
      const home = back && partnerOf(back);
      if (!home || slotAt(...home) !== slot)
        throw new ProtocolError('A key pair belongs to its two keys and cannot be copied.');
    }
    return { wanted, plays };
  }

  /** A key OpenKey cannot write may be sent back as it is, for example by an undo of another key. */
  private async unlessKept(
    a: KeyAction,
    layer: number,
    slot: number,
    limits: { macros: number; dynamicMm: number },
  ): Promise<Entry> {
    if (a.kind === 'raw') {
      const kept: Entry = a.bytes.length === 2 ? { code: u16(a.bytes, 0) } : { bytes: a.bytes };
      const record = layer ? null : await this.readRecord(slot);
      const place = this.placeOf(slot);
      const now = record ?? {
        code: u16(await this.s().request(Op.KEY, [layer, ...place]), 5),
      };
      if (sameEntry(now, kept)) return kept;
    }
    return encodeAction(a, layer, limits);
  }

  private async carryOut(
    { layer }: KeymapState,
    { wanted, plays }: { wanted: Map<number, Entry>; plays: Map<number, MacroPlay> },
  ): Promise<void> {
    await this.writeKeys(layerIndex(layer), wanted);
    for (const [n, play] of plays) await this.setPlay(n, play);
  }

  /** Changes only the keys given. A key that leaves a pair frees its partner, too. */
  private async writeKeys(layer: number, wanted: ReadonlyMap<number, Entry>): Promise<void> {
    const before = await this.keys(layer, [...wanted.keys()]);
    const changed = [...wanted].filter(([slot, e]) => !sameEntry(before.get(slot)!.now, e));
    if (!changed.length) return;
    const setRecord = (slot: number, bytes: readonly number[]) =>
      this.s().request(Op.SET_RECORD, [...this.placeOf(slot), ...bytes]);

    const partner = (e: Entry | null): number[] => {
      const place = e && partnerOf(e);
      return place && this.slots.includes(slotAt(...place)) ? [slotAt(...place)] : [];
    };
    const freed = new Set<number>();
    for (const [slot, next] of changed) {
      const old = before.get(slot)!.now;
      if (isRecord(old)) [slot, ...partner(old)].forEach((s) => freed.add(s));
      // The second key of a new pair leaves whatever it was part of, too.
      for (const other of partner(next)) {
        const held = await this.readRecord(other);
        if (held) [other, ...partner(held)].forEach((s) => freed.add(s));
      }
    }
    for (const slot of freed) await setRecord(slot, [RecordType.NONE]);
    for (const [slot, e] of changed)
      if (!isRecord(e) && before.get(slot)!.code !== e.code)
        await this.s().request(Op.SET_KEY, [layer, ...this.placeOf(slot), ...bytes16(e.code)]);
    const again = new Set([...changed.map(([slot]) => slot), ...freed]);
    const records = [...wanted].flatMap(([slot, e]) =>
      isRecord(e) && again.has(slot) ? [[slot, e.bytes] as const] : [],
    );
    for (const [slot, bytes] of records) await setRecord(slot, bytes);
    if (changed.some(([, e]) => !isRecord(e))) await this.s().save(3);
    if (freed.size || records.length) await this.s().save(6);

    const after = await this.keys(layer, [...wanted.keys()]);
    const missed = changed
      .map(([slot]) => slot)
      .filter((slot) => !sameEntry(after.get(slot)!.now, wanted.get(slot)!));
    if (missed.length)
      throw new ReadbackMismatchError('The keyboard did not keep every key.', { slots: missed });
  }

  // ── Key pairs ───────────────────────────────────────────────────────────────────────────────────

  get socdPairs(): boolean {
    return this.records;
  }

  private usageAt(slot: number): number {
    return this.layout.keys.find((k) => k.slot === slot)?.usage ?? 0;
  }

  /** Duck-typed: the pairs on the normal layer, by the keys printed on them. */
  async getSocdPairs(): Promise<{ a: number; b: number; mode: PairMode }[]> {
    const out: { a: number; b: number; mode: PairMode }[] = [];
    const seen = new Set<number>();
    for (const slot of this.slots) {
      if (seen.has(slot)) continue;
      const e = await this.readRecord(slot);
      const place = e && partnerOf(e);
      const mode = e && isRecord(e) ? pairMode(e.bytes) : undefined;
      if (!place || !mode) continue;
      seen.add(slotAt(...place));
      const [a, b] = [this.usageAt(slot), this.usageAt(slotAt(...place))];
      if (a && b) out.push({ a, b, mode });
    }
    return out;
  }

  /** Duck-typed: makes two keys (HID usages) a pair, or with `off` ordinary keys again. */
  async setSocdPair(a: number, b: number, mode: PairMode | 'off'): Promise<void> {
    const find = (usage: number) => {
      const k = this.layout.keys.find((x) => x.usage === usage);
      if (!k) throw new ProtocolError(`This keyboard has no ${usageName(0x07, usage)} key.`);
      return k.slot;
    };
    const [first, second] = [find(a), find(b)];
    if (first === second) throw new ProtocolError('A pair needs two different keys.');
    const now = await this.keys(0, [first, second]);
    if (mode === 'off') {
      const paired = [first, second].filter((s) => partnerOf(now.get(s)!.now));
      return this.writeKeys(0, new Map(paired.map((s) => [s, { code: now.get(s)!.code }])));
    }
    // A key with a function that is no key goes into the pair as the key printed on it.
    const code = (s: number) => (isKey(now.get(s)!.code) ? now.get(s)!.code : this.usageAt(s));
    const old = now.get(first)!.now;
    const place = partnerOf(old);
    const same = place && slotAt(...place) === second && isRecord(old) && pairMode(old.bytes);
    const [one, two] = pairRecords(
      this.placeOf(first),
      this.placeOf(second),
      [code(first), code(second)],
      mode,
      same ? pairDelay((old as { bytes: number[] }).bytes) : 0,
    );
    await this.writeKeys(
      0,
      new Map([
        [first, one],
        [second, two],
      ]),
    );
  }

  // ── Macros ──────────────────────────────────────────────────────────────────────────────────────

  override getMacroPlayModes(): readonly MacroPlayMode[] {
    return ['once', 'repeat', 'toggle', 'while-held'];
  }
  override getMacroLimits(): MacroLimits {
    return this.storage ? macroLimits(this.storage) : super.getMacroLimits();
  }
  private get macroNames(): string {
    return `${this.layout.id}/macro-names`;
  }

  private async macroInfo(n: number): Promise<{ play: MacroPlay; steps: number }> {
    const r = await this.s().request(Op.MACRO, [n]);
    const steps = r[3] === 1 ? u16(r, 4) : 0;
    return {
      play: { mode: r[8]!, runs: u16(r, 6) },
      steps: steps > this.storage!.steps ? 0 : steps,
    };
  }
  private async setMacroInfo(n: number, play: MacroPlay, steps: number): Promise<void> {
    const data = [n, 1, ...bytes16(steps), ...bytes16(play.runs), play.mode];
    await this.s().request(Op.SET_MACRO, data);
    if (!deepEqual(await this.macroInfo(n), { play, steps }))
      throw new ReadbackMismatchError(`The keyboard did not keep macro ${n + 1}.`);
  }
  private async setPlay(n: number, play: MacroPlay): Promise<void> {
    const now = await this.macroInfo(n);
    if (deepEqual(now.play, play)) return;
    await this.setMacroInfo(n, play, now.steps);
    await this.s().save(7);
  }

  private async readSteps(n: number): Promise<Uint8Array> {
    const { steps } = await this.macroInfo(n);
    const out = new Uint8Array(steps * STEP_BYTES);
    for (let pack = 0; pack * STEPS_PER_PACKET < steps; pack++) {
      const r = await this.s().request(Op.STEPS, [n, pack]);
      const at = pack * STEPS_PER_PACKET * STEP_BYTES;
      out.set(r.subarray(4, 4 + Math.min(STEPS_PER_PACKET * STEP_BYTES, out.length - at)), at);
    }
    return out;
  }

  override async getMacros(): Promise<Macro[]> {
    if (!this.storage) return super.getMacros();
    const names = (await this.opts.store.get<Record<number, string>>(this.macroNames)) ?? {};
    const out: Macro[] = [];
    for (let index = 0; index < this.storage.slots; index++) {
      const events = decodeSteps(await this.readSteps(index));
      if (!events?.length) continue;
      const name = names[index];
      out.push({ index, events, ...(name ? { name } : {}) });
    }
    return out;
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    if (!this.storage) return super.setMacros(macros);
    const { slots, steps: room } = this.storage;
    const limits = this.getMacroLimits();
    for (const m of macros) {
      const problems = validateMacro(m, limits);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    const next: Uint8Array[] = [];
    const changed: number[] = [];
    for (let n = 0; n < slots; n++) {
      const m = macros.find((x) => x.index === n) ?? { index: n, events: [] };
      const [bytes, before] = [encodeSteps(m), await this.readSteps(n)];
      const known = decodeSteps(before) !== null;
      if (!known && bytes.length)
        throw new ProtocolError(
          `Macro ${n + 1} in the keyboard holds something OpenKey cannot show. Use another one, or change it in the maker’s app.`,
        );
      next.push(known ? bytes : before);
      if (known && !deepEqual([...before], [...bytes])) changed.push(n);
    }
    const total = next.reduce((sum, b) => sum + b.length / STEP_BYTES, 0);
    if (total > room)
      throw new ProtocolError(
        `These macros have ${total} key presses and releases; this keyboard holds ${room}.`,
      );
    // Shorter macros first, so that the store never overflows on the way.
    const size = async (n: number) =>
      next[n]!.length / STEP_BYTES - (await this.macroInfo(n)).steps;
    const growth = new Map<number, number>();
    for (const n of changed) growth.set(n, await size(n));
    changed.sort((a, b) => growth.get(a)! - growth.get(b)!);
    for (const n of changed) {
      const bytes = next[n]!;
      const { play } = await this.macroInfo(n);
      // A macro that was never used may have no number of runs.
      await this.setMacroInfo(
        n,
        play.runs ? play : { mode: 0, runs: 1 },
        bytes.length / STEP_BYTES,
      );
      const chunk = STEPS_PER_PACKET * STEP_BYTES;
      for (let pack = 0; pack * chunk < bytes.length; pack++)
        await this.s().request(Op.SET_STEPS, [
          n,
          pack,
          ...bytes.subarray(pack * chunk, (pack + 1) * chunk),
        ]);
    }
    if (changed.length) await this.s().save(7);
    // All of them: one store holds every macro.
    for (const n of changed.length ? next.keys() : [])
      if (!deepEqual([...(await this.readSteps(n))], [...next[n]!]))
        throw new ReadbackMismatchError(`The keyboard did not keep macro ${n + 1}.`);
    await this.opts.store.set(
      this.macroNames,
      Object.fromEntries(macros.flatMap((m) => (m.name ? [[m.index, m.name]] : []))),
    );
  }

  // ── Lighting ────────────────────────────────────────────────────────────────────────────────────

  /** On, effect, brightness, speed, direction, number of the colour. */
  private async light(area = MAIN_AREA): Promise<number[]> {
    const r = await this.s().request(Op.LIGHT, [area, LightTable.EFFECT]);
    return [...r.subarray(4, 10)];
  }
  private async palette(area = MAIN_AREA): Promise<Color[]> {
    const r = await this.s().request(Op.LIGHT, [area, LightTable.PALETTE]);
    return Array.from({ length: PALETTE_COLORS }, (_, i) => {
      const [b, g, red, extra] = r.subarray(4 + i * 4, 8 + i * 4) as unknown as number[];
      return { r: red!, g: g!, b: b!, extra: extra! };
    });
  }

  override getRgbEffects(): EffectCatalog {
    if (!this.effects) return super.getRgbEffects();
    return {
      effects: [
        ...Array.from({ length: this.effects }, (_, id) => ({
          id,
          name: EFFECT_NAMES[id] ?? `Effect ${id + 1}`,
          controls: {
            color: true,
            colorful: true,
            brightness: true,
            speed: id !== 0,
            direction: WAYS[id] ?? [],
          },
        })),
        {
          id: EFFECT_OFF,
          name: 'Off',
          controls: {
            color: false,
            colorful: false,
            brightness: false,
            speed: false,
            direction: [],
          },
        },
      ],
      brightness: LEVEL,
      speed: LEVEL,
      offEffect: EFFECT_OFF,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    if (!this.effects) return super.getRgbConfig();
    const [on, mode, brightness, speed, way, pick] = (await this.light()) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const { r, g, b } = (await this.palette())[pick || 1] ?? { r: 255, g: 255, b: 255 };
    return {
      effect: on ? mode : EFFECT_OFF,
      brightness: clamp(brightness, LEVEL.min, LEVEL.max),
      speed: clamp(speed, LEVEL.min, LEVEL.max),
      direction: WAYS[mode]?.[way ? 1 : 0] ?? 'left',
      colorful: pick === RAINBOW,
      color: { r, g, b },
    };
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const catalog = this.getRgbEffects();
    const use = catalog.effects.find((e) => e.id === config.effect)?.controls;
    if (!use) throw new ProtocolError(`Lighting effect ${config.effect} is not offered.`);
    const now = await this.light();
    const ways = WAYS[config.effect];
    const want: RgbConfig = {
      ...config,
      brightness: clamp(Math.round(config.brightness), LEVEL.min, LEVEL.max),
      speed: clamp(Math.round(config.speed), LEVEL.min, LEVEL.max),
      direction: ways ? (ways.includes(config.direction) ? config.direction : ways[0]) : 'left',
    };
    let next = [0, ...now.slice(1)];
    if (want.effect !== EFFECT_OFF) {
      const pick = want.colorful ? RAINBOW : now[5] || 1;
      const way = ways ? ways.indexOf(want.direction) : now[4]!;
      next = [1, want.effect, want.brightness, use.speed ? want.speed : now[3]!, way, pick];
      const colors = await this.palette();
      const { r, g, b, extra } = colors[pick]!;
      if (pick !== RAINBOW && !deepEqual({ r, g, b }, want.color)) {
        colors[pick] = { ...want.color, extra };
        await this.s().request(Op.SET_LIGHT, [
          MAIN_AREA,
          LightTable.PALETTE,
          ...colors.flatMap((c) => [c.b, c.g, c.r, c.extra]),
        ]);
      }
    }
    if (!deepEqual(now, next))
      await this.s().request(Op.SET_LIGHT, [MAIN_AREA, LightTable.EFFECT, ...next]);
    await this.s().save(5);
    const fields = (c: RgbConfig) => {
      const { color, ...rest } = usedRgbFields(c, catalog);
      return c.colorful ? rest : { ...rest, color };
    };
    if (!deepEqual(fields(await this.getRgbConfig()), fields(want)))
      throw new ReadbackMismatchError('The keyboard did not keep the lighting.');
  }

  private async readSide(): Promise<{ effect: number[]; colors: Color[] }> {
    const effect = await this.light(SIDE_AREA);
    if (!isSideEffect(effect)) throw new ProtocolError('Unrecognised side light settings.');
    return { effect, colors: await this.palette(SIDE_AREA) };
  }

  override async getLightZones(): Promise<LightZone[]> {
    if (!this.side) return super.getLightZones();
    const { effect, colors } = await this.readSide();
    const pick = effect[5]!;
    const { r, g, b } = colors[pick || 1]!;
    return [
      {
        id: SIDE_LIGHT,
        name: 'Side light',
        color: { r, g, b },
        colorful: pick === RAINBOW,
        on: effect[0] === 1,
        mode: effect[1]!,
        modes: SIDE_MODES,
        brightness: effect[2]!,
        speed: effect[3]!,
      },
    ];
  }

  override async setLightZones(zones: LightZoneChange[]): Promise<void> {
    if (!this.side) return super.setLightZones(zones);
    zones.forEach(checkSide);
    if (!zones.length) return;
    const before = await this.readSide();
    const effect = [...before.effect];
    const colors = [...before.colors];
    for (const { on, mode, brightness, speed, color, colorful } of zones) {
      if (on !== undefined) effect[0] = on ? 1 : 0;
      if (mode !== undefined) effect[1] = mode;
      if (brightness !== undefined) effect[2] = brightness;
      if (speed !== undefined) effect[3] = speed;
      // While the rainbow runs, `getLightZones` shows colour 1, so that is the one to keep.
      const slot = colorful ? 1 : effect[5] || 1;
      const { r, g, b } = color;
      colors[slot] = { r, g, b, extra: colors[slot]!.extra };
      effect[5] = colorful ? RAINBOW : slot;
    }
    const recolored = !deepEqual(before.colors, colors);
    const changed = !deepEqual(before.effect, effect);
    if (!recolored && !changed) return;
    const send = (table: number, data: number[]) =>
      this.s().request(Op.SET_LIGHT, [SIDE_AREA, table, ...data]);
    if (recolored)
      await send(
        LightTable.PALETTE,
        colors.flatMap((c) => [c.b, c.g, c.r, c.extra]),
      );
    if (changed) await send(LightTable.EFFECT, effect);
    await this.s().save(5);
    if (!deepEqual(await this.readSide(), { effect, colors }))
      throw new ReadbackMismatchError('The keyboard did not keep the side light.');
  }

  /** Blue, green, red and "own colour" (255) or "show the effect" (0) for every place. */
  private async lights(): Promise<Uint8Array> {
    const chunk = COLORS_PER_PACKET * 4;
    const out = new Uint8Array(ROWS * COLS * 4);
    for (let pack = 0; pack * chunk < out.length; pack++) {
      const r = await this.s().request(Op.KEY_COLORS, [MAIN_AREA, pack]);
      out.set(r.subarray(4, 4 + Math.min(chunk, out.length - pack * chunk)), pack * chunk);
    }
    return out;
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.keyColors) return super.getPerKeyRgb();
    const all = await this.lights();
    const out: PerKeyRgb = {};
    for (const slot of this.slots) {
      const [b, g, r, own] = all.subarray(slot * 4, slot * 4 + 4) as unknown as number[];
      if (own) out[slot] = { r: r!, g: g!, b: b! };
    }
    return out;
  }

  /** The places of a key's lights. Those beside Space have no key and show its colour. */
  private lightsOf(slot: number): number[] {
    if (this.spaceLights < 2 || this.usageAt(slot) !== 0x2c) return [slot];
    const row = Math.floor(slot / COLS);
    return [-2, -1, 0, 1, 2]
      .map((d) => slot + d)
      .filter((at) => at === slot || (Math.floor(at / COLS) === row && !this.slots.includes(at)));
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.keyColors) return super.setPerKeyRgb(colors);
    const before = await this.lights();
    const next = before.slice();
    for (const slot of this.slots) {
      const c = colors[slot];
      if (!c) continue;
      const own = deepEqual(c, BLACK) ? 0 : 0xff;
      for (const at of this.lightsOf(slot)) next.set([c.b, c.g, c.r, own], at * 4);
    }
    const chunk = COLORS_PER_PACKET * 4;
    let sent = false;
    for (let pack = 0; pack * chunk < next.length; pack++) {
      const part = [...next.subarray(pack * chunk, (pack + 1) * chunk)];
      if (deepEqual(part, [...before.subarray(pack * chunk, (pack + 1) * chunk)])) continue;
      await this.s().request(Op.SET_KEY_COLORS, [MAIN_AREA, pack, ...part]);
      sent = true;
    }
    if (!sent) return;
    await this.s().save(5);
    const after = await this.lights();
    const shown = (b: Uint8Array, slot: number) =>
      b[slot * 4 + 3] ? [...b.subarray(slot * 4, slot * 4 + 3)] : [];
    if (this.slots.some((slot) => !deepEqual(shown(after, slot), shown(next, slot))))
      throw new ReadbackMismatchError('The keyboard did not keep every colour.');
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────────

  override getSettingsSchema(): SettingsSchema {
    return { pollingRateHz: this.rates.map((i) => ({ value: HZ[i]!, label: `${HZ[i]} Hz` })) };
  }
  override async getPollingRate(): Promise<number> {
    if (!this.rates.length) return super.getPollingRate();
    const hz = HZ[(await this.s().request(Op.POLLING, [1]))[3]!];
    if (!hz) throw new ProtocolError('The keyboard named a polling rate OpenKey does not know.');
    return hz;
  }
  override async setPollingRate(hz: number): Promise<void> {
    const i = HZ.indexOf(hz);
    if (!this.rates.includes(i))
      throw new ProtocolError(`${hz} Hz is not a polling rate of this keyboard.`);
    if ((await this.getPollingRate()) === hz) return;
    await this.s().request(Op.POLLING, [2, i]);
    if ((await this.getPollingRate()) !== hz)
      throw new ReadbackMismatchError('The keyboard did not keep the polling rate.');
  }
  override async getSystemSettings(): Promise<SystemSettings> {
    return this.rates.length ? { pollingRateHz: await this.getPollingRate() } : {};
  }
  override async setSystemSettings({ pollingRateHz: hz }: SystemSettings): Promise<void> {
    if (hz !== undefined) await this.setPollingRate(hz);
  }

  // ── Switches ────────────────────────────────────────────────────────────────────────────────────

  readonly continuousRt = false;
  readonly deadZoneRangeMm = { min: 0, max: 1 };

  private async switchOf(slot: number): Promise<Uint8Array> {
    const r = (await this.s().request(Op.SWITCH, this.placeOf(slot))).slice(0, At.END);
    r[At.CALIBRATE] = 0;
    return r;
  }

  private async readTravel(): Promise<true> {
    const finest = (await this.s().request(Op.PRECISION, [0]))[3]! / 1000;
    const reported = u16(await this.switchOf(this.slots[0]!), At.FULL) / 1000;
    const full = reported >= 1 && reported <= 6 ? reported : FULL_MM;
    const { vendorId, productId } = this.group.identity;
    // Other keyboards may name the same precision; nobody has seen them take such distances.
    const fine =
      vendorId === AK680_V3.vendorId &&
      productId === AK680_V3.productId &&
      finest === FINE_STEP_MM &&
      reported >= 1 &&
      reported <= 4;
    const grid = fine ? FINE_STEP_MM : STEP_MM;
    this.travelMm = {
      full,
      min: fine ? grid : 0.1,
      max: Math.floor(full / grid + 1e-6) * grid,
      step: fine ? grid : Math.max(STEP_MM, Math.ceil(full * 5) / 1000),
      halfSteps: fine,
      rtMin: Math.max(grid, finest),
    };
    const { mm, max } = travelScale(this.travelMm);
    this.travelMm.max = mm(max);
    return true;
  }

  /** Changes one key's switch settings and leaves the rest of them as they are. */
  private async changeSwitch(
    slot: number,
    change: (set: (at: number, mm: number) => void, b: Uint8Array) => void,
  ): Promise<boolean> {
    const before = await this.switchOf(slot);
    const next = before.slice();
    change((at, mm) => next.set(bytes16(Math.round(mm * 1000)), at), next);
    if (deepEqual([...before], [...next])) return false;
    await this.s().request(Op.SET_SWITCH, [...this.placeOf(slot), ...next.subarray(At.MODE)]);
    return true;
  }

  /** Runs `change` for each key, keeps the result in the keyboard and reads it back. */
  private async changeSwitches(
    changes: Iterable<
      readonly [number, (set: (at: number, mm: number) => void, b: Uint8Array) => void]
    >,
  ): Promise<void> {
    const expected = new Map<number, Uint8Array>();
    for (const [slot, change] of changes) {
      let wanted: Uint8Array | undefined;
      const sent = await this.changeSwitch(slot, (set, b) => {
        change(set, b);
        wanted = b;
      });
      if (sent) expected.set(slot, wanted!);
    }
    if (!expected.size) return;
    await this.s().save(4);
    const missed: number[] = [];
    for (const [slot, want] of expected) {
      const after = await this.switchOf(slot);
      // Some firmware stores the press point as release point, whatever it was sent.
      if (u16(after, At.RELEASE) === u16(after, At.PRESS))
        after.set(want.subarray(At.RELEASE, At.RELEASE + 2), At.RELEASE);
      if (!deepEqual([...after.subarray(At.MODE)], [...want.subarray(At.MODE)])) missed.push(slot);
    }
    if (missed.length)
      throw new ReadbackMismatchError('The keyboard did not keep the switch settings of a key.', {
        slots: missed,
      });
  }

  /** Duck-typed, one entry per place of the matrix. */
  async getActuations(): Promise<XsydActuation[]> {
    const { fromStep } = travelScale(this.travelMm);
    const out = Array.from({ length: ROWS * COLS }, (): XsydActuation => ({
      actuationPoint: 0,
      rtDown: 0,
      rtUp: 0,
      continuous: false,
      locked: true,
    }));
    for (const slot of this.slots) {
      const b = await this.switchOf(slot);
      // Never 0, which would mean that Rapid Trigger is off.
      const show = (at: number) =>
        fromStep(Math.round(u16(b, at) / 1000 / this.travelMm.step)) || 1;
      const rapid = b[At.MODE] !== SwitchMode.NORMAL;
      out[slot] = {
        // With Rapid Trigger on, the keyboard starts at a distance of its own.
        actuationPoint: show(rapid ? At.RAPID_START : At.PRESS),
        rtDown: rapid ? show(At.RAPID_PRESS) : 0,
        rtUp: rapid ? show(At.RAPID_RELEASE) : 0,
        continuous: false,
      };
    }
    return out;
  }

  /** Duck-typed. A distance that still reads as before keeps its exact value. */
  async setActuations(changes: Record<number, XsydActuation>): Promise<void> {
    if (!this.switches) throw new ProtocolError('This keyboard does not show its switch settings.');
    const before = await this.getActuations();
    const scale = travelScale(this.travelMm);
    const mm = (v: number, least: number) =>
      Math.max(least, scale.mm(clamp(scale.toStep(v), 1, scale.max)));
    const plan: [number, (set: (at: number, mm: number) => void, b: Uint8Array) => void][] = [];
    for (const [key, v] of Object.entries(changes)) {
      const slot = Number(key);
      const now = before[slot];
      if (!now || now.locked) {
        if (v.locked) continue;
        throw new ProtocolError(`This keyboard has no key ${key}.`);
      }
      const rapid = v.rtDown > 0 || v.rtUp > 0;
      const was = now.rtDown > 0;
      plan.push([
        slot,
        (set, b) => {
          // The keyboard has two kinds of Rapid Trigger; the one a key has stays.
          if (rapid !== was) b[At.MODE] = rapid ? SwitchMode.RAPID : SwitchMode.NORMAL;
          const old = u16(b, was ? At.RAPID_START : At.PRESS) / 1000;
          const moved = v.actuationPoint !== now.actuationPoint;
          // Both starting distances get the one shown, so that it stays when Rapid Trigger changes.
          if (moved || rapid !== was) {
            const point = moved ? mm(v.actuationPoint, this.travelMm.min) : old;
            set(At.RAPID_START, point);
            set(At.PRESS, point);
            set(At.RELEASE, point);
          }
          if (!rapid) return;
          const press = v.rtDown || v.rtUp;
          const release = v.rtUp || v.rtDown;
          const least = this.travelMm.rtMin ?? STEP_MM;
          if (press !== now.rtDown) set(At.RAPID_PRESS, mm(press, least));
          if (release !== now.rtUp) set(At.RAPID_RELEASE, mm(release, least));
        },
      ]);
    }
    await this.changeSwitches(plan);
  }

  /** Duck-typed: the dead zones most keys have. */
  async getGlobalDb(): Promise<{
    globalTouchTravelMm: number;
    pressDeadMm: number;
    releaseDeadMm: number;
  }> {
    const all: Uint8Array[] = [];
    for (const slot of this.slots) all.push(await this.switchOf(slot));
    const usual = (at: number) => {
      const counts = new Map<number, number>();
      for (const b of all) counts.set(u16(b, at), (counts.get(u16(b, at)) ?? 0) + 1);
      return ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0) / 1000;
    };
    return {
      globalTouchTravelMm: usual(At.PRESS),
      pressDeadMm: usual(At.TOP_DEAD),
      releaseDeadMm: usual(At.BOTTOM_DEAD),
    };
  }

  async setGlobalDb(db: { pressDeadMm: number; releaseDeadMm: number }): Promise<void> {
    const { max } = this.deadZoneRangeMm;
    if (![db.pressDeadMm, db.releaseDeadMm].every((v) => v >= 0 && v <= max))
      throw new ProtocolError(`The dead zones of this keyboard go up to ${max} mm.`);
    await this.changeSwitches(
      this.slots.map((slot) => [
        slot,
        (set) => {
          set(At.TOP_DEAD, db.pressDeadMm);
          set(At.BOTTOM_DEAD, db.releaseDeadMm);
        },
      ]),
    );
  }
}
