import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  clamp,
  configurable,
  emptyCapabilities,
  feature,
  layerIndex,
  travelScale,
  usageName,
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
  PerKeyRgb,
  Rgb,
  RgbConfig,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { UNSENT, classicLayout } from './boards.js';
import type { ClassicBoard, ClassicModel, Precision } from './boards.js';
import {
  CUSTOM_EFFECT,
  Head,
  KEYS,
  LEVEL_MAX,
  MAX_PAIRS,
  PALETTE,
  POINT_MAX,
  POINT_MIN,
  RAPID_MAX,
  colorPackets,
  decodeKey,
  distancePackets,
  effectPacket,
  effectsOf,
  encodeKey,
  functionsOf,
  keyPackets,
  nearest,
  offEffect,
  packet,
  pairsPacket,
  stripPacket,
  switchesPacket,
} from './codec.js';
import type { DistanceKind, Distances, Identity } from './codec.js';
import { ClassicSession } from './session.js';

export const CLASSIC_PROTOCOL_ID = 'drunkdeer-classic';
const SOURCE = 'DrunkDeer’s own web app (drunkdeer-antler.com)';
const LAYER_IDS = ['base', 'fn', 'layer2'] as const;
const KINDS: readonly DistanceKind[] = ['point', 'press', 'release'];
/** The app gives a new profile 2.0 mm and no Rapid Trigger distances. */
const NEW_POINT = 2;
const WHITE: Rgb = { r: 255, g: 255, b: 255 };

/** Distances of one key in OpenKey's 0–255 scale. */
export interface ClassicActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}
type Remaps = Partial<Record<(typeof LAYER_IDS)[number], Record<number, KeyAction>>>;

/**
 * DrunkDeer's first series (A75, A75 Pro/Ultra/Master, G60, G65, G75, X60). The keyboard reports its
 * model, firmware and switches; the newest ones also their distances and key pairs. Keys and
 * lighting cannot be read, so OpenKey shows what it last wrote.
 */
