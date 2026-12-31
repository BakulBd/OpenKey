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
  EffectCatalog,
  KeyAction,
  KeyActionKind,
  KeyTravel,
  KeyboardLayout,
  KeymapState,
  LayerId,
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
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  Cmd,
  EFFECTS_MAX,
  EFFECT_OFF,
  LEDS_PER_PACKET,
  LEVEL_MAX,
  MAIN_AREA,
  PHOTONLINK_PROTOCOL_ID,
  PHOTONLINK_SOURCE,
  POLLING_RATES,
  Power,
  READ,
  SLEEP_MINUTES,
  Sub,
  Switch,
  WRITE,
  effectsOf,
} from './constants.js';
import {
  KeyCode,
  KeyType,
  PAIR_DELAY_AT,
  SPECIAL_ACTIONS,
  decodeEntry,
  encodeAction,
  isRecord,
  macroOf,
  pairBytes,
  pairMode,
  pairPlaces,
  parseRecord,
  playOf,
  sameKey,
  usageCode,
} from './keys.js';
import type { Entry, MacroPlay, PairMode } from './keys.js';
import { STEPS_PER_PACKET, STEP_BYTES, decodeSteps, encodeSteps, macroLimits } from './macros.js';
import type { MacroStorage } from './macros.js';
import { FN, photonLinkLayout, placeOf, slotOf } from './models.js';
import type { PhotonLinkModel } from './models.js';
import { PhotonLinkSession, bytes16, u16 } from './session.js';
import type { PhotonLinkInfo } from './session.js';

/** In OpenKey's 0–255 distances. */
export interface PhotonLinkActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
  /** No key at this place of the matrix. */
  locked?: true;
}

/** Where a key's switch settings are in a packet; the same for asking, writing and the answer. */
const At = {
  RAPID: 6,
  TRAVEL: 9,
  TOP_DEAD: 11,
  BOTTOM_DEAD: 13,
  RAPID_START: 19,
  RAPID_PRESS: 21,
  RAPID_RELEASE: 23,
  /** How far the switch goes. */
  FULL: 25,
  END: 30,
} as const;
/** Travel of the WIN 60 SE's switches, until the keyboard says its own. */
const FULL_MM = 3.4;
const STEP_MM = 0.02;

interface Light {
  on: boolean;
  mode: number;
  direction: number;
  brightness: number;
  speed: number;
}
interface LightGlobal {
  flags: number;
  sleep: number;
}

const rgbBytes = ({ r, g, b }: Rgb): number[] => [r, g, b];

