import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  WIN_MAC,
  actionsEqual,
  clamp,
  configurable,
  emptyCapabilities,
  feature,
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
  EffectCatalog,
  KeyAction,
  KeyActionKind,
  KeyTravel,
  KeyboardLayout,
  KeymapState,
  LayerId,
  LightZone,
  Macro,
  MacroLimits,
  MacroPlayMode,
  PerKeyRgb,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  BRIGHTNESS_MAX,
  CUSTOM_EFFECT,
  DRUNKDEER_PROTOCOL_ID,
  DdCmd,
  EFFECT_OFF,
  Func,
  POLLING_RATES,
  SPEED_MAX,
  Zone,
  directionsOf,
  effectsOf,
} from './constants.js';
import { MATRIX_KEYS, drawnLayout } from './drawings.js';
import type { DrawnKey } from './drawings.js';
import {
  KeyType,
  LAYERS,
  LAYER_BYTES,
  codeOf,
  decodePlain,
  encodePlain,
  functionsOf,
  hasRecord,
  isPair,
  keyUsage,
  sameTriple,
  slotAt,
  tripleOf,
} from './keys.js';
import type { Triple } from './keys.js';
import { MACRO_BYTES, decodeMacros, encodeMacros, macroLimits } from './macros.js';
import type { DrunkDeerModel } from './models.js';
import {
  RECORD_KINDS,
  RecordStore,
  decodeRecord,
  isRecordAction,
  kindOf,
  pairKeys,
} from './records.js';
import type { RecordBytes, RecordKind } from './records.js';
import { DrunkDeerSession } from './session.js';
import type { DrunkDeerSessionOptions } from './session.js';
import { SwitchTable, TRAVEL_MM } from './switches.js';

/** In OpenKey's 0–255 distances. */
export interface DrunkDeerActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  /** Rapid Trigger stays on until the key is all the way up. */
  continuous: boolean;
}
export type PairMode = 'last-input' | 'neutral' | 'key-a' | 'key-b';
export interface KeyPairSetting {
  a: number;
  b: number;
  mode: PairMode;
}
/** What each of the two keys carries as its priority. */
const PAIR_PRIORITY: Record<PairMode, [first: number, second: number]> = {
  'last-input': [0, 0],
  'key-a': [1, 2],
  'key-b': [2, 1],
  neutral: [3, 3],
};
const PAIR_NAMES: Record<number, string> = {
  [KeyType.PAIR_DEEPER]: 'Deeper key wins',
  [KeyType.PAIR_SOCD]: 'SOCD',
  [KeyType.PAIR_HOLD]: 'Held key returns',
};

const SOURCE = {
  DrunkDeer: 'DrunkDeer’s own web app (drunkdeer-antler.com)',
  NuPhy: 'NuPhy’s own web app (NuPhyIO)',
} as const;
const PROFILES = {
  DrunkDeer: ['1', '2', '3', '4'],
  NuPhy: ['Gaming', 'Windows', 'Mac'],
} as const;
/** NuPhy's app stores 0, 3 and 7; DrunkDeer's a number from 0 to 7. */
const STEADYING = {
  DrunkDeer: Array.from({ length: 8 }, (_, value) => ({
    value,
    label: value === 0 ? '0 (fastest)' : value === 7 ? '7 (steadiest)' : `${value}`,
  })),
  NuPhy: [
    { value: 0, label: 'Low' },
    { value: 3, label: 'Medium' },
    { value: 7, label: 'High' },
  ],
};
const SLEEP_MINUTES = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const FUNC_BYTES = 64;
const COLOR_BYTES = 512;
const KEYMAP_BYTES = LAYERS * LAYER_BYTES;
const GET_RECORDS: Record<RecordKind, [get: number, set: number]> = {
  dynamic: [DdCmd.GET_DYNAMIC, DdCmd.SET_DYNAMIC],
  tapHold: [DdCmd.GET_TAP_HOLD, DdCmd.SET_TAP_HOLD],
  toggle: [DdCmd.GET_TOGGLE, DdCmd.SET_TOGGLE],
};
const RECORD_NAMES = Object.keys(RECORD_KINDS) as RecordKind[];

const sameBytes = (a: ArrayLike<number>, b: ArrayLike<number>): boolean =>
  a.length === b.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

/**
 * DrunkDeer's 19F5 keyboards and NuPhy's HE keyboards: magnetic switches, four key layers, and
 * everything readable, so every write is read back.
 */