export class DrunkDeerClassicDriver extends BaseKeyboardDriver {
  readonly protocolId = CLASSIC_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: ClassicSession | null = null;
  private readonly layout: KeyboardLayout;
  private readonly precision: Precision;
  private readonly readable: boolean;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly model: ClassicModel,
    private readonly board: ClassicBoard,
    private readonly identity: Identity,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = classicLayout(model, board);
    const { hundredthsFrom, readableFrom } = model;
    const { firmware } = identity;
    this.precision =
      hundredthsFrom === undefined ? 'fine' : firmware >= hundredthsFrom ? 'hundredths' : 'tenths';
    this.readable = readableFrom !== undefined && firmware >= readableFrom;
    const step = this.precision === 'fine' || identity.smallSteps ? 0.02 : 0.1;
    this.travelMm = {
      full: POINT_MAX.tenths,
      min: POINT_MIN,
      max: POINT_MAX[this.precision],
      // The longest distance of all means that Rapid Trigger is off for the key.
      rtMax: RAPID_MAX[this.precision] - step,
      step,
    };
    this.socdPairs = this.precision === 'fine';
  }

  private s(): ClassicSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }
  private get key(): string {
    return this.layout.id;
  }
  private saved<T>(what: string): Promise<T | undefined> {
    return this.opts.store.get<T>(`${this.key}/${what}`) as Promise<T | undefined>;
  }
  private save(what: string, value: unknown): Promise<void> {
    return this.opts.store.set(`${this.key}/${what}`, value);
  }

  async connect(): Promise<void> {
    this.session = new ClassicSession(await this.opts.open(this.iface));
  }
  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }
  getLayout(): KeyboardLayout {
    return this.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: `DrunkDeer ${this.model.name}`,
      profileId: this.layout.id,
      identity: this.group.identity,
      firmware: {
        version: `0.${String(this.identity.firmware).padStart(2, '0')}`,
        source: 'answer to A0 02',
        confidence: Evidence.OBSERVED,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'DrunkDeer, first series (report 4)' },
      battery: null,
      fields: [
        {
          key: 'model-number',
          label: 'Model number',
          value: this.identity.model,
          confidence: Evidence.OBSERVED,
          source: 'answer to A0 02',
        },
      ],
    };
  }

  private get perKey(): boolean {
    const { perKeyFrom } = this.model;
    return perKeyFrom !== null && this.identity.firmware >= perKeyFrom;
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const write = (
      read: 'device' | 'mirror',
      extra: Parameters<typeof configurable>[3] = {},
    ): ReturnType<typeof configurable> =>
      configurable(read, true, Evidence.INFERRED, {
        safety: SafetyLevel.CAUTION,
        source: SOURCE,
        ...extra,
      });
    const mirrored = 'The keyboard cannot report this; OpenKey shows what it last wrote.';
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: SOURCE,
    });
    c.keymap = write('mirror', {
      note: `${mirrored} Every change sends the whole layer, so changes made in the maker’s app go back to the factory keys.`,
    });
    c.fnLayer = write('mirror', { value: 'Fn and Fn2', note: mirrored });
    c.factoryDefaults = configurable('none', true, Evidence.INFERRED, {
      safety: SafetyLevel.CAUTION,
      note: 'Writes the factory keys; nothing else changes.',
    });
    c.rgb = write('mirror', { note: mirrored });
    if (this.perKey)
      c.perKeyRgb = write('mirror', { value: `${this.layout.keys.length} keys`, note: mirrored });
    if (this.model.strip) c.lightZones = write('mirror', { note: mirrored });
    c.gameMode = write('device', { note: 'The maker calls it Turbo.' });
    const distances = this.readable ? 'device' : 'mirror';
    c.actuation = write(distances, {
      value: `${POINT_MIN.toFixed(1)}–${POINT_MAX[this.precision].toFixed(1)} mm`,
      ...(this.readable ? {} : { note: mirrored }),
    });
    c.rapidTrigger = write(distances, {
      note: 'One switch in the keyboard turns Rapid Trigger on for all keys. Keys you leave without it get the longest distance.',
    });
    if (this.socdPairs)
      c.socd = write(distances, {
        value: `up to ${MAX_PAIRS} pairs`,
        note: 'The key pressed last wins. The keyboard needs Rapid Trigger for it.',
      });
    return c;
  }

  // ── Keys ────────────────────────────────────────────────────────────────────────────────────────

  override getLayerIds(): readonly LayerId[] {
    return LAYER_IDS;
  }
  override getLayerLabel(layer: LayerId): string | undefined {
    return layer === 'layer2' ? 'Fn2' : undefined;
  }
  override canAssign(action: KeyAction): boolean {
    return encodes(action, (a) => encodeKey(a, this.precision));
  }
  override getKeyActionKinds(): readonly KeyActionKind[] {
    return ['default', 'disabled', 'keyboard', 'consumer', 'mouse', 'layer', 'special'];
  }
  override getSpecialActions(): readonly { code: number; label: string }[] {
    return functionsOf(this.precision);
  }

  private factoryOf(layer: LayerId): ReadonlyMap<number, number> {
    const table = this.board.factory[layerIndex(layer)];
    if (!table) throw new ProtocolError(`This keyboard has no layer "${layer}".`);
    return table;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const factory = this.factoryOf(layer);
    const all = await this.saved<Remaps>('keys');
    const mine = all?.[layer as (typeof LAYER_IDS)[number]];
    return {
      layer,
      slots: mine ?? {},
      factory: Object.fromEntries(
        this.layout.keys
          .filter((k) => layer !== 'base' || !k.usage)
          .map((k) => [k.slot, decodeKey(factory.get(k.slot) ?? 0)]),
      ),
      provenance: mine ? 'mirror' : 'assumed-default',
    };
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    const layer = state.layer as (typeof LAYER_IDS)[number];
    const factory = this.factoryOf(layer);
    const all = (await this.saved<Remaps>('keys')) ?? {};
    const slots: Record<number, KeyAction> = { ...all[layer] };
    for (const [slot, action] of Object.entries(state.slots)) {
      if (!this.layout.keys.some((k) => k.slot === Number(slot)))
        throw new ProtocolError(`This keyboard has no key ${slot}.`);
      if (action.kind === 'default') delete slots[Number(slot)];
      else slots[Number(slot)] = action;
    }
    const table = new Map([...factory].filter(([slot]) => !UNSENT.has(slot)));
    for (const [slot, action] of Object.entries(slots))
      table.set(Number(slot), encodeKey(action, this.precision));
    this.twin((from, to) => {
      const code = table.get(from);
      if (code !== undefined) table.set(to, code);
    });
    if (
      layer === 'base' &&
      ![...table.values()].some((code) => code === 0xff00) &&
      [...factory.values()].includes(0xff00)
    )
      throw new ProtocolError('Keep an Fn key on the main layer, or its functions are lost.');
    await this.s().send(keyPackets(layerIndex(layer), table));
    await this.save('keys', { ...all, [layer]: slots } satisfies Remaps);
  }

  private twin(copy: (from: number, to: number) => void): void {
    if (this.model.endTwice) copy(99, 100);
  }

  override async restoreDefaults(
    scope: 'keymap' | 'fnLayer' | 'macros' | 'lighting',
  ): Promise<void> {
    if (scope !== 'keymap' && scope !== 'fnLayer') return super.restoreDefaults(scope);
    for (const layer of scope === 'keymap' ? ['base' as const] : (['fn', 'layer2'] as const)) {
      const now = Object.keys((await this.saved<Remaps>('keys'))?.[layer] ?? {});
      await this.setKeymap({
        layer,
        slots: Object.fromEntries(now.map((slot) => [slot, { kind: 'default' as const }])),
        provenance: 'mirror',
      });
    }
  }

  // ── Lighting ────────────────────────────────────────────────────────────────────────────────────

  override getRgbEffects(): EffectCatalog {
    return {
      effects: effectsOf(this.model.effects, this.perKey),
      palette: PALETTE,
      brightness: { min: 0, max: LEVEL_MAX },
      speed: { min: 0, max: LEVEL_MAX },
      offEffect: offEffect(this.model.effects),
      ...(this.perKey ? { customEffect: CUSTOM_EFFECT } : {}),
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (
      (await this.saved<RgbConfig>('rgb')) ?? {
        effect: this.getRgbEffects().effects.find((e) => e.name === 'Static')!.id,
        color: PALETTE[6]!,
        colorful: false,
        brightness: LEVEL_MAX,
        speed: 5,
        direction: 'right',
      }
    );
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const use = this.getRgbEffects().effects.find((e) => e.id === config.effect)?.controls;
    if (!use) throw new ProtocolError(`Lighting effect ${config.effect} is not offered.`);
    const level = (v: number) => clamp(Math.round(v), 0, LEVEL_MAX);
    const next: RgbConfig = {
      ...config,
      brightness: level(config.brightness),
      speed: level(config.speed),
      ...(use.color ? { color: PALETTE[nearest(config.color)]! } : {}),
    };
    if (config.effect === CUSTOM_EFFECT)
      await this.sendColors(await this.getPerKeyRgb(), next.brightness);
    else
      await this.s().send([
        effectPacket(
          next.effect,
          next.speed,
          next.brightness,
          use.color && !(use.colorful && next.colorful) ? nearest(next.color) + 1 : 0,
        ),
      ]);
    await this.save('rgb', next);
  }

  private async sendColors(colors: PerKeyRgb, brightness: number): Promise<void> {
    const all = new Map(this.layout.keys.map((k) => [k.slot, colors[k.slot] ?? WHITE]));
    this.twin((from, to) => all.set(to, all.get(from)!));
    await this.s().send(colorPackets([...all], brightness));
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const mine = await this.saved<PerKeyRgb>('colors');
    return Object.fromEntries(this.layout.keys.map((k) => [k.slot, mine?.[k.slot] ?? WHITE]));
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.perKey)
      throw new ProtocolError('This keyboard’s firmware has no colours for single keys.');
    const next = { ...(await this.getPerKeyRgb()), ...colors };
    const rgb = await this.getRgbConfig();
    const brightness = rgb.brightness || LEVEL_MAX;
    await this.sendColors(next, brightness);
    await this.save('colors', next);
    await this.save('rgb', { ...rgb, brightness, effect: CUSTOM_EFFECT });
  }

  override async getLightZones(): Promise<LightZone[]> {
    if (!this.model.strip) return super.getLightZones();
    const color = (await this.saved<Rgb>('strip')) ?? PALETTE[6]!;
    return [{ id: 'strip', name: 'Light strip', color }];
  }
  override async setLightZones(zones: Pick<LightZone, 'id' | 'color'>[]): Promise<void> {
    if (!this.model.strip) return super.setLightZones(zones);
    for (const { id, color } of zones) {
      if (id !== 'strip') throw new ProtocolError(`This keyboard has no light called ${id}.`);
      const n = nearest(color);
      await this.s().send([stripPacket(n)]);
      await this.save('strip', PALETTE[n]);
    }
  }

  // ── Switches ────────────────────────────────────────────────────────────────────────────────────

  private async changeState(
    change: Partial<Pick<Identity, 'turbo' | 'rapid' | 'lastWins'>>,
  ): Promise<void> {
    const now = await this.s().identify();
    const next = { ...now, ...change };
    await this.s().send([switchesPacket(next)]);
    const after = await this.s().identify();
    if (after.turbo !== next.turbo || after.rapid !== next.rapid)
      throw new ReadbackMismatchError('The keyboard did not keep the setting.');
  }

  override async getGameMode(): Promise<boolean> {
    return (await this.s().identify()).turbo;
  }
  override setGameMode(turbo: boolean): Promise<void> {
    return this.changeState({ turbo });
  }
  override async getSystemSettings(): Promise<SystemSettings> {
    return { gameMode: await this.getGameMode() };
  }
  override async setSystemSettings(s: SystemSettings): Promise<void> {
    if (s.gameMode !== undefined) await this.setGameMode(s.gameMode);
  }

  /** Duck-typed: what the switches accept, for the actuation editor. */
  readonly travelMm: KeyTravel;

  private async distances(): Promise<Distances> {
    if (this.readable) {
      const [point, press, release] = [
        await this.s().readDistances('point'),
        await this.s().readDistances('press'),
        await this.s().readDistances('release'),
      ];
      return { point, press, release };
    }
    const fill = (v: number) => Array.from({ length: KEYS }, () => v);
    return (
      (await this.saved<Distances>('distances')) ?? {
        point: fill(NEW_POINT),
        press: fill(0),
        release: fill(0),
      }
    );
  }

  private async writeDistances(before: Distances, next: Distances): Promise<void> {
    for (const kind of KINDS)
      if (!this.readable || next[kind].some((v, i) => v !== before[kind][i]))
        await this.s().send(distancePackets(kind, next[kind], this.precision));
    if (!this.readable) return this.save('distances', next);
    const after = await this.distances();
    const lost = KINDS.some((kind) =>
      this.layout.keys.some(({ slot }) => Math.abs(after[kind][slot]! - next[kind][slot]!) > 0.006),
    );
    if (lost) throw new ReadbackMismatchError('The keyboard did not keep the distances.');
  }

  /** Duck-typed, one entry per key number. */
  async getActuations(): Promise<ClassicActuation[]> {
    const d = await this.distances();
    const { rapid } = await this.s().identify();
    const { fromStep } = travelScale(this.travelMm);
    const longest = RAPID_MAX[this.precision];
    const show = (mm: number) => Math.max(1, fromStep(Math.round(mm / this.travelMm.step)));
    return d.point.map((point, slot) => {
      const on = rapid && !(d.press[slot]! >= longest && d.release[slot]! >= longest);
      return {
        actuationPoint: show(point),
        rtDown: on ? show(d.press[slot]!) : 0,
        rtUp: on ? show(d.release[slot]!) : 0,
        continuous: false,
      };
    });
  }

  /** Duck-typed. A distance that still reads as before keeps its exact value. */
  async setActuations(changes: Record<number, ClassicActuation>): Promise<void> {
    const shown = await this.getActuations();
    const before = await this.distances();
    const next: Distances = {
      point: [...before.point],
      press: [...before.press],
      release: [...before.release],
    };
    const scale = travelScale(this.travelMm);
    const rapidMm = (v: number) => scale.mm(clamp(scale.toStep(v), 1, scale.rtMax));
    const longest = RAPID_MAX[this.precision];
    const wanted = shown.map((k, slot) => changes[slot] ?? k);
    for (const [key, v] of Object.entries(changes)) {
      const slot = Number(key);
      const now = shown[slot];
      if (!now) throw new ProtocolError(`This keyboard has no key ${key}.`);
      if (v.actuationPoint !== now.actuationPoint)
        next.point[slot] = scale.mm(clamp(scale.toStep(v.actuationPoint), scale.min, scale.max));
      const [down, up] = [v.rtDown || v.rtUp, v.rtUp || v.rtDown];
      if (down && down !== now.rtDown) next.press[slot] = rapidMm(down);
      if (up && up !== now.rtUp) next.release[slot] = rapidMm(up);
    }
    const drawn = new Set(this.layout.keys.map((k) => k.slot));
    const rapid = wanted.some((k, slot) => drawn.has(slot) && (k.rtDown > 0 || k.rtUp > 0));
    if (rapid)
      for (const [slot, k] of wanted.entries())
        if (!k.rtDown && !k.rtUp) next.press[slot] = next.release[slot] = longest;
    this.twin((from, to) => {
      for (const kind of KINDS) next[kind][to] = next[kind][from]!;
    });
    await this.writeDistances(before, next);
    if ((await this.s().identify()).rapid !== rapid) await this.changeState({ rapid });
  }

  // ── Key pairs ───────────────────────────────────────────────────────────────────────────────────

  readonly socdPairs: boolean;
  readonly socdModes = ['last-input'] as const;

  private async pairs(): Promise<[number, number][]> {
    if (!this.readable) return (await this.saved<[number, number][]>('pairs')) ?? [];
    return (await this.s().identify()).lastWins ? this.s().readPairs() : [];
  }

  /** Duck-typed: pairs of opposite keys, as HID usages. */
  async getSocdPairs(): Promise<{ a: number; b: number; mode: 'last-input' }[]> {
    const usage = (slot: number) => this.layout.keys.find((k) => k.slot === slot)?.usage;
    return (await this.pairs()).flatMap(([x, y]) => {
      const [a, b] = [usage(x), usage(y)];
      return a && b ? [{ a, b, mode: 'last-input' as const }] : [];
    });
  }

  async setSocdPair(a: number, b: number, mode: string): Promise<void> {
    if (!this.socdPairs) throw new ProtocolError('This keyboard has no key pairs.');
    if (mode !== 'off' && mode !== 'last-input')
      throw new ProtocolError('On this keyboard the key pressed last always wins in a pair.');
    const slotOf = (usage: number) => {
      const k = this.layout.keys.find((x) => x.usage === usage);
      if (!k) throw new ProtocolError(`This keyboard has no ${usageName(0x07, usage)} key.`);
      return k.slot;
    };
    const mine: [number, number] = [slotOf(a), slotOf(b)];
    if (mine[0] === mine[1]) throw new ProtocolError('A pair needs two different keys.');
    const next = (await this.pairs()).filter((p) => !p.some((slot) => mine.includes(slot)));
    if (mode !== 'off') next.push(mine);
    if (next.length > MAX_PAIRS)
      throw new ProtocolError(`This keyboard holds ${MAX_PAIRS} key pairs.`);
    if (next.length && !(await this.s().identify()).rapid) {
      // Pairs only work with Rapid Trigger; give the keys the longest distance so they feel the same.
      const before = await this.distances();
      const longest = before.point.map(() => RAPID_MAX[this.precision]);
      await this.writeDistances(before, { ...before, press: longest, release: longest });
    }
    await this.changeState(
      next.length ? { lastWins: true, rapid: true, turbo: false } : { lastWins: false },
    );
    await this.s().send([
      packet(Head.PAIRS, 10, next.length ? 1 : 0),
      ...(next.length ? [pairsPacket(next)] : []),
    ]);
    await this.save('pairs', next);
  }
}
