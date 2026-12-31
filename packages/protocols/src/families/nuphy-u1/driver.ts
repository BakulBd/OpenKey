import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  actionsEqual,
  clamp,
  configurable,
  emptyCapabilities,
  feature,
  layerIdAt,
  layerIndex,
  usageName,
  validateMacro,
  encodes,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyAction,
  KeyActionKind,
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
import { Mutex } from '../common/mutex.js';
import {
  BRIGHTNESS_MAX,
  CUSTOM_EFFECT,
  Cmd,
  LIGHT_BYTES,
  LIGHT_BYTES_WITH_SHAPE,
  Light,
  MACROS,
  MACRO_BYTES,
  MODES,
  NUPHY_U1_PROTOCOL_ID,
  SPEED_MAX,
  directionsOf,
  effectsOf,
  shownEffect,
  storedEffect,
} from './constants.js';
import {
  RECORDS,
  RECORD_KINDS,
  RECORD_NAMES,
  RecordStore,
  decodeKey,
  decodePlain,
  encodePlain,
  functionsOf,
  isRecordAction,
  keyUsage,
  recordBytes,
  recordOf,
  word,
} from './keys.js';
import type { RecordBytes, RecordKind } from './keys.js';
import { MACRO_LIMITS, decodeMacros, encodeMacros } from './macros.js';
import { drawnLayout, hasFeature } from './models.js';
import type { DrawnKey, NuPhyU1Model } from './models.js';
import { NuPhyU1Session } from './session.js';
import type { Block, NuPhyU1SessionOptions } from './session.js';

export type PairMode = 'last-input' | 'neutral' | 'key-a' | 'key-b';
export interface KeyPairSetting {
  a: number;
  b: number;
  mode: PairMode;
}
/** What each of the two records says: 1 = this key counts. */
const PAIR_PRIORITY: Record<PairMode, readonly [number, number]> = {
  'last-input': [1, 1],
  neutral: [0, 0],
  'key-a': [1, 0],
  'key-b': [0, 1],
};
const RECORD_COMMANDS: Record<RecordKind, [get: number, set: number]> = {
  pair: [Cmd.GET_PAIRS, Cmd.SET_PAIRS],
  tapHold: [Cmd.GET_TAP, Cmd.SET_TAP],
  toggle: [Cmd.GET_TOGGLE, Cmd.SET_TOGGLE],
};
const SOURCE = 'NuPhy’s own web app (NuPhyIO)';
const STEADYING = ['Low', 'Medium', 'High'].map((label, i) => ({ value: i + 1, label }));
const SLEEP_MINUTES = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120];
/** One entry of a colour write: light number, then red, green and blue. */
const COLOR_ENTRY = 4;
const COLOR_READ_CHUNK = 54;

const sameBytes = (a: ArrayLike<number>, b: ArrayLike<number>): boolean =>
  a.length === b.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

/**
 * NuPhy keyboards with ordinary switches (Air V3, Kick75, Halo, Node): two modes, Mac and Windows,
 * with their own keys, macros and lighting. Everything is readable, so every write is read back.
 */