export class PhotonLinkDriver extends BaseKeyboardDriver {
  readonly protocolId = PHOTONLINK_PROTOCOL_ID;
  readonly transport: TransportMode;
  private readonly layout: KeyboardLayout;
  private session: PhotonLinkSession | null = null;
  private info: PhotonLinkInfo | null = null;
  private profile: number | null = null;
  private mac = false;
  private storage: MacroStorage | null = null;
  private effects = 0;
  private colors = 0;
  /** The lights of each key: row, column and position in one byte each. Empty when not known. */
  private leds = new Map<number, number[][]>();
  private sleepNow: number | undefined;
  /** Duck-typed: what the switches accept, for the actuation editor. */
  travelMm: KeyTravel = { full: FULL_MM, min: 0.1, max: FULL_MM, step: STEP_MM };

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly model: PhotonLinkModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
      timeoutMs?: number;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = photonLinkLayout(model);
  }

  private s(): PhotonLinkSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  async connect(): Promise<void> {
    const s = new PhotonLinkSession(
      await this.opts.open(this.iface),
      this.opts.timeoutMs === undefined ? {} : { timeoutMs: this.opts.timeoutMs },
    );
    this.session = s;
    const info = await s.sync();
    if (!info.running)
      throw new ProtocolError(
        'The keyboard is waiting for new firmware. Plug it in again to leave this mode.',
      );
    const { rows, cols, brand, model } = this.model;
    if (info.rows !== rows || info.cols !== cols)
      throw new ProtocolError(
        `This keyboard has ${info.rows} × ${info.cols} key places; the ${brand} ${model} OpenKey knows has ${rows} × ${cols}. Nothing was changed.`,
      );
    this.info = info;
    // Firmware that does not know one of these questions stays silent: that part is then left out.
    const ask = async <T>(work: () => Promise<T>): Promise<T | null> => {
      try {
        return await work();
      } catch (e) {
        if (e instanceof TimeoutError) return null;
        throw e;
      }
    };
    this.mac = (await ask(() => s.isMac())) ?? false;
    this.profile = await ask(() => s.getSwitch(Switch.PROFILE));
    this.storage = await ask(async () => {
      const r = await s.request(Cmd.KEY, Sub.KEY_MACRO, READ, 0);
      return r[5] && r[6] ? { unitMs: r[5], slots: r[6], steps: u16(r, 7) } : null;
    });
    await ask(() => this.readTravel());
    await ask(() => this.readLights());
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
  private place(slot: number): [row: number, col: number] {
    if (!this.slots.includes(slot)) throw new ProtocolError(`This keyboard has no key ${slot}.`);
    return placeOf(this.model, slot);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const { brand, model } = this.model;
    const field = (key: string, label: string, value: string) => ({
      key,
      label,
      value,
      confidence: Evidence.OBSERVED,
      source: 'answer of the keyboard',
    });
    return {
      model: `${brand} ${model}`,
      profileId: this.layout.id,
      identity: this.group.identity,
      firmware: {
        version: this.info?.firmware ?? null,
        source: 'answer to 01 01',
        confidence: this.info ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'PhotonLink (AULA A HUB)' },
      battery: null,
      fields: [
        ...(this.profile === null
          ? []
          : [field('profile', 'Active profile', String(this.profile + 1))]),
        field('system', 'Keys arranged for', this.mac ? 'Mac' : 'Windows'),
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const source = PHOTONLINK_SOURCE;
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
      note: 'Every changed key is read back. Changes apply to the active profile.',
    });
    if (this.layers > 1)
      c.fnLayer = write({
        value: this.layers === 2 ? 'One more layer' : `${this.layers - 1} more layers`,
        note: 'The keyboard does not say what its Fn keys do from the factory. "Default" on these layers means that the key does nothing of its own there, so make a backup first.',
      });
    if (this.storage)
      c.macros = write({
        note: `${this.storage.slots} macros with up to ${this.storage.steps} key presses and releases each. How a macro repeats belongs to the macro, so all its keys play it the same way.`,
      });
    if (this.effects) {
      c.rgb = write();
      c.sleep = write({ value: '1–120 min', note: 'When the lights go out while nobody types.' });
    }
    if (this.leds.size)
      c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source,
        value: `${this.leds.size} keys`,
        note: 'These colours lie on top of the lighting effect; a black key shows the effect. The keyboard cannot report them, so OpenKey shows what it sent last.',
      });
    c.pollingRate = write({
      value: '125–8000 Hz',
      note: 'The keyboard may disconnect for a moment after a change. Connect it again then.',
    });
    c.winLock = write();
    c.actuation = write({
      note: `For every key, ${this.travelMm.min}–${this.travelMm.max} mm.`,
    });
    c.rapidTrigger = write({ note: 'For every key, with its own press and release distance.' });
    c.dks = write();
    c.socd = write();
    c.advancedKeys = write({ note: 'Dynamic keystroke, tap or hold, on/off keys and key pairs.' });
    if (this.info)
      c.profiles = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        value: `${this.info.profiles} (switched on the keyboard)`,
        source,
      });
    return c;
  }

  // ── Keys ────────────────────────────────────────────────────────────────────────────────────────

  private get layers(): number {
    return clamp(this.info?.layers ?? 1, 1, 4);
  }
  override getLayerIds(): readonly LayerId[] {
    return Array.from({ length: this.layers }, (_, n) => layerIdAt(n));
  }
  override getLayerLabel(layer: LayerId): string | undefined {
    const n = layerIndex(layer);
    return n ? `Fn ${n}` : undefined;
  }
  override canAssign(action: KeyAction, layer: LayerId = 'base'): boolean {
    return encodes(action, (a) => encodeAction(a, layerIndex(layer), { macros: 0, dynamicMm: 0 }));
  }
  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    const all: KeyActionKind[] = ['default', 'keyboard', 'consumer', 'mouse', 'special'];
    if (this.storage) all.push('macro');
    return layer === 'base' ? [...all, 'disabled', 'tap-hold', 'key-toggle', 'dynamic'] : all;
  }
  override getSpecialActions(): readonly { code: number; label: string }[] {
    return SPECIAL_ACTIONS;
  }
  /** The deepest point the maker's app offers. */
  readonly dynamicKeyMm = 3.3;

  /** What a key does from the factory. The keyboard only names it for the main layer. */
  private factory(slot: number, layer: number): Entry {
    if (layer) return { code: KeyCode.BELOW };
    const [row, col] = this.place(slot);
    const usage = this.model.matrix[this.mac ? 'mac' : 'win'][row]![col]!;
    return { code: usage === FN ? KeyCode.FN : usageCode(usage) };
  }

  private async readEntry(slot: number): Promise<Entry | null> {
    const r = await this.s().request(Cmd.KEY, Sub.KEY_DEFINE, 0, ...this.place(slot), READ);
    return parseRecord(r.subarray(7));
  }

  /** The keys of a layer; `only` limits the records read, which take one question for each key. */
  private async entries(layer: number, only = this.slots): Promise<Map<number, Entry>> {
    const out = new Map<number, Entry>();
    for (let row = 0; row < this.model.rows; row++) {
      const r = await this.s().request(Cmd.QUERY, Sub.KEY_CODES, layer, row);
      for (let col = 0; col < this.model.cols; col++) {
        const code = u16(r, 5 + col * 2);
        const macro = macroOf(code);
        out.set(slotOf(this.model, row, col), {
          code: macro === null ? code : KeyCode.MACRO + macro,
        });
      }
    }
    if (layer === 0)
      for (const slot of only) {
        const record = await this.readEntry(slot);
        if (record) out.set(slot, record);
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
    const entries = await this.entries(n);
    const plays = await this.plays(this.slots.map((slot) => entries.get(slot)!));
    const state: KeymapState & { factory: Record<number, KeyAction> } = {
      layer,
      slots: {},
      factory: {},
      provenance: 'device',
    };
    for (const { slot, usage } of this.layout.keys) {
      const [now, own] = [entries.get(slot)!, this.factory(slot, n)];
      state.slots[slot] = sameKey(now, own, n) ? { kind: 'default' } : decodeEntry(now, n, plays);
      const factory = decodeEntry(own, n, []);
      if (!n && !(factory.kind === 'keyboard' && factory.usage === usage))
        state.factory[slot] = factory;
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
   * Changes only the keys given. Nothing is sent before all of them are known to fit. A record is
   * taken off its key first, as the maker's app does; a key that leaves a pair frees its partner.
   */
  private async changeKeys(
    layer: number,
    actions: readonly (readonly [slot: number, action: KeyAction])[],
  ): Promise<void> {
    if (layer >= this.layers) throw new ProtocolError('This keyboard has no such layer.');
    const limits = { macros: this.storage?.slots ?? 0, dynamicMm: this.dynamicKeyMm };
    const plays = new Map<number, MacroPlay>();
    const wanted = actions.map(([slot, a]): [number, Entry] => {
      this.place(slot);
      const entry =
        a.kind === 'default' ? this.factory(slot, layer) : encodeAction(a, layer, limits);
      if (a.kind === 'macro') {
        const play = playOf(a);
        if (!deepEqual(plays.get(a.index) ?? play, play))
          throw new ProtocolError(
            `Macro ${a.index + 1} is on two keys that play it differently. This keyboard keeps one way for each macro.`,
          );
        plays.set(a.index, play);
      }
      const places = pairPlaces(entry)?.map(([row, col]) => slotOf(this.model, row, col));
      if (places && !(places.includes(slot) && places.every((p) => this.slots.includes(p))))
        throw new ProtocolError('A key pair belongs to its two keys and cannot be copied.');
      return [slot, entry];
    });
    await this.writeEntries(layer, new Map(wanted));
    for (const [n, play] of plays) await this.setPlay(n, play);
  }

  private async writeEntries(layer: number, wanted: ReadonlyMap<number, Entry>): Promise<void> {
    const now = await this.entries(layer, [...wanted.keys()]);
    const changed = [...wanted].filter(([slot, e]) => !sameKey(now.get(slot)!, e, layer));
    if (!changed.length) return;
    const define = (slot: number, bytes: readonly number[]) =>
      this.s().request(Cmd.KEY, Sub.KEY_DEFINE, layer, ...this.place(slot), WRITE, ...bytes);
    const partners = (e: Entry) =>
      (pairPlaces(e) ?? [])
        .map(([row, col]) => slotOf(this.model, row, col))
        .filter((slot) => this.slots.includes(slot));

    const freed = new Set<number>();
    for (const [slot, next] of changed) {
      const before = now.get(slot)!;
      if (isRecord(before)) [slot, ...partners(before)].forEach((s) => freed.add(s));
      // A new pair takes its second key out of whatever that was part of, too.
      for (const other of partners(next)) {
        const held = now.get(other);
        const record = held && isRecord(held) ? held : await this.readEntry(other);
        if (record) [other, ...partners(record)].forEach((s) => freed.add(s));
      }
    }
    for (const slot of freed) await define(slot, [KeyType.REMOVE, 0]);
    const paired = new Set<number>();
    for (const [slot, e] of changed) {
      if (paired.has(slot)) continue;
      await define(slot, isRecord(e) ? e.bytes : [KeyType.PLAIN, ...bytes16(e.code)]);
      // The first key of a pair stores it for both.
      partners(e).forEach((s) => paired.add(s));
    }

    const after = await this.entries(layer, [...wanted.keys()]);
    const missed = changed
      .map(([slot]) => slot)
      .filter((slot) => !sameKey(after.get(slot)!, wanted.get(slot)!, layer));
    if (missed.length)
      throw new ReadbackMismatchError('The keyboard did not keep every key.', { slots: missed });
  }

  // ── Key pairs ───────────────────────────────────────────────────────────────────────────────────

  readonly socdPairs = true;

  private usageAt(slot: number): number {
    return this.layout.keys.find((k) => k.slot === slot)?.usage ?? 0;
  }

  /** Duck-typed: the pairs on the main layer, by the keys printed on them. */
  async getSocdPairs(): Promise<{ a: number; b: number; mode: PairMode }[]> {
    const found = new Map<string, { a: number; b: number; mode: PairMode }>();
    for (const slot of this.slots) {
      const e = await this.readEntry(slot);
      const places = e && pairPlaces(e);
      if (!places || !isRecord(e) || e.bytes[0] !== KeyType.SOCD) continue;
      const [a, b] = places.map(([row, col]) => this.usageAt(slotOf(this.model, row, col)));
      const mode = pairMode(e.bytes);
      if (a && b && mode) found.set(`${a}/${b}`, { a, b, mode });
    }
    return [...found.values()];
  }

  /** Duck-typed: makes two keys (HID usages) a pair, or with `off` ordinary keys again. */
  async setSocdPair(a: number, b: number, mode: PairMode | 'off'): Promise<void> {
    const slot = (usage: number) => {
      const k = this.layout.keys.find((x) => x.usage === usage);
      if (!k) throw new ProtocolError(`This keyboard has no ${usageName(0x07, usage)} key.`);
      return k.slot;
    };
    const slots = [slot(a), slot(b)] as const;
    if (slots[0] === slots[1]) throw new ProtocolError('A pair needs two different keys.');
    const now = await this.entries(0, [...slots]);
    if (mode === 'off') {
      const wanted = slots.filter((s) => pairPlaces(now.get(s)!));
      return this.writeEntries(0, new Map(wanted.map((s) => [s, this.factory(s, 0)])));
    }
    // A key with a function that is no key goes into the pair as the key it is from the factory.
    const code = (s: number) => {
      const e = now.get(s)!;
      const own = this.factory(s, 0) as { code: number };
      return !isRecord(e) && decodeEntry(e, 0, []).kind === 'keyboard' ? e.code : own.code;
    };
    const places = [placeOf(this.model, slots[0]), placeOf(this.model, slots[1])] as const;
    const before = now.get(slots[0])!;
    const same = deepEqual(pairPlaces(before), places) && isRecord(before);
    const bytes = pairBytes(
      ...places,
      same ? [u16(before.bytes, 5), u16(before.bytes, 7)] : [code(slots[0]), code(slots[1])],
      mode,
      same && before.bytes[0] === KeyType.SOCD ? u16(before.bytes, PAIR_DELAY_AT) : 0,
    );
    await this.writeEntries(0, new Map(slots.map((s) => [s, { bytes }])));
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
    const r = await this.s().request(Cmd.KEY, Sub.KEY_MACRO, READ, 1, n);
    return { play: { mode: r[6]!, loops: u16(r, 9) }, steps: u16(r, 7) };
  }
  private async setMacroInfo(n: number, play: MacroPlay, steps: number): Promise<void> {
    const info = [n, play.mode, ...bytes16(steps), ...bytes16(play.loops)];
    await this.s().request(Cmd.KEY, Sub.KEY_MACRO, WRITE, 1, ...info);
    const after = await this.macroInfo(n);
    if (!deepEqual(after, { play, steps }))
      throw new ReadbackMismatchError(`The keyboard did not keep macro ${n + 1}.`);
  }
  private async setPlay(n: number, play: MacroPlay): Promise<void> {
    const now = await this.macroInfo(n);
    if (!deepEqual(now.play, play)) await this.setMacroInfo(n, play, now.steps);
  }

  private async readSteps(n: number): Promise<Uint8Array> {
    const { steps } = await this.macroInfo(n);
    if (steps > this.storage!.steps) return new Uint8Array();
    const out = new Uint8Array(steps * STEP_BYTES);
    for (let pack = 0; pack * STEPS_PER_PACKET < steps; pack++) {
      const r = await this.s().request(Cmd.KEY, Sub.KEY_MACRO, READ, 2, n, pack);
      const at = pack * STEPS_PER_PACKET * STEP_BYTES;
      out.set(r.subarray(7, 7 + Math.min(STEPS_PER_PACKET * STEP_BYTES, out.length - at)), at);
    }
    return out;
  }

  override async getMacros(): Promise<Macro[]> {
    if (!this.storage) return super.getMacros();
    const names = (await this.opts.store.get<Record<number, string>>(this.macroNames)) ?? {};
    const out: Macro[] = [];
    for (let index = 0; index < this.storage.slots; index++) {
      const events = decodeSteps(await this.readSteps(index), this.storage);
      if (!events?.length) continue;
      const name = names[index];
      out.push({ index, events, ...(name ? { name } : {}) });
    }
    return out;
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    if (!this.storage) return super.setMacros(macros);
    const limits = this.getMacroLimits();
    for (const m of macros) {
      const problems = validateMacro(m, limits);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    const changed: [n: number, bytes: Uint8Array][] = [];
    for (let n = 0; n < this.storage.slots; n++) {
      const m = macros.find((x) => x.index === n) ?? { index: n, events: [] };
      const bytes = encodeSteps(m, this.storage);
      const before = await this.readSteps(n);
      const known = decodeSteps(before, this.storage) !== null;
      if (!known && bytes.length)
        throw new ProtocolError(
          `Macro ${n + 1} in the keyboard holds something OpenKey cannot show. Use another one, or change it in the maker’s app.`,
        );
      if (known && !deepEqual([...before], [...bytes])) changed.push([n, bytes]);
    }
    for (const [n, bytes] of changed) {
      const steps = bytes.length / STEP_BYTES;
      const { play } = await this.macroInfo(n);
      // A macro that was never used may have no number of runs.
      await this.setMacroInfo(n, play.loops ? play : { mode: 0, loops: 1 }, steps);
      for (let pack = 0; pack * STEPS_PER_PACKET < steps; pack++) {
        const at = pack * STEPS_PER_PACKET * STEP_BYTES;
        const part = bytes.subarray(at, at + STEPS_PER_PACKET * STEP_BYTES);
        await this.s().request(Cmd.KEY, Sub.KEY_MACRO, WRITE, 2, n, pack, ...part);
      }
      if (!deepEqual([...(await this.readSteps(n))], [...bytes]))
        throw new ReadbackMismatchError(`The keyboard did not keep macro ${n + 1}.`);
    }
    await this.opts.store.set(
      this.macroNames,
      Object.fromEntries(macros.flatMap((m) => (m.name ? [[m.index, m.name]] : []))),
    );
  }

  // ── Lighting ────────────────────────────────────────────────────────────────────────────────────

  private async readLights(): Promise<void> {
    const s = this.s();
    const areas = await s.request(Cmd.LIGHT_QUERY, Sub.LIGHT_AREAS);
    let main: Uint8Array | undefined;
    for (let i = 0; i < areas[3]!; i++) {
      const area = areas.subarray(4 + i * 6, 10 + i * 6);
      if (area.length === 6 && area[0] === MAIN_AREA) main ??= area;
    }
    if (!main) return;
    this.colors = (await this.palette()).length;
    this.sleepNow = (await this.lightGlobal()).sleep;
    this.effects = Math.min(main[4]!, EFFECTS_MAX);
    const leds = new Map<number, number[][]>();
    const space = this.layout.keys.find((k) => k.usage === 0x2c)!.slot;
    for (let row = 0; row < Math.min(this.model.rows, main[2]!); row++) {
      const r = await s.request(Cmd.LIGHT_QUERY, Sub.LIGHT_POSITIONS, MAIN_AREA, row);
      for (let col = 0; col < Math.min(this.model.cols, main[3]!); col++) {
        let slot = slotOf(this.model, row, col);
        if (row === this.model.rows - 1 && this.model.spaceLights.includes(col)) slot = space;
        if (!this.slots.includes(slot)) continue;
        const mask = r[5 + col]!;
        for (let bit = 1; bit < 0x100; bit <<= 1)
          if (mask & bit) leds.set(slot, [...(leds.get(slot) ?? []), [row, col, bit]]);
      }
    }
    this.leds = leds;
  }

  private async lightGlobal(): Promise<LightGlobal> {
    const r = await this.s().request(Cmd.LIGHT, Sub.LIGHT_GLOBAL, MAIN_AREA, READ);
    return { flags: u16(r, 5) * 0x10000 + u16(r, 7), sleep: u16(r, 9) };
  }
  private async setLightGlobal(change: (g: LightGlobal) => LightGlobal): Promise<void> {
    const before = await this.lightGlobal();
    const next = change(before);
    if (deepEqual(before, next)) return;
    const data = [next.flags >>> 16, next.flags & 0xffff, next.sleep].flatMap(bytes16);
    await this.s().request(Cmd.LIGHT, Sub.LIGHT_GLOBAL, MAIN_AREA, WRITE, ...data);
    if (!deepEqual(await this.lightGlobal(), next))
      throw new ReadbackMismatchError('The keyboard did not keep the light setting.');
  }
  private async light(): Promise<Light> {
    const r = await this.s().request(Cmd.LIGHT, Sub.LIGHT_EFFECT, MAIN_AREA, READ);
    return {
      on: r[5] !== 0,
      mode: r[6]!,
      direction: r[7]!,
      brightness: r[8]!,
      speed: r[9]!,
    };
  }
  private async palette(): Promise<Rgb[]> {
    const r = await this.s().request(Cmd.LIGHT, Sub.LIGHT_COLORS, MAIN_AREA, READ);
    return Array.from({ length: Math.min(r[7]!, 18) }, (_, i) => ({
      r: r[8 + i * 3]!,
      g: r[9 + i * 3]!,
      b: r[10 + i * 3]!,
    }));
  }

  override getRgbEffects(): EffectCatalog {
    if (!this.effects) return super.getRgbEffects();
    return {
      effects: effectsOf(this.effects, this.colors),
      brightness: { min: 0, max: LEVEL_MAX },
      speed: { min: 0, max: LEVEL_MAX },
      offEffect: EFFECT_OFF,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    if (!this.effects) return super.getRgbConfig();
    const { flags } = await this.lightGlobal();
    const now = await this.light();
    const [color, color2] = await this.palette();
    return {
      effect: now.on && flags & Power.MAIN ? now.mode : EFFECT_OFF,
      brightness: clamp(now.brightness, 0, LEVEL_MAX),
      speed: clamp(now.speed, 0, LEVEL_MAX),
      direction: now.direction ? 'left' : 'right',
      colorful: false,
      color: color ?? { r: 255, g: 255, b: 255 },
      ...(color2 ? { color2 } : {}),
    };
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const catalog = this.getRgbEffects();
    const use = catalog.effects.find((e) => e.id === config.effect)?.controls;
    if (!use) throw new ProtocolError(`Lighting effect ${config.effect} is not offered.`);
    const colors = await this.palette();
    const color2 = config.color2 ?? colors[1];
    const want: RgbConfig = {
      ...config,
      brightness: clamp(config.brightness, 0, LEVEL_MAX),
      speed: clamp(config.speed, 0, LEVEL_MAX),
      direction: config.direction === 'left' ? 'left' : 'right',
      ...(color2 ? { color2 } : {}),
    };
    const now = await this.light();
    const next: Light =
      want.effect === EFFECT_OFF
        ? { ...now, on: false }
        : {
            on: true,
            mode: want.effect,
            direction: use.direction.length ? Number(want.direction === 'left') : now.direction,
            brightness: want.brightness,
            speed: use.speed ? want.speed : now.speed,
          };
    if (next.on)
      await this.setLightGlobal((g) => ({ ...g, flags: (g.flags | Power.MAIN) & ~Power.GIF }));
    if (!deepEqual(now, next)) {
      const data = [next.mode, next.direction, next.brightness, next.speed];
      await this.s().request(
        Cmd.LIGHT,
        Sub.LIGHT_EFFECT,
        MAIN_AREA,
        WRITE,
        Number(next.on),
        ...data,
      );
    }
    if (use.color) {
      // One list of colours serves all effects; those OpenKey does not show stay in it.
      const list = [want.color, ...(want.color2 ? [want.color2] : []), ...colors.slice(2)];
      const data = [0, list.length, list.length, ...list.flatMap(rgbBytes)];
      if (!deepEqual(list, colors))
        await this.s().request(Cmd.LIGHT, Sub.LIGHT_COLORS, MAIN_AREA, WRITE, ...data);
    }
    const kept = usedRgbFields(await this.getRgbConfig(), catalog);
    if (!deepEqual(kept, usedRgbFields(want, catalog)))
      throw new ReadbackMismatchError('The keyboard did not keep the lighting.');
  }

  private get keyColors(): string {
    return `${this.layout.id}/key-colors`;
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.leds.size) return super.getPerKeyRgb();
    return (await this.opts.store.get<PerKeyRgb>(this.keyColors)) ?? {};
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.leds.size) return super.setPerKeyRgb(colors);
    const lights = [...this.leds].flatMap(([slot, at]) => {
      const c = colors[slot];
      return c ? at.map((place) => [...place, ...rgbBytes(c)]) : [];
    });
    for (let i = 0; i < lights.length; i += LEDS_PER_PACKET) {
      const data = lights.slice(i, i + LEDS_PER_PACKET).flat();
      await this.s().request(Cmd.LIGHT, Sub.LIGHT_SINGLE, MAIN_AREA, WRITE, ...data);
    }
    await this.opts.store.set(this.keyColors, { ...(await this.getPerKeyRgb()), ...colors });
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────────

  override getSettingsSchema(): SettingsSchema {
    const minutes = new Set<number>(SLEEP_MINUTES);
    if (this.sleepNow) minutes.add(this.sleepNow);
    return {
      pollingRateHz: POLLING_RATES.map((hz) => ({ value: hz, label: `${hz} Hz` })),
      ...(this.effects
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
    const s = this.s();
    const rate = POLLING_RATES[await s.getSwitch(Switch.POLLING)];
    if (this.effects) this.sleepNow = (await this.lightGlobal()).sleep;
    return {
      disableWinKey: (await s.getSwitch(Switch.WIN_LOCK)) !== 0,
      ...(rate ? { pollingRateHz: rate } : {}),
      ...(this.effects ? { sleepTime: this.sleepNow! } : {}),
    };
  }

  /** The polling rate comes last: the keyboard may disconnect after it. */
  override async setSystemSettings(next: SystemSettings): Promise<void> {
    const rate = POLLING_RATES.indexOf(next.pollingRateHz as (typeof POLLING_RATES)[number]);
    if (next.pollingRateHz !== undefined && rate < 0)
      throw new ProtocolError(`${next.pollingRateHz} Hz is not a polling rate of this keyboard.`);
    const { sleepTime: sleep } = next;
    if (sleep !== undefined && !(Number.isInteger(sleep) && sleep >= 0 && sleep <= 0xffff))
      throw new ProtocolError(`${sleep} minutes is not a sleep time of this keyboard.`);
    const now = await this.getSystemSettings();
    if (this.effects && sleep !== undefined && sleep !== now.sleepTime) {
      await this.setLightGlobal((g) => ({ ...g, sleep }));
      this.sleepNow = sleep;
    }
    const lock = next.disableWinKey;
    if (lock !== undefined && lock !== now.disableWinKey)
      await this.change(Switch.WIN_LOCK, Number(lock));
    if (rate >= 0 && next.pollingRateHz !== now.pollingRateHz)
      await this.change(Switch.POLLING, rate);
  }
  private async change(what: number, value: number): Promise<void> {
    if ((await this.s().setSwitch(what, value)) !== value)
      throw new ReadbackMismatchError('The keyboard did not keep the setting.');
  }

  override async getPollingRate(): Promise<number> {
    const hz = POLLING_RATES[await this.s().getSwitch(Switch.POLLING)];
    if (!hz) throw new ProtocolError('The keyboard named a polling rate OpenKey does not know.');
    return hz;
  }
  override setPollingRate(hz: number): Promise<void> {
    return this.setSystemSettings({ pollingRateHz: hz });
  }

  // ── Switches ────────────────────────────────────────────────────────────────────────────────────

  readonly continuousRt = false;
  readonly deadZoneRangeMm = { min: 0, max: 1 };

  private async switchOf(slot: number): Promise<Uint8Array> {
    return (await this.s().request(Cmd.KEY, Sub.KEY_SWITCH, ...this.place(slot), READ)).slice(
      0,
      At.END,
    );
  }

  private async readTravel(): Promise<void> {
    const shortest = u16(await this.s().request(Cmd.QUERY, Sub.SHORTEST_TRAVEL), 3) / 1000;
    const full = u16(await this.switchOf(this.slots[0]!), At.FULL) / 1000 || FULL_MM;
    this.travelMm = { full, min: Math.max(STEP_MM, shortest), max: full, step: STEP_MM };
  }

  /** Changes one key's switch settings and leaves the rest of them as they are. */
  private async changeSwitch(
    slot: number,
    change: (set: (at: number, mm: number) => void, b: Uint8Array) => void,
  ): Promise<void> {
    const before = await this.switchOf(slot);
    const next = before.slice();
    change((at, mm) => next.set(bytes16(Math.round(mm * 1000)), at), next);
    if (deepEqual([...before], [...next])) return;
    const data = [...this.place(slot), WRITE, ...next.subarray(At.RAPID)];
    await this.s().request(Cmd.KEY, Sub.KEY_SWITCH, ...data);
    const after = await this.switchOf(slot);
    if (!deepEqual([...after.subarray(At.RAPID)], [...next.subarray(At.RAPID)]))
      throw new ReadbackMismatchError('The keyboard did not keep the switch settings of a key.', {
        slot,
      });
  }

  /** Duck-typed, one entry per place of the matrix. */
  async getActuations(): Promise<PhotonLinkActuation[]> {
    const { fromStep } = travelScale(this.travelMm);
    const out = Array.from(
      { length: this.model.rows * this.model.cols },
      (): PhotonLinkActuation => ({
        actuationPoint: 0,
        rtDown: 0,
        rtUp: 0,
        continuous: false,
        locked: true,
      }),
    );
    for (const slot of this.slots) {
      const b = await this.switchOf(slot);
      const show = (at: number) => Math.max(1, fromStep(Math.round(u16(b, at) / 1000 / STEP_MM)));
      const rapid = b[At.RAPID] === 1;
      out[slot] = {
        // With Rapid Trigger on, the keyboard starts at a distance of its own.
        actuationPoint: show(rapid ? At.RAPID_START : At.TRAVEL),
        rtDown: rapid ? show(At.RAPID_PRESS) : 0,
        rtUp: rapid ? show(At.RAPID_RELEASE) : 0,
        continuous: false,
      };
    }
    return out;
  }

  /** Duck-typed. A distance that still reads as before keeps its exact value. */
  async setActuations(changes: Record<number, PhotonLinkActuation>): Promise<void> {
    const before = await this.getActuations();
    const scale = travelScale(this.travelMm);
    const mm = (v: number, least: number) =>
      Math.max(least, scale.mm(clamp(scale.toStep(v), 1, scale.max)));
    for (const [key, v] of Object.entries(changes)) {
      const slot = Number(key);
      const now = before[slot];
      if (!now || now.locked) {
        if (v.locked) continue;
        throw new ProtocolError(`This keyboard has no key ${key}.`);
      }
      const rapid = v.rtDown > 0 || v.rtUp > 0;
      const was = now.rtDown > 0;
      await this.changeSwitch(slot, (set, b) => {
        b[At.RAPID] = Number(rapid);
        // Both starting distances get the one shown, so that it stays when Rapid Trigger changes.
        if (v.actuationPoint !== now.actuationPoint) {
          const point = mm(v.actuationPoint, this.travelMm.min);
          set(At.TRAVEL, point);
          set(At.RAPID_START, point);
        } else if (rapid !== was) {
          const point = u16(b, was ? At.RAPID_START : At.TRAVEL) / 1000;
          set(At.TRAVEL, point);
          set(At.RAPID_START, point);
        }
        if (!rapid) return;
        const press = v.rtDown || v.rtUp;
        const release = v.rtUp || v.rtDown;
        if (press !== now.rtDown) set(At.RAPID_PRESS, mm(press, STEP_MM));
        if (release !== now.rtUp) set(At.RAPID_RELEASE, mm(release, STEP_MM));
      });
    }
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
      globalTouchTravelMm: usual(At.TRAVEL),
      pressDeadMm: usual(At.TOP_DEAD),
      releaseDeadMm: usual(At.BOTTOM_DEAD),
    };
  }

  async setGlobalDb(db: { pressDeadMm: number; releaseDeadMm: number }): Promise<void> {
    const { max } = this.deadZoneRangeMm;
    if (![db.pressDeadMm, db.releaseDeadMm].every((v) => v >= 0 && v <= max))
      throw new ProtocolError(`The dead zones of this keyboard go up to ${max} mm.`);
    for (const slot of this.slots)
      await this.changeSwitch(slot, (set) => {
        set(At.TOP_DEAD, db.pressDeadMm);
        set(At.BOTTOM_DEAD, db.releaseDeadMm);
      });
  }
}