export class DrunkDeerDriver extends BaseKeyboardDriver {
  readonly protocolId = DRUNKDEER_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: DrunkDeerSession | null = null;
  private firmware: string | null = null;
  private profile = 0;
  private layout: KeyboardLayout;
  /** Factory key tables by layer, as far as they were read. */
  private readonly factory = new Map<number, Uint8Array>();
  private sleepNow: number | undefined;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly model: DrunkDeerModel,
    private readonly drawing: readonly DrawnKey[],
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
      session?: DrunkDeerSessionOptions;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = this.draw(null);
  }

  private s(): DrunkDeerSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  private draw(matrix: Uint8Array | null): KeyboardLayout {
    const { brand, model, productId } = this.model;
    return drawnLayout(
      `${brand.toLowerCase()}-${productId.toString(16)}`,
      `${brand} ${model}`,
      this.drawing,
      matrix,
      `${SOURCE[brand]}: key drawing; key numbers from the keyboard’s factory key table`,
    );
  }

  async connect(): Promise<void> {
    this.session = new DrunkDeerSession(await this.opts.open(this.iface), this.opts.session);
    this.firmware = await this.session.getFirmwareVersion();
    const now = await this.session.getActiveProfile(this.old ? 8 : 0);
    this.profile = now < this.profiles.length ? now : 0;
    this.layout = this.draw(
      await this.session.readBlock(
        DdCmd.GET_DEFAULT_MATRIX,
        this.model.matrixLayer * LAYER_BYTES,
        LAYER_BYTES,
      ),
    );
    if (this.hasSleep) this.sleepNow = this.sleepOf(await this.func());
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  private get profiles(): readonly string[] {
    return PROFILES[this.model.brand];
  }
  private get slots(): number[] {
    return this.layout.keys.flatMap((k) => (k.slot >= 0 ? [k.slot] : []));
  }
  /** Keys of the matrix: these have a switch and a light. */
  private get matrixSlots(): number[] {
    return this.slots.filter((slot) => slot < MATRIX_KEYS);
  }
  /** The number printed for the firmware; NaN sorts as "not old". */
  private get version(): number {
    return Number(this.firmware ?? NaN);
  }
  private get old(): boolean {
    return this.model.oldUntil !== undefined && this.version <= this.model.oldUntil;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const { brand, model } = this.model;
    return {
      model: `${brand} ${model}`,
      profileId: this.layout.id,
      identity: this.group.identity,
      firmware: {
        version: this.firmware,
        source: 'answer to 55 03',
        confidence: this.firmware ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: `${brand} magnetic (55/AA)` },
      battery: null,
      fields: [
        {
          key: 'profile',
          label: brand === 'NuPhy' ? 'Active mode' : 'Active profile',
          value: this.profiles[this.profile]!,
          confidence: Evidence.OBSERVED,
          source: 'answer to 55 04',
        },
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const source = SOURCE[this.model.brand];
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
    // An owner's test counts for the model it was made on.
    const tested = this.model.ownerTest && {
      confidence: Evidence.VERIFIED,
      source: `${source}; owner test (${this.model.ownerTest})`,
    };
    c.keymap = {
      ...write({ note: 'Every write is read back. Changes apply to the active profile.' }),
      ...tested,
    };
    c.fnLayer = write({ value: 'Three more layers' });
    c.macros = write({ note: 'Keys only. All macros of a profile share 2 KB.' });
    c.rgb = { ...write(), ...tested };
    c.perKeyRgb = write({ value: `${this.matrixSlots.length} keys` });
    if (this.model.zones)
      c.lightZones = write({ note: 'Giving one of these lights a colour turns its rainbow off.' });
    c.pollingRate = write({ value: '1000–8000 Hz' });
    c.winLock = write();
    c.altLocks = write();
    c.gameMode = write({ note: 'The makers call it Tachyon or speed mode.' });
    c.keyResponse = write({
      note: 'How long the keyboard waits for a key to settle. Lower is faster.',
    });
    if (this.hasSleep) c.sleep = write({ value: '1–127 min' });
    c.actuation = write({ note: 'For every key, 0.10–4.00 mm.' });
    c.rapidTrigger = write({ note: 'For every key, with its own press and release distance.' });
    c.dks = write();
    c.socd = write();
    c.advancedKeys = write({ note: 'Dynamic keystroke, tap or hold, on/off keys and key pairs.' });
    c.profiles = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.INFERRED,
      value: `${this.profiles.length} (switched on the keyboard)`,
      source,
    });
    return c;
  }

  // ── Keys ────────────────────────────────────────────────────────────────────────────────────────

  override getLayerIds(): readonly LayerId[] {
    return ['base', 'fn', 'layer2', 'layer3'];
  }
  override getLayerLabel(layer: LayerId): string | undefined {
    const n = layerIndex(layer);
    return n ? `Fn ${n}` : undefined;
  }
  override canAssign(action: KeyAction): boolean {
    return encodes(action, (a) => encodePlain(a, this.model.brand, this.macroSlots));
  }
  override getKeyActionKinds(): readonly KeyActionKind[] {
    return [
      'default',
      'disabled',
      'keyboard',
      'consumer',
      'system',
      'mouse',
      'macro',
      'layer',
      'tap-hold',
      'key-toggle',
      'dynamic',
      'special',
    ];
  }
  readonly dynamicKeyMm = TRAVEL_MM;

  override getSpecialActions(layer: LayerId = 'base'): readonly { code: number; label: string }[] {
    return functionsOf(this.model.brand).filter(
      ({ code }) => layer !== 'base' || code !== KeyType.BELOW << 16,
    );
  }

  private async keyTable(layer: number): Promise<Uint8Array> {
    return this.s().readBlock(
      DdCmd.GET_USER_MATRIX,
      this.profile * KEYMAP_BYTES + layer * LAYER_BYTES,
      LAYER_BYTES,
    );
  }

  /** NuPhy keeps a factory table for each mode; DrunkDeer's profiles all start from the first. */
  private async factoryTable(layer: number): Promise<Uint8Array> {
    const known = this.factory.get(layer);
    if (known) return known;
    const profile = this.model.brand === 'NuPhy' ? this.profile : 0;
    const table = await this.s().readBlock(
      DdCmd.GET_DEFAULT_MATRIX,
      profile * KEYMAP_BYTES + layer * LAYER_BYTES,
      LAYER_BYTES,
    );
    this.factory.set(layer, table);
    return table;
  }

  private async readRecords(kinds: readonly RecordKind[] = RECORD_NAMES): Promise<RecordBytes> {
    const out: RecordBytes = {
      dynamic: new Uint8Array(RECORD_KINDS.dynamic.bytes),
      tapHold: new Uint8Array(RECORD_KINDS.tapHold.bytes),
      toggle: new Uint8Array(RECORD_KINDS.toggle.bytes),
    };
    for (const kind of kinds) {
      const { bytes } = RECORD_KINDS[kind];
      out[kind] = await this.s().readBlock(GET_RECORDS[kind][0], this.profile * bytes, bytes);
    }
    return out;
  }

  private decode(t: Triple, records: RecordBytes): KeyAction {
    if (!hasRecord(t[0])) return decodePlain(t, this.model.brand);
    const known = decodeRecord(t, records);
    if (known) return known;
    const name = (u: number | null) => (u === null ? '?' : usageName(0x07, u));
    const label = isPair(t[0])
      ? `${PAIR_NAMES[t[0]]} ${pairKeys(t, records)
          .map((k) => name(keyUsage(k)))
          .join(' + ')}`
      : 'Setting of the maker’s app';
    return { kind: 'raw', bytes: [...t], label };
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const n = layerIndex(layer);
    const factory = await this.factoryTable(n);
    const table = await this.keyTable(n);
    const kinds = new Set(this.slots.map((slot) => kindOf(tripleOf(table, slot)[0])));
    const records = await this.readRecords(RECORD_NAMES.filter((k) => kinds.has(k)));
    const state: KeymapState & { factory: Record<number, KeyAction> } = {
      layer,
      slots: {},
      factory: {},
      provenance: 'device',
    };
    for (const { slot, usage } of this.layout.keys) {
      if (slot < 0) continue;
      const [now, own] = [tripleOf(table, slot), tripleOf(factory, slot)];
      state.slots[slot] = sameTriple(now, own) ? { kind: 'default' } : this.decode(now, records);
      if (keyUsage(own) !== usage || !usage)
        state.factory[slot] = decodePlain(own, this.model.brand);
    }
    return state;
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    await this.changeKeys(
      layerIndex(state.layer),
      Object.entries(state.slots).map(([slot, action]) => [Number(slot), action]),
    );
  }

  /**
   * Changes only the keys given. Records are filled before a key points at them, and a key that
   * leaves a pair frees its partner too. `pair` sets two keys up as one on the same way.
   */
  private async changeKeys(
    layer: number,
    actions: readonly (readonly [slot: number, action: KeyAction])[],
    pair?: { a: number; b: number; mode: PairMode },
  ): Promise<void> {
    const factory = await this.factoryTable(layer);
    const all = new Uint8Array(KEYMAP_BYTES);
    for (let n = 0; n < LAYERS; n++) all.set(await this.keyTable(n), n * LAYER_BYTES);
    const before = all.slice(layer * LAYER_BYTES, (layer + 1) * LAYER_BYTES);
    const next = before.slice();
    const records = await this.readRecords();
    const store = new RecordStore(records, all, this.slots, TRAVEL_MM);
    const freed = new Set<number>();
    const put = (slot: number, t: Triple) => next.set(t, slotAt(slot));
    const leavePair = (slot: number) => {
      const t = tripleOf(next, slot);
      if (!isPair(t[0])) return;
      const partner = t[2];
      const other = tripleOf(next, partner);
      freed.add(slot);
      if (!isPair(other[0]) || other[2] !== slot) return;
      freed.add(partner);
      store.release(other);
      const [own] = pairKeys(other, records);
      put(partner, codeOf(own) ? own : tripleOf(factory, partner));
    };

    for (const [slot, action] of actions) {
      if (!this.slots.includes(slot)) throw new ProtocolError(`This keyboard has no key ${slot}.`);
      const now = tripleOf(next, slot);
      const own = tripleOf(factory, slot);
      const same =
        action.kind === 'default'
          ? sameTriple(now, own)
          : action.kind === 'raw'
            ? sameBytes(now, action.bytes)
            : actionsEqual(action, this.decode(now, records));
      if (same) continue;
      leavePair(slot);
      store.release(now);
      if (action.kind === 'macro' && action.mode === 'repeat' && !this.repeatsMacros)
        throw new ProtocolError('This firmware plays a macro once. Newer firmware can repeat it.');
      put(
        slot,
        action.kind === 'default'
          ? own
          : isRecordAction(action)
            ? store.encode(action)
            : encodePlain(action, this.model.brand, this.macroSlots),
      );
    }

    if (pair) {
      const plain = (slot: number) => {
        leavePair(slot);
        const t = tripleOf(next, slot);
        store.release(t);
        // A key with another special function goes into the pair as the key it is from the factory.
        return keyUsage(t) === null ? tripleOf(factory, slot) : t;
      };
      const [a, b] = [plain(pair.a), plain(pair.b)];
      put(pair.a, [KeyType.PAIR_SOCD, store.put('tapHold', [...a, ...b]), pair.b]);
      put(pair.b, [KeyType.PAIR_SOCD, store.put('tapHold', [...b, ...a]), pair.a]);
      freed.delete(pair.a);
      freed.delete(pair.b);
    }

    for (const kind of RECORD_NAMES) {
      if (sameBytes(store.next[kind], records[kind])) continue;
      const { bytes } = RECORD_KINDS[kind];
      await this.write(GET_RECORDS[kind], this.profile * bytes, records[kind], store.next[kind]);
    }
    if (pair || freed.size)
      await this.changeSwitches((t) => {
        for (const slot of freed) t.setPriority(slot, 0);
        if (!pair) return;
        t.copy(pair.a, pair.b);
        const [first, second] = PAIR_PRIORITY[pair.mode];
        t.setPriority(pair.a, first);
        t.setPriority(pair.b, second);
      });
    await this.write(
      [DdCmd.GET_USER_MATRIX, DdCmd.SET_USER_MATRIX],
      this.profile * KEYMAP_BYTES + layer * LAYER_BYTES,
      before,
      next,
    );
  }

  /** Writes the packets that changed and reads the block back. */
  private async write(
    [get, set]: readonly [get: number, set: number],
    at: number,
    before: Uint8Array,
    next: Uint8Array,
  ): Promise<void> {
    if (sameBytes(before, next)) return;
    await this.s().writeBlock(set, at, next, before);
    const after = await this.s().readBlock(get, at, next.length);
    const missed = [...next.keys()].filter((i) => after[i] !== next[i]);
    if (missed.length)
      throw new ReadbackMismatchError('The keyboard did not keep the change.', {
        command: set,
        bytes: missed,
      });
  }

  // ── Key pairs ───────────────────────────────────────────────────────────────────────────────────

  readonly socdPairs = true;

  /** Duck-typed: the pairs on the main layer. */
  async getSocdPairs(): Promise<KeyPairSetting[]> {
    const table = await this.keyTable(0);
    const paired = this.slots.filter((slot) => tripleOf(table, slot)[0] === KeyType.PAIR_SOCD);
    if (!paired.length) return [];
    const records = await this.readRecords(['tapHold']);
    const switches = await this.switches();
    const done = new Set<number>();
    return paired.flatMap((slot) => {
      const t = tripleOf(table, slot);
      if (done.has(slot) || !paired.includes(t[2])) return [];
      done.add(t[2]);
      const [a, b] = pairKeys(t, records).map(keyUsage);
      const mode = (Object.keys(PAIR_PRIORITY) as PairMode[]).find(
        (m) => PAIR_PRIORITY[m][0] === switches.priority(slot),
      );
      return a && b && mode ? [{ a, b, mode }] : [];
    });
  }

  /** Duck-typed: makes two keys (HID usages) a pair, or with `off` ordinary keys again. */
  async setSocdPair(a: number, b: number, mode: PairMode | 'off'): Promise<void> {
    const slotOf = (usage: number) => {
      const k = this.layout.keys.find((x) => x.usage === usage && x.slot >= 0);
      if (!k) throw new ProtocolError(`This keyboard has no ${usageName(0x07, usage)} key.`);
      return k.slot;
    };
    const [sa, sb] = [slotOf(a), slotOf(b)];
    if (sa === sb) throw new ProtocolError('A pair needs two different keys.');
    if (mode !== 'off') return this.changeKeys(0, [], { a: sa, b: sb, mode });
    const table = await this.keyTable(0);
    const records = await this.readRecords(['tapHold']);
    await this.changeKeys(
      0,
      [sa, sb].flatMap((slot) => {
        const t = tripleOf(table, slot);
        if (!isPair(t[0])) return [];
        const usage = keyUsage(pairKeys(t, records)[0]);
        return [
          [slot, usage ? { kind: 'keyboard', usage, modifiers: 0 } : { kind: 'default' }] as const,
        ];
      }),
    );
  }

  // ── Macros ──────────────────────────────────────────────────────────────────────────────────────

  private get macroSlots(): number {
    return this.model.brand === 'NuPhy' ? 32 : 16;
  }
  private get repeatsMacros(): boolean {
    const { brand, repeatFrom } = this.model;
    return brand === 'DrunkDeer' || (repeatFrom !== undefined && this.version >= repeatFrom);
  }
  override getMacroPlayModes(): readonly MacroPlayMode[] {
    return this.repeatsMacros ? ['once', 'repeat'] : ['once'];
  }
  override getMacroLimits(): MacroLimits {
    return macroLimits(this.macroSlots);
  }
  private get macroNames(): string {
    return `${this.layout.id}/${this.profile}/macro-names`;
  }
  private readMacros(): Promise<Uint8Array> {
    return this.s().readBlock(DdCmd.GET_MACRO, this.profile * MACRO_BYTES, MACRO_BYTES);
  }

  override async getMacros(): Promise<Macro[]> {
    const names = (await this.opts.store.get<Record<number, string>>(this.macroNames)) ?? {};
    return decodeMacros(await this.readMacros(), this.macroSlots).macros.map((m) => ({
      ...m,
      ...(names[m.index] ? { name: names[m.index] } : {}),
    }));
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    for (const m of macros) {
      const problems = validateMacro(m, this.getMacroLimits());
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    const next = encodeMacros(macros, this.macroSlots);
    const before = await this.readMacros();
    if (!decodeMacros(before, this.macroSlots).complete)
      throw new ProtocolError(
        'A macro in the keyboard holds something OpenKey cannot show. Change macros in the maker’s app, so nothing gets lost.',
      );
    await this.write([DdCmd.GET_MACRO, DdCmd.SET_MACRO], this.profile * MACRO_BYTES, before, next);
    await this.opts.store.set(
      this.macroNames,
      Object.fromEntries(macros.flatMap((m) => (m.name ? [[m.index, m.name]] : []))),
    );
  }

  // ── Lighting ────────────────────────────────────────────────────────────────────────────────────

  private func(): Promise<Uint8Array> {
    return this.s().readBlock(DdCmd.GET_FUNC, this.profile * FUNC_BYTES, FUNC_BYTES);
  }

  /** Changes the profile's settings; the whole block is sent, as the makers' apps do. */
  private async changeFunc(change: (f: Uint8Array) => void): Promise<void> {
    const before = await this.func();
    const next = before.slice();
    change(next);
    if (sameBytes(before, next)) return;
    await this.s().writeBlock(DdCmd.SET_FUNC, this.profile * FUNC_BYTES, next);
    const after = await this.func();
    const missed = [...next.keys()].filter((i) => next[i] !== before[i] && after[i] !== next[i]);
    if (missed.length)
      throw new ReadbackMismatchError('The keyboard did not keep the setting.', { bytes: missed });
  }

  override getRgbEffects(): EffectCatalog {
    const { brand } = this.model;
    return {
      effects: effectsOf(brand),
      brightness: { min: 0, max: BRIGHTNESS_MAX[brand] },
      speed: { min: 0, max: SPEED_MAX },
      ...(brand === 'DrunkDeer' ? { offEffect: EFFECT_OFF } : {}),
      customEffect: CUSTOM_EFFECT,
    };
  }

  private rgbOf(f: Uint8Array): RgbConfig {
    const effect = f[Func.EFFECT]!;
    return {
      effect,
      brightness: clamp(f[Func.BRIGHTNESS]!, 0, BRIGHTNESS_MAX[this.model.brand]),
      speed: clamp(SPEED_MAX - f[Func.SPEED]!, 0, SPEED_MAX),
      direction: directionsOf(effect)[f[Func.DIRECTION]! ? 1 : 0] ?? 'right',
      colorful: f[Func.COLORFUL] !== 0,
      color: { r: f[Func.COLOR]!, g: f[Func.COLOR + 1]!, b: f[Func.COLOR + 2]! },
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return this.rgbOf(await this.func());
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const catalog = this.getRgbEffects();
    const use = catalog.effects.find((e) => e.id === config.effect)?.controls;
    if (!use) throw new ProtocolError(`Lighting effect ${config.effect} is not offered.`);
    await this.changeFunc((f) => {
      f[Func.EFFECT] = config.effect;
      if (use.brightness) f[Func.BRIGHTNESS] = clamp(config.brightness, 0, catalog.brightness.max);
      if (use.speed) f[Func.SPEED] = SPEED_MAX - clamp(config.speed, 0, SPEED_MAX);
      const at = use.direction.indexOf(config.direction);
      if (use.direction.length) f[Func.DIRECTION] = Math.max(0, at);
      if (use.colorful) f[Func.COLORFUL] = config.colorful ? 1 : 0;
      if (use.color) f.set([config.color.r, config.color.g, config.color.b], Func.COLOR);
    });
    const now = usedRgbFields(await this.getRgbConfig(), catalog);
    if (now.effect !== config.effect)
      throw new ReadbackMismatchError('The keyboard did not keep the lighting effect.');
  }

  private readColors(): Promise<Uint8Array> {
    return this.s().readBlock(DdCmd.GET_KEY_COLORS, this.profile * COLOR_BYTES, COLOR_BYTES);
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const raw = await this.readColors();
    return Object.fromEntries(
      this.matrixSlots.map((i) => [i, { r: raw[i * 3]!, g: raw[i * 3 + 1]!, b: raw[i * 3 + 2]! }]),
    );
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const before = await this.readColors();
    const next = before.slice();
    for (const i of this.matrixSlots) {
      const c = colors[i];
      if (c) next.set([c.r, c.g, c.b], i * 3);
    }
    await this.write(
      [DdCmd.GET_KEY_COLORS, DdCmd.SET_KEY_COLORS],
      this.profile * COLOR_BYTES,
      before,
      next,
    );
    await this.changeFunc((f) => {
      f[Func.EFFECT] = CUSTOM_EFFECT;
      f[Func.BRIGHTNESS] ||= BRIGHTNESS_MAX[this.model.brand];
    });
  }

  override async getLightZones(): Promise<LightZone[]> {
    if (!this.model.zones) return super.getLightZones();
    const f = await this.func();
    return this.model.zones.map(({ id, name, at }) => {
      const [r, g, b] = f.subarray(at + Zone.COLOR, at + Zone.COLOR + 3);
      return { id, name, color: { r: r!, g: g!, b: b! } };
    });
  }

  override async setLightZones(zones: Pick<LightZone, 'id' | 'color'>[]): Promise<void> {
    const known = this.model.zones;
    if (!known) return super.setLightZones(zones);
    await this.changeFunc((f) => {
      for (const { id, color } of zones) {
        const zone = known.find((z) => z.id === id);
        if (!zone) throw new ProtocolError(`This keyboard has no light called ${id}.`);
        const place = zone.at + Zone.COLOR;
        const next = [color.r, color.g, color.b];
        if (sameBytes(f.subarray(place, place + 3), next)) continue;
        f.set(next, place);
        f[zone.at + Zone.COLORFUL] = 0;
      }
    });
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────────

  private get hasSleep(): boolean {
    const { sleep, sleepFrom } = this.model;
    return sleep !== 'none' && !(sleepFrom !== undefined && this.version < sleepFrom);
  }
  /** Minutes until the keyboard sleeps; 0 = never. */
  private sleepOf(f: Uint8Array): number {
    if (this.model.sleep === 'block') return f[Func.SLEEP_OFF] ? 0 : f[Func.SLEEP_MINUTES]!;
    return f[Func.SLEEP]! & 0x80 ? f[Func.SLEEP]! & 0x7f : 0;
  }

  override getSettingsSchema(): SettingsSchema {
    const minutes = new Set(SLEEP_MINUTES);
    if (this.sleepNow) minutes.add(this.sleepNow);
    return {
      pollingRateHz: POLLING_RATES.map(({ hz }) => ({ value: hz, label: `${hz} Hz` })),
      keyResponseTime: STEADYING[this.model.brand],
      ...(this.model.brand === 'DrunkDeer' ? { fnSwitch: WIN_MAC } : {}),
      ...(this.hasSleep
        ? {
            sleepTime: [
              ...[...minutes]
                .sort((a, b) => a - b)
                .map((value) => ({ value, label: `${value} min` })),
              { value: 0, label: 'Never' },
            ],
          }
        : {}),
    };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const f = await this.func();
    const locks = f[Func.LOCKS]!;
    const rate = POLLING_RATES.find((p) => p.code === (f[Func.RATE]! & 0x0f));
    if (this.hasSleep) this.sleepNow = this.sleepOf(f);
    return {
      disableWinKey: (locks & 1) !== 0,
      disableAltTab: (locks & 2) !== 0,
      disableAltF4: (locks & 4) !== 0,
      gameMode: (f[Func.MODE]! & 1) !== 0,
      keyResponseTime: f[Func.MODE]! >> 5,
      ...(rate ? { pollingRateHz: rate.hz } : {}),
      ...(this.model.brand === 'DrunkDeer'
        ? { fnSwitch: (f[Func.SYSTEM]! & 0x0f) === 2 ? 1 : 0 }
        : {}),
      ...(this.hasSleep ? { sleepTime: this.sleepNow! } : {}),
    };
  }

  override async setSystemSettings(s: SystemSettings): Promise<void> {
    const rate = POLLING_RATES.find((p) => p.hz === s.pollingRateHz);
    if (s.pollingRateHz !== undefined && !rate)
      throw new ProtocolError(`${s.pollingRateHz} Hz is not a polling rate of this keyboard.`);
    const settle = s.keyResponseTime;
    if (settle !== undefined && !(settle >= 0 && settle <= 7))
      throw new ProtocolError(`${settle} is not a key response setting of this keyboard.`);
    const sleep = this.hasSleep ? s.sleepTime : undefined;
    if (sleep !== undefined && !(Number.isInteger(sleep) && sleep >= 0 && sleep <= 127))
      throw new ProtocolError(`${sleep} minutes is not a sleep time of this keyboard.`);
    await this.changeFunc((f) => {
      const bit = (at: number, mask: number, on: boolean | undefined) => {
        if (on !== undefined) f[at] = on ? f[at]! | mask : f[at]! & ~mask;
      };
      bit(Func.LOCKS, 1, s.disableWinKey);
      bit(Func.LOCKS, 2, s.disableAltTab);
      bit(Func.LOCKS, 4, s.disableAltF4);
      bit(Func.MODE, 1, s.gameMode);
      if (settle !== undefined) f[Func.MODE] = (f[Func.MODE]! & 0x1f) | (settle << 5);
      if (rate) f[Func.RATE] = (f[Func.RATE]! & 0xf0) | rate.code;
      if (s.fnSwitch !== undefined && this.model.brand === 'DrunkDeer')
        f[Func.SYSTEM] = (f[Func.SYSTEM]! & 0xf0) | (s.fnSwitch ? 2 : 1);
      if (sleep === undefined || sleep === this.sleepOf(f)) return;
      if (this.model.sleep === 'block') {
        f[Func.SLEEP_OFF] = sleep ? 0 : 1;
        if (sleep) f[Func.SLEEP_MINUTES] = sleep;
      } else f[Func.SLEEP] = sleep ? 0x80 | sleep : f[Func.SLEEP]! & 0x7f;
    });
    if (sleep !== undefined) this.sleepNow = sleep;
  }

  override async getPollingRate(): Promise<number> {
    const hz = (await this.getSystemSettings()).pollingRateHz;
    if (!hz) throw new ProtocolError('The keyboard named a polling rate OpenKey does not know.');
    return hz;
  }
  override setPollingRate(hz: number): Promise<void> {
    return this.setSystemSettings({ pollingRateHz: hz });
  }
  override async getGameMode(): Promise<boolean> {
    return (await this.getSystemSettings()).gameMode!;
  }
  override setGameMode(gameMode: boolean): Promise<void> {
    return this.setSystemSettings({ gameMode });
  }

  // ── Switches ────────────────────────────────────────────────────────────────────────────────────

  /** Duck-typed: what the switches accept, for the actuation editor. */
  readonly travelMm: KeyTravel = { full: TRAVEL_MM, min: 0.1, max: TRAVEL_MM, step: 0.02 };
  readonly continuousRt = true;
  readonly deadZoneRangeMm = { min: 0, max: 0.5 };

  private async switches(): Promise<SwitchTable> {
    const bytes = await this.s().readBlock(
      DdCmd.GET_TRIGGER,
      this.profile * SwitchTable.BYTES,
      SwitchTable.BYTES,
    );
    return new SwitchTable(bytes, this.model.brand, this.old);
  }

  private async changeSwitches(change: (t: SwitchTable) => void): Promise<void> {
    const t = await this.switches();
    const before = t.bytes.slice();
    change(t);
    await this.write(
      [DdCmd.GET_TRIGGER, DdCmd.SET_TRIGGER],
      this.profile * SwitchTable.BYTES,
      before,
      t.bytes,
    );
  }

  /** Duck-typed, one entry per key number. */
  async getActuations(): Promise<DrunkDeerActuation[]> {
    const t = await this.switches();
    const { fromStep } = travelScale(this.travelMm);
    const show = (mm: number) => Math.max(1, fromStep(Math.round(mm / this.travelMm.step)));
    return Array.from({ length: MATRIX_KEYS }, (_, slot) => {
      const k = t.get(slot);
      return {
        actuationPoint: show(k.point),
        rtDown: k.mode ? show(k.press) : 0,
        rtUp: k.mode ? show(k.release) : 0,
        continuous: k.mode === 2,
      };
    });
  }

  /** Duck-typed. A distance that still reads as before keeps its exact value. */
  async setActuations(changes: Record<number, DrunkDeerActuation>): Promise<void> {
    const before = await this.getActuations();
    const scale = travelScale(this.travelMm);
    const mm = (v: number) => scale.mm(clamp(scale.toStep(v), 1, scale.max));
    await this.changeSwitches((t) => {
      for (const [key, v] of Object.entries(changes)) {
        const slot = Number(key);
        const now = before[slot];
        if (!now) throw new ProtocolError(`This keyboard has no key ${key}.`);
        if (v.actuationPoint !== now.actuationPoint)
          t.setPoint(slot, Math.max(this.travelMm.min, mm(v.actuationPoint)));
        const on = v.rtDown > 0 || v.rtUp > 0;
        t.setMode(slot, !on ? 0 : v.continuous ? 2 : 1);
        if (!on) continue;
        const own = t.get(slot);
        const [press, release] = [v.rtDown || v.rtUp, v.rtUp || v.rtDown];
        const kept = (value: number, was: number, exact: number) =>
          value === was || (was === 0 && scale.toStep(value) === Math.round(exact / 0.02))
            ? exact
            : mm(value);
        t.setRapid(slot, kept(press, now.rtDown, own.press), kept(release, now.rtUp, own.release));
      }
    });
  }

  /** Duck-typed: the dead zones most keys have. */
  async getGlobalDb(): Promise<{
    globalTouchTravelMm: number;
    pressDeadMm: number;
    releaseDeadMm: number;
  }> {
    const t = await this.switches();
    const usual = (of: 'point' | 'pressDead' | 'releaseDead') => {
      const counts = new Map<number, number>();
      for (const slot of this.matrixSlots) {
        const v = t.get(slot)[of];
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    };
    return {
      globalTouchTravelMm: usual('point'),
      pressDeadMm: usual('pressDead'),
      releaseDeadMm: usual('releaseDead'),
    };
  }

  async setGlobalDb(db: { pressDeadMm: number; releaseDeadMm: number }): Promise<void> {
    const { max } = this.deadZoneRangeMm;
    if (![db.pressDeadMm, db.releaseDeadMm].every((v) => v >= 0 && v <= max))
      throw new ProtocolError(`The dead zones of this keyboard go up to ${max} mm.`);
    await this.changeSwitches((t) => {
      for (const slot of this.matrixSlots) t.setDeadZones(slot, db.pressDeadMm, db.releaseDeadMm);
    });
  }
}