export class NuPhyU1Driver extends BaseKeyboardDriver {
  readonly protocolId = NUPHY_U1_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: NuPhyU1Session | null = null;
  private readonly lock = new Mutex();
  private firmware: string | null = null;
  private mode = 0;
  private layers = 4;
  private keyCount = 0;
  private layout: KeyboardLayout;
  private readonly factory = new Map<number, number[]>();
  private sleepNow: number | undefined;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly model: NuPhyU1Model,
    private readonly drawing: readonly DrawnKey[],
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
      session?: NuPhyU1SessionOptions;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = drawnLayout(model, drawing, null);
  }

  /**
   * One job at a time, each with a new scramble key and the mode the keyboard is in now: its switch
   * for Mac and Windows may have been moved.
   */
  private with<T>(job: (s: NuPhyU1Session) => Promise<T>): Promise<T> {
    return this.lock.run(async () => {
      const s = this.session;
      if (!s) throw new ProtocolError('Not connected');
      await s.handshake();
      const base = await s.base();
      this.mode = base.mode;
      this.layers = Math.min(base.layersPerMode, 4);
      this.keyCount = base.keyCount;
      return job(s);
    });
  }

  async connect(): Promise<void> {
    this.session = new NuPhyU1Session(await this.opts.open(this.iface), this.opts.session);
    await this.with(async (s) => {
      this.firmware = await s.firmware();
      // The drawing shows Windows mode.
      const table = await this.table(s, Cmd.GET_DEFAULT_KEYS, this.layers);
      this.layout = drawnLayout(this.model, this.drawing, table);
    });
    await this.getSystemSettings();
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
    return this.layout.keys.flatMap((k) => (k.slot >= 0 ? [k.slot] : []));
  }
  private get lights(): number[] {
    return this.layout.keys.flatMap((k) => (k.light === null ? [] : [k.light]));
  }
  private has(feature: 'custom' | 'shapes' | 'tapHold' | 'toggle'): boolean {
    return hasFeature(this.model[feature], this.firmware);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: this.layout.name,
      profileId: this.layout.id,
      identity: this.group.identity,
      firmware: {
        version: this.firmware,
        source: 'answer to 55 A1',
        confidence: this.firmware ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'NuPhy (55/AA, scrambled)' },
      battery: null,
      fields: [
        {
          key: 'profile',
          label: 'Active mode',
          value: MODES[this.mode] ?? '?',
          confidence: Evidence.OBSERVED,
          source: 'answer to 55 A0',
        },
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const write = (extra: Parameters<typeof configurable>[3] = {}) =>
      configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: SOURCE,
        ...extra,
      });
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: SOURCE,
    });
    c.keymap = write({
      note: 'Every write is read back. Changes apply to the mode the keyboard is in, Mac or Windows.',
    });
    c.fnLayer = write({ value: `${this.layers - 1} more layers` });
    c.macros = write({ note: 'Keys and mouse buttons. All macros of a mode share 2 KB.' });
    c.rgb = write();
    if (this.has('custom')) c.perKeyRgb = write({ value: `${this.lights.length} keys` });
    if (this.model.side)
      c.lightZones = write({ note: 'Giving this light a colour turns its rainbow off.' });
    c.winLock = write();
    c.altLocks = write();
    c.keyResponse = write({
      note: 'How long the keyboard waits for a key to settle. Lower is faster.',
    });
    c.sleep = write();
    c.socd = write();
    if (this.has('tapHold') || this.has('toggle'))
      c.advancedKeys = write({ note: 'Tap or hold, on/off keys and key pairs.' });
    if (this.layout.keys.some((k) => k.label === '↺'))
      c.encoder = write({
        value: 'Turn left, press, turn right on every layer',
        note: 'Shown as ↺ ● ↻ on the knob in the keymap.',
      });
    c.profiles = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.INFERRED,
      value: 'Mac and Windows mode (switched on the keyboard)',
      source: SOURCE,
    });
    return c;
  }

  // ── Keys ────────────────────────────────────────────────────────────────────────────────────────

  override getLayerIds(): readonly LayerId[] {
    return Array.from({ length: this.layers }, (_, n) => layerIdAt(n));
  }
  override getLayerLabel(layer: LayerId): string | undefined {
    const n = layerIndex(layer);
    return n ? `Fn ${n}` : undefined;
  }
  override canAssign(action: KeyAction): boolean {
    return encodes(action, (a) => encodePlain(a, MACROS, this.layers));
  }
  override getKeyActionKinds(): readonly KeyActionKind[] {
    return [
      'default',
      'disabled',
      'keyboard',
      'consumer',
      'mouse',
      'macro',
      'layer',
      ...(this.has('tapHold') ? (['tap-hold'] as const) : []),
      ...(this.has('toggle') ? (['key-toggle'] as const) : []),
      'special',
    ];
  }
  override getSpecialActions(layer: LayerId = 'base'): readonly { code: number; label: string }[] {
    return functionsOf(layer === 'base');
  }

  /** Key codes of one layer; `layer` counts through both modes. */
  private async table(s: NuPhyU1Session, cmd: number, layer: number): Promise<number[]> {
    const bytes = await s.read(cmd, layer * this.keyCount * 2, this.keyCount * 2);
    return Array.from({ length: this.keyCount }, (_, i) => word(bytes, i * 2));
  }
  private place = (layer: number): number => this.mode * this.layers + layer;

  private async factoryTable(s: NuPhyU1Session, layer: number): Promise<number[]> {
    const at = this.place(layer);
    const known = this.factory.get(at) ?? (await this.table(s, Cmd.GET_DEFAULT_KEYS, at));
    this.factory.set(at, known);
    return known;
  }

  private async records(
    s: NuPhyU1Session,
    kinds: readonly RecordKind[] = RECORD_NAMES,
  ): Promise<RecordBytes> {
    const out: RecordBytes = {
      pair: new Uint8Array(),
      tapHold: new Uint8Array(),
      toggle: new Uint8Array(),
    };
    for (const kind of RECORD_NAMES) {
      const { size, bytes } = RECORD_KINDS[kind];
      out[kind] = kinds.includes(kind)
        ? await s.read(RECORD_COMMANDS[kind][0], this.mode * bytes, size * RECORDS)
        : new Uint8Array(size * RECORDS);
    }
    return out;
  }

  override getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const n = layerIndex(layer);
    return this.with(async (s) => {
      const factory = await this.factoryTable(s, n);
      const table = await this.table(s, Cmd.GET_KEYS, this.place(n));
      const used = new Set(this.slots.map((slot) => recordOf(table[slot]!)?.kind));
      const records = await this.records(
        s,
        RECORD_NAMES.filter((k) => used.has(k)),
      );
      const state: KeymapState & { factory: Record<number, KeyAction> } = {
        layer,
        slots: {},
        factory: {},
        provenance: 'device',
      };
      for (const { slot, usage } of this.layout.keys) {
        if (slot < 0) continue;
        const [now, own] = [table[slot]!, factory[slot]!];
        state.slots[slot] = now === own ? { kind: 'default' } : decodeKey(now, records);
        if (keyUsage(own) !== usage || !usage) state.factory[slot] = decodePlain(own);
      }
      return state;
    });
  }

  override setKeymap(state: KeymapState): Promise<void> {
    return this.with((s) =>
      this.changeKeys(
        s,
        layerIndex(state.layer),
        Object.entries(state.slots).map(([slot, action]) => [Number(slot), action]),
      ),
    );
  }

  /**
   * Changes only the keys given. Records are filled before a key points at them, and a key that
   * leaves a pair frees its partner too.
   */
  private async changeKeys(
    s: NuPhyU1Session,
    layer: number,
    actions: readonly (readonly [slot: number, action: KeyAction])[],
    pair?: { a: number; b: number; mode: PairMode },
  ): Promise<void> {
    const factory = await this.factoryTable(s, layer);
    const all: number[][] = [];
    for (let n = 0; n < this.layers; n++)
      all.push(await this.table(s, Cmd.GET_KEYS, this.place(n)));
    const before = all[layer];
    if (!before) throw new ProtocolError(`This keyboard has no layer ${layer}.`);
    const next = before.slice();
    const records = await this.records(s);
    const store = new RecordStore(records, all.flat());
    const leavePair = (slot: number) => {
      const at = recordOf(next[slot]!);
      if (at?.kind !== 'pair') return;
      const partner = next.findIndex((code, i) => {
        const other = recordOf(code);
        return (
          i !== slot &&
          other?.kind === 'pair' &&
          recordBytes(records, 'pair', other.id)[2] === at.id
        );
      });
      if (partner < 0) return;
      const code = next[partner]!;
      store.release(code);
      next[partner] =
        word(recordBytes(records, 'pair', recordOf(code)!.id), 0) || factory[partner]!;
    };

    for (const [slot, action] of actions) {
      if (!this.slots.includes(slot)) throw new ProtocolError(`This keyboard has no key ${slot}.`);
      const now = next[slot]!;
      const own = factory[slot]!;
      const same =
        action.kind === 'default'
          ? now === own
          : action.kind === 'raw'
            ? now === (action.bytes[0]! << 8) + action.bytes[1]!
            : actionsEqual(action, decodeKey(now, records));
      if (same) continue;
      if (
        (action.kind === 'tap-hold' && !this.has('tapHold')) ||
        (action.kind === 'key-toggle' && !this.has('toggle'))
      )
        throw new ProtocolError('This firmware does not have that function yet. Update it first.');
      leavePair(slot);
      store.release(now);
      next[slot] =
        action.kind === 'default'
          ? own
          : isRecordAction(action)
            ? store.encode(action)
            : encodePlain(action, MACROS, this.layers);
    }

    if (pair) {
      const plain = (slot: number) => {
        leavePair(slot);
        const code = next[slot]!;
        store.release(code);
        // A key with another special function goes into the pair as the key it is from the factory.
        return keyUsage(code) === null ? factory[slot]! : code;
      };
      const [a, b] = [plain(pair.a), plain(pair.b)];
      [next[pair.a], next[pair.b]] = store.pair(a, b, PAIR_PRIORITY[pair.mode]);
    }

    for (const kind of RECORD_NAMES)
      await this.write(
        s,
        RECORD_COMMANDS[kind],
        this.mode * RECORD_KINDS[kind].bytes,
        records[kind],
        store.next[kind],
      );
    const bytes = (codes: readonly number[]) =>
      Uint8Array.from(codes.flatMap((code) => [code >> 8, code & 0xff]));
    await this.write(
      s,
      [Cmd.GET_KEYS, Cmd.SET_KEYS],
      this.place(layer) * this.keyCount * 2,
      bytes(before),
      bytes(next),
    );
  }

  /** Writes the packets that changed and reads the block back. */
  private async write(
    s: NuPhyU1Session,
    [get, set]: readonly [get: number, set: number],
    at: number,
    before: Uint8Array,
    next: Uint8Array,
    block: Block = {},
  ): Promise<void> {
    if (sameBytes(before, next)) return;
    await s.write(set, at, next, block, before);
    const after = await s.read(get, at, next.length, block);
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
  getSocdPairs(): Promise<KeyPairSetting[]> {
    return this.with(async (s) => {
      const table = await this.table(s, Cmd.GET_KEYS, this.place(0));
      const ids = this.slots.flatMap((slot) => {
        const r = recordOf(table[slot]!);
        return r?.kind === 'pair' ? [r.id] : [];
      });
      if (!ids.length) return [];
      const all = await this.records(s, ['pair']);
      const done = new Set<number>();
      return ids.flatMap((id) => {
        const own = recordBytes(all, 'pair', id);
        const partner = own[2]!;
        if (done.has(id) || !ids.includes(partner)) return [];
        done.add(partner);
        const other = recordBytes(all, 'pair', partner);
        const [a, b] = [keyUsage(word(own, 0)), keyUsage(word(other, 0))];
        const mode = (Object.keys(PAIR_PRIORITY) as PairMode[]).find((m) =>
          sameBytes(PAIR_PRIORITY[m], [own[3]!, other[3]!]),
        );
        return a && b && mode ? [{ a, b, mode }] : [];
      });
    });
  }

  /** Duck-typed: makes two keys (HID usages) a pair, or with `off` ordinary keys again. */
  setSocdPair(a: number, b: number, mode: PairMode | 'off'): Promise<void> {
    const slotOf = (usage: number) => {
      const k = this.layout.keys.find((x) => x.usage === usage && x.slot >= 0);
      if (!k) throw new ProtocolError(`This keyboard has no ${usageName(0x07, usage)} key.`);
      return k.slot;
    };
    return this.with(async (s) => {
      const [sa, sb] = [slotOf(a), slotOf(b)];
      if (sa === sb) throw new ProtocolError('A pair needs two different keys.');
      if (mode !== 'off') return this.changeKeys(s, 0, [], { a: sa, b: sb, mode });
      const table = await this.table(s, Cmd.GET_KEYS, this.place(0));
      const records = await this.records(s, ['pair']);
      return this.changeKeys(
        s,
        0,
        [sa, sb].flatMap((slot) => {
          const r = recordOf(table[slot]!);
          if (r?.kind !== 'pair') return [];
          const usage = keyUsage(word(recordBytes(records, 'pair', r.id), 0));
          return [
            [
              slot,
              usage ? { kind: 'keyboard', usage, modifiers: 0 } : { kind: 'default' },
            ] as const,
          ];
        }),
      );
    });
  }

  // ── Macros ──────────────────────────────────────────────────────────────────────────────────────

  override getMacroPlayModes(): readonly MacroPlayMode[] {
    return ['once'];
  }
  override getMacroLimits(): MacroLimits {
    return MACRO_LIMITS;
  }
  private get macroNames(): string {
    return `${this.layout.id}/${this.mode}/macro-names`;
  }

  override getMacros(): Promise<Macro[]> {
    return this.with(async (s) => {
      const names = (await this.opts.store.get<Record<number, string>>(this.macroNames)) ?? {};
      const bytes = await s.read(Cmd.GET_MACRO, this.mode * MACRO_BYTES, MACRO_BYTES);
      return decodeMacros(bytes).macros.map((m) => ({
        ...m,
        ...(names[m.index] ? { name: names[m.index] } : {}),
      }));
    });
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    for (const m of macros) {
      const problems = validateMacro(m, MACRO_LIMITS);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    const next = encodeMacros(macros);
    await this.with(async (s) => {
      const at = this.mode * MACRO_BYTES;
      const before = await s.read(Cmd.GET_MACRO, at, MACRO_BYTES);
      if (!decodeMacros(before).complete)
        throw new ProtocolError(
          'A macro in the keyboard holds something OpenKey cannot show. Change macros in NuPhyIO, so nothing gets lost.',
        );
      await this.write(s, [Cmd.GET_MACRO, Cmd.SET_MACRO], at, before, next);
      await this.opts.store.set(
        this.macroNames,
        Object.fromEntries(macros.flatMap((m) => (m.name ? [[m.index, m.name]] : []))),
      );
    });
  }

  // ── Lighting ────────────────────────────────────────────────────────────────────────────────────

  private readLight(s: NuPhyU1Session): Promise<Uint8Array> {
    const bytes = this.has('shapes') ? LIGHT_BYTES_WITH_SHAPE : LIGHT_BYTES;
    return s.read(Cmd.GET_LIGHT, 0, bytes, { mode: this.mode });
  }

  /** Changes the lighting of the active mode, one run of changed bytes at a time. */
  private async changeLight(s: NuPhyU1Session, change: (f: Uint8Array) => void): Promise<void> {
    const before = await this.readLight(s);
    const next = before.slice();
    change(next);
    for (let from = 0; from < next.length; from++) {
      if (next[from] === before[from]) continue;
      let to = from + 1;
      while (to < next.length && next[to] !== before[to]) to++;
      await s.write(Cmd.SET_LIGHT, from, next.subarray(from, to), { mode: this.mode });
      from = to;
    }
    const after = await this.readLight(s);
    const missed = [...next.keys()].filter((i) => next[i] !== before[i] && after[i] !== next[i]);
    if (missed.length)
      throw new ReadbackMismatchError('The keyboard did not keep the lighting.', { bytes: missed });
  }

  override getRgbEffects(): EffectCatalog {
    const custom = this.has('custom');
    return {
      effects: effectsOf({
        identify: !this.model.noIdentify,
        custom,
        shapes: this.has('shapes'),
      }),
      brightness: { min: 0, max: BRIGHTNESS_MAX },
      speed: { min: 0, max: SPEED_MAX },
      ...(custom ? { customEffect: CUSTOM_EFFECT } : {}),
    };
  }

  override getRgbConfig(): Promise<RgbConfig> {
    return this.with(async (s) => {
      const f = await this.readLight(s);
      const shape = f[Light.EFFECT] === storedEffect(100).effect && f.length > LIGHT_BYTES;
      const color = shape ? Light.SHAPE_COLOR : Light.COLOR;
      const effect = f[Light.EFFECT]!;
      return {
        effect: shape ? shownEffect(effect, f[Light.SHAPE]!) : effect,
        brightness: clamp(f[Light.BRIGHTNESS]!, 0, BRIGHTNESS_MAX),
        speed: clamp(SPEED_MAX - f[shape ? Light.SHAPE_SPEED : Light.SPEED]!, 0, SPEED_MAX),
        direction: directionsOf(effect)[f[Light.DIRECTION]! ? 1 : 0] ?? 'right',
        colorful: f[Light.COLORFUL] !== 0,
        color: { r: f[color]!, g: f[color + 1]!, b: f[color + 2]! },
      };
    });
  }

  override setRgbConfig(config: RgbConfig): Promise<void> {
    const use = this.getRgbEffects().effects.find((e) => e.id === config.effect)?.controls;
    if (!use)
      return Promise.reject(
        new ProtocolError(`Lighting effect ${config.effect} is not offered on this keyboard.`),
      );
    const { effect, shape } = storedEffect(config.effect);
    return this.with((s) =>
      this.changeLight(s, (f) => {
        f[Light.EFFECT] = effect;
        if (shape !== undefined) f[Light.SHAPE] = shape;
        if (use.brightness) f[Light.BRIGHTNESS] = clamp(config.brightness, 0, BRIGHTNESS_MAX);
        if (use.speed)
          f[shape === undefined ? Light.SPEED : Light.SHAPE_SPEED] =
            SPEED_MAX - clamp(config.speed, 0, SPEED_MAX);
        if (use.direction.length)
          f[Light.DIRECTION] = Math.max(0, use.direction.indexOf(config.direction));
        if (use.colorful) f[Light.COLORFUL] = config.colorful ? 1 : 0;
        if (use.color)
          f.set(
            [config.color.r, config.color.g, config.color.b],
            shape === undefined ? Light.COLOR : Light.SHAPE_COLOR,
          );
      }),
    );
  }

  private async readColors(s: NuPhyU1Session): Promise<PerKeyRgb> {
    const count = Math.max(...this.lights) + 1;
    const b = await s.read(Cmd.GET_KEY_COLORS, 0, count * 3, { chunk: COLOR_READ_CHUNK });
    return Object.fromEntries(
      this.lights.map((i) => [i, { r: b[i * 3]!, g: b[i * 3 + 1]!, b: b[i * 3 + 2]! }]),
    );
  }

  override getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.has('custom')) return super.getPerKeyRgb();
    return this.with((s) => this.readColors(s));
  }

  override setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.has('custom')) return super.setPerKeyRgb(colors);
    return this.with(async (s) => {
      await this.changeLight(s, (f) => {
        f[Light.EFFECT] = CUSTOM_EFFECT;
        f[Light.BRIGHTNESS] ||= BRIGHTNESS_MAX;
      });
      const before = await this.readColors(s);
      const wanted = this.lights.filter((i) => {
        const [now, next] = [before[i]!, colors[i]];
        return next && (now.r !== next.r || now.g !== next.g || now.b !== next.b);
      });
      if (!wanted.length) return;
      const entries = wanted.flatMap((i) => [i, colors[i]!.r, colors[i]!.g, colors[i]!.b]);
      await s.write(Cmd.SET_KEY_COLORS, 0, Uint8Array.from(entries), {
        mode: this.mode,
        chunk: COLOR_ENTRY * 14,
      });
      const after = await this.readColors(s);
      const missed = wanted.filter((i) => {
        const [now, next] = [after[i]!, colors[i]!];
        return now.r !== next.r || now.g !== next.g || now.b !== next.b;
      });
      if (missed.length)
        throw new ReadbackMismatchError('The keyboard did not keep all key colours.', {
          lights: missed,
        });
    });
  }

  override getLightZones(): Promise<LightZone[]> {
    const { side } = this.model;
    if (!side) return super.getLightZones();
    return this.with(async (s) => {
      const f = await this.readLight(s);
      const [r, g, b] = f.subarray(Light.SIDE_COLOR, Light.SIDE_COLOR + 3);
      return [{ id: 'side', name: side, color: { r: r!, g: g!, b: b! } }];
    });
  }

  override setLightZones(zones: Pick<LightZone, 'id' | 'color'>[]): Promise<void> {
    if (!this.model.side) return super.setLightZones(zones);
    return this.with((s) =>
      this.changeLight(s, (f) => {
        for (const { id, color } of zones) {
          if (id !== 'side') throw new ProtocolError(`This keyboard has no light called ${id}.`);
          const next = [color.r, color.g, color.b];
          if (sameBytes(f.subarray(Light.SIDE_COLOR, Light.SIDE_COLOR + 3), next)) continue;
          f.set(next, Light.SIDE_COLOR);
          f[Light.SIDE_COLORFUL] = 0;
        }
      }),
    );
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────────

  override getSettingsSchema(): SettingsSchema {
    const minutes = new Set(SLEEP_MINUTES);
    if (this.sleepNow) minutes.add(this.sleepNow);
    return {
      keyResponseTime: STEADYING,
      sleepTime: [
        ...[...minutes].sort((a, b) => a - b).map((value) => ({ value, label: `${value} min` })),
        { value: 0, label: 'Never' },
      ],
    };
  }

  override getSystemSettings(): Promise<SystemSettings> {
    return this.with(async (s) => {
      const f = await s.read(Cmd.GET_FUNC, 0, 4, { mode: this.mode });
      const [on, minutes = 0] = await s.read(Cmd.GET_SLEEP, 0, 4);
      this.sleepNow = on ? minutes : 0;
      return {
        keyResponseTime: clamp(f[0]!, 1, 3),
        disableWinKey: f[1] !== 0,
        disableAltF4: f[2] !== 0,
        disableAltTab: f[3] !== 0,
        sleepTime: this.sleepNow,
      };
    });
  }

  override setSystemSettings(settings: SystemSettings): Promise<void> {
    const { keyResponseTime: settle, sleepTime: sleep } = settings;
    if (settle !== undefined && ![1, 2, 3].includes(settle))
      return Promise.reject(
        new ProtocolError(`${settle} is not a key response setting of this keyboard.`),
      );
    if (sleep !== undefined && !(Number.isInteger(sleep) && sleep >= 0 && sleep <= 255))
      return Promise.reject(
        new ProtocolError(`${sleep} minutes is not a sleep time of this keyboard.`),
      );
    return this.with(async (s) => {
      const block = { mode: this.mode };
      const func = await s.read(Cmd.GET_FUNC, 0, 4, block);
      const next = func.slice();
      if (settle !== undefined) next[0] = settle;
      [settings.disableWinKey, settings.disableAltF4, settings.disableAltTab].forEach((on, i) => {
        if (on !== undefined) next[i + 1] = on ? 1 : 0;
      });
      await this.write(s, [Cmd.GET_FUNC, Cmd.SET_FUNC], 0, func, next, block);
      if (sleep === undefined) return;
      const now = await s.read(Cmd.GET_SLEEP, 0, 4);
      const then = now.slice();
      then[0] = sleep ? 1 : 0;
      if (sleep) {
        then[1] = sleep;
        // Deep sleep comes after light sleep, never before it.
        then[2] = Math.max(then[2]!, sleep);
      }
      await this.write(s, [Cmd.GET_SLEEP, Cmd.SET_SLEEP], 0, now, then);
      this.sleepNow = sleep;
    });
  }
}
