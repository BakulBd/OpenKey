import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  ScopedStateStore,
  configurable,
  feature,
  validateMacro,
  withoutDefaults,
  encodes,
} from '@openkey/core';
import type {
  BatteryStatus,
  Capabilities,
  DeviceInfo,
  Direction,
  KeyAction,
  KeyActionKind,
  KeyboardLayout,
  KeymapState,
  LayerId,
  Macro,
  MacroLimits,
  MacroPlayMode,
  PerKeyRgb,
  SettingsSchema,
  StateStore,
  SystemSettings,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import type { EndorfyBoard } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  FN,
  PLAY_MODES,
  decodeCode,
  encodeCode,
  encodeMacros,
  factoryCode,
  macroLimits,
  sameCode,
} from './endorfy-codes.js';
import type { Code } from './endorfy-codes.js';
import { EVisionV2Driver, V2_BOARDS, v2Layout } from './v2-driver.js';
import type { V2Effect } from './v2-driver.js';
import { CLASSIC, V2Cmd } from './v2-session.js';
import type { V2Dialect, V2Session } from './v2-session.js';

/**
 * ENDORFY's keyboards with second-generation EVision firmware. On top of the lighting (v2-driver.ts)
 * the maker's programs send, always between begin and end:
 *
 * - 07 reads the factory code of every place in the key matrix, 1B the LED of every place. OpenKey
 *   finds each key of the picture by its factory code, so no table of a single model is needed;
 * - 09 writes the key map, 15 the macros (endorfy-codes.ts). The Thock V2 and Celeris also read keys
 *   back (08; page 1 is the Mac layer) and have two Fn layers (26/27);
 * - the settings of a profile hold more than the effect, see `Setting`.
 *
 * Factory reset (0D), firmware update (report 5, EE EE 00) and the commands nobody has explained
 * (14, 17, 1C, 21, 30, CC) are never sent.
 */
export const ENDORFY_SOURCE =
  'ENDORFY’s own programs: “Endorfy Wired Keyboards”, the Thock V2 / Celeris program and the web app at software.endorfy.com (facts only); qMvhmoud/ENDORFY-macOS docs/PROTOCOL.md (MIT)';

const V2_CUSTOM = 0x13;
const V2_OFF = 0x14;
const wave: Direction[] = ['left', 'right'];

/** The effects both generations share, in the order of the maker's numbers from 1. */
const SHARED: readonly [
  v2: string,
  wired: string,
  color: boolean,
  speed: boolean,
  direction: Direction[],
][] = [
  ['Wave', 'Wave', true, true, wave],
  ['Cloud drift', 'Cloud', true, true, wave],
  ['Serpentine trail', 'Serpentine', true, true, wave],
  ['Spectrum cycle', 'Spectrum', false, true, []],
  ['Breathing', 'Breath', true, true, []],
  ['Static', 'Static', true, false, []],
  ['Single key light', 'Reaction', true, true, []],
  ['Ripple', 'Ripples', true, true, []],
  ['Traverse wave', 'Traverse', true, true, []],
  ['Starfield', 'Stars', true, true, []],
  ['Bloom', 'Flowers', false, true, []],
  ['Scrolling wave', 'Roll', false, true, ['up', 'down']],
  ['Wave motion', 'Wave bar', true, true, []],
  ['Accumulate and pop', 'Cartoon', true, true, []],
  ['Rainfall', 'Rain', true, true, []],
  ['Scanning light', 'Scan', true, true, []],
  ['Unity (keeps its own colours)', 'Surmount (keeps its own colour)', false, false, []],
  ['Center pulse', 'Speed', false, true, wave],
];
const effects = (v2: boolean): readonly V2Effect[] => [
  ...SHARED.map(([newer, older, color, speed, direction], i): V2Effect => [
    i + 1,
    v2 ? newer : older,
    color,
    speed,
    direction,
  ]),
  [v2 ? V2_CUSTOM : CLASSIC.custom, 'Custom (per-key colours)', false, false, []],
  ...(v2 ? [[V2_OFF, 'Off', false, false, []] as V2Effect] : []),
];
const EFFECTS = { v2: effects(true), wired: effects(false) };

/** Places in the settings of a profile, counted from its effect. */
const Setting = { SWAP_ARROWS: 18, ROLLOVER: 19, WIN_LOCK: 20, POLLING: 21 } as const;
/** The wired program moves this many bytes. */
const SETTINGS_BYTES = 30;
/** Report rate of the wired boards by the number they store. */
const POLLING_HZ = [1000, 500, 250, 125] as const;

/** Fewer keys than this were found: the answer is not a key matrix of these boards. */
const MIN_KEYS = 40;

/** Command and page that hold a layer, on the boards that can read them back. */
interface LayerPlace {
  id: LayerId;
  label: string;
  read: number;
  write: number;
  page: number;
}
const LAYERS: readonly LayerPlace[] = [
  { id: 'base', label: 'Windows', read: V2Cmd.READ_KEYS, write: V2Cmd.WRITE_KEYS, page: 0 },
  { id: 'fn', label: 'Windows Fn', read: V2Cmd.READ_FN_KEYS, write: V2Cmd.WRITE_FN_KEYS, page: 0 },
  { id: 'layer2', label: 'Mac Fn', read: V2Cmd.READ_FN_KEYS, write: V2Cmd.WRITE_FN_KEYS, page: 1 },
  { id: 'layer3', label: 'Mac', read: V2Cmd.READ_KEYS, write: V2Cmd.WRITE_KEYS, page: 1 },
];

const MIRROR = { keymap: 'keymap', macros: 'macros', found: (l: LayerId) => `as-found/${l}` };

export const endorfyDialect = ({ generation }: EndorfyBoard, receiver: boolean): V2Dialect =>
  generation === 'v2'
    ? { chunk: receiver ? 24 : CLASSIC.chunk, lenient: true, custom: V2_CUSTOM }
    : CLASSIC;

/** Until the keyboard has said where its keys are: a picture that takes no colours and no key changes. */
const unplaced = (layout: KeyboardLayout): KeyboardLayout => ({
  ...layout,
  keys: layout.keys.map((k) => ({ ...k, slot: -1, light: null })),
});

const codeAt = (table: Uint8Array, slot: number) => table.subarray(slot * 3, slot * 3 + 3);

export class EndorfyDriver extends EVisionV2Driver {
  protected override readonly effects: readonly V2Effect[];
  protected override readonly maxSpeed: number;
  protected override readonly turned: number;
  private readonly v2: boolean;
  private readonly store: StateStore;
  /** Factory code of every place in the matrix; null when the keyboard did not tell. */
  private factory: Uint8Array | null = null;
  private macroBytes = 0;

  constructor(
    group: HidDeviceGroup,
    iface: HidInterfaceInfo,
    private readonly board: EndorfyBoard,
    receiver: boolean,
    open: (i: HidInterfaceInfo) => Promise<HidTransport>,
    store: StateStore,
  ) {
    super(
      group,
      iface,
      `${board.brand} ${board.model}`,
      unplaced(getLayout(board.layout)),
      open,
      endorfyDialect(board, receiver),
      receiver ? '2.4ghz' : undefined,
    );
    this.v2 = board.generation === 'v2';
    this.effects = EFFECTS[board.generation];
    this.maxSpeed = this.v2 && board.shape === 'compact' && board.receiverId ? 3 : 4;
    this.turned = this.v2 ? 0xff : 1;
    // A receiver and its keyboard are one device: what was changed by cable holds without it too.
    const { serialNumber } = group.identity;
    this.store = new ScopedStateStore(
      store,
      `evision-v2:${board.vendorId}:${board.productId}:${serialNumber ?? ''}`,
    );
  }

  /** Asks the keyboard where its keys and lights are. Without an answer only the effects are offered. */
  protected override async prepare(session: V2Session, macroBytes: number): Promise<void> {
    this.macroBytes = macroBytes;
    try {
      const [factory, leds] = await session.tables([
        [V2Cmd.READ_FACTORY_KEYS, 0, this.slots * 3],
        [V2Cmd.READ_LED_MAP, 0, this.slots],
      ]);
      const placed = this.place(factory!, leds!);
      if (placed.keys.length < MIN_KEYS) return this.useKnownLights();
      this.factory = factory!;
      this.layout = placed;
    } catch (e) {
      if (!(e instanceof ProtocolError)) throw e;
      this.useKnownLights();
    }
  }

  /** The LED numbers of the Omnis are public, so its colours work even if it does not tell them. */
  private useKnownLights(): void {
    const known = V2_BOARDS.find(
      (b) => b.vendorId === this.board.vendorId && b.productId === this.board.productId,
    );
    if (!known) return;
    const layout = v2Layout(known);
    if (layout.keys.every((k) => k.light! < this.slots))
      this.layout = { ...layout, keys: layout.keys.map((k) => ({ ...k, slot: -1 })) };
  }

  /** The key picture with the places the keyboard itself gives. Keys it does not have are left out. */
  private place(factory: Uint8Array, leds: Uint8Array): KeyboardLayout {
    const picture = getLayout(this.board.layout);
    const find = (code: Code) => {
      for (let slot = 0; slot < this.slots; slot++)
        if (sameCode(codeAt(factory, slot), code)) return slot;
      return undefined;
    };
    const found = picture.keys.flatMap((k) => {
      const code = factoryCode(k);
      // The key beside a tall Enter is 32 on some boards and 31, as on American ones, on others.
      const slot = find(code) ?? (k.usage === 0x32 ? find([code[0], 0, 0x31]) : undefined);
      return slot === undefined ? [] : [{ ...k, slot }];
    });
    const lights = found.map((k) => leds[k.slot]!).filter((led) => led !== 0xff);
    // The web app for the Thock V2 colours keys by their place in the matrix; the others have a table.
    const mapped =
      (!this.v2 || this.board.shape === 'celeris') &&
      lights.length > 0 &&
      lights.every((led) => led < this.slots) &&
      new Set(lights).size === lights.length;
    return {
      ...picture,
      keys: found.map((k) => {
        const led = mapped ? leds[k.slot]! : k.slot;
        return {
          ...k,
          slot: sameCode(codeAt(factory, k.slot), FN) ? -1 : k.slot,
          light: led === 0xff ? null : led,
        };
      }),
    };
  }

  // ── What it can do ──────────────────────────────────────────────────────────────────────────────

  override getCapabilities(): Capabilities {
    const c = super.getCapabilities();
    const source = ENDORFY_SOURCE;
    const checked = {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source,
      note: 'Stored by the keyboard and read back after writing.',
    };
    const blind = {
      safety: SafetyLevel.CAUTION,
      source,
      note: 'The keyboard confirms the change but cannot be asked what it holds. OpenKey shows what it last wrote.',
    };
    const untold = (what: string) =>
      feature(FeatureStatus.UNKNOWN, {
        source,
        note: `This keyboard did not say where its keys are, so OpenKey leaves ${what} alone.`,
      });
    c.rgb = { ...c.rgb, source };
    if (this.lit().length) c.perKeyRgb = { ...c.perKeyRgb, source };
    else c.perKeyRgb = untold('the colours of single keys');
    if (this.factory) {
      c.keymap = this.v2
        ? configurable('device', true, Evidence.OBSERVED, checked)
        : configurable('mirror', true, Evidence.OBSERVED, {
            ...blind,
            note: `${blind.note} The first change replaces keys that were changed in ENDORFY’s program.`,
          });
      if (this.v2)
        c.fnLayer = configurable('device', true, Evidence.OBSERVED, {
          ...checked,
          note: 'What a key did when OpenKey first read the layer counts as its default there.',
        });
      if (this.macroBytes) c.macros = configurable('mirror', true, Evidence.OBSERVED, blind);
    } else c.keymap = c.macros = untold('them');
    for (const f of ['winLock', 'nKeyRollover', 'arrowSwap'] as const)
      c[f] = configurable('device', true, Evidence.OBSERVED, checked);
    c.pollingRate = this.v2
      ? feature(FeatureStatus.UNKNOWN, {
          source,
          note: 'ENDORFY’s two programs give the same number different rates, so OpenKey keeps the one that is set.',
        })
      : configurable('device', true, Evidence.OBSERVED, checked);
    if (this.board.receiverId)
      c.battery = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.OBSERVED,
        source,
      });
    return c;
  }

  override async getDeviceInfo(): Promise<DeviceInfo> {
    const info = await super.getDeviceInfo();
    if (!this.v2) return info;
    const version = await this.firmware();
    return {
      ...info,
      battery: await this.getBattery().catch(() => null),
      firmware: version
        ? { version, source: 'firmware version (0xB3)', confidence: Evidence.OBSERVED }
        : info.firmware,
      protocol: { ...info.protocol, name: 'EVision keyboard firmware (Thock V2, Celeris)' },
    };
  }

  /** By cable these boards answer without a version, and ENDORFY's app then shows zeros. */
  private async firmware(): Promise<string | null> {
    const answer = await this.live()
      .ask(V2Cmd.FIRMWARE)
      .catch(() => null);
    const [low = 0, high = 0] = answer?.subarray(7, 9) ?? [];
    if (!low && !high) return null;
    const digits = [high, low].map((v) => v.toString(16).padStart(2, '0')).join('');
    return `V${[...digits].join('.').toUpperCase()}`;
  }

  override async getBattery(): Promise<BatteryStatus | null> {
    if (!this.board.receiverId) return BaseKeyboardDriver.prototype.getBattery.call(this);
    const level = (await this.live().ask(V2Cmd.BATTERY, 6))[7];
    return level && level <= 100 ? { level, charging: null } : null;
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.lit().length)
      throw new ProtocolError('This keyboard did not say where its lights are.');
    await super.setPerKeyRgb(colors);
  }

  // ── Keys ────────────────────────────────────────────────────────────────────────────────────────

  override canAssign(action: KeyAction): boolean {
    return encodes(action, (a) => encodeCode(a, this.v2));
  }
  override getKeyActionKinds(): readonly KeyActionKind[] {
    return ['default', 'disabled', 'keyboard', 'consumer', 'mouse', 'macro'];
  }

  override getLayerIds(): readonly LayerId[] {
    return this.v2 && this.factory ? LAYERS.map((l) => l.id) : ['base'];
  }

  override getLayerLabel(layer: LayerId): string | undefined {
    return this.v2 ? LAYERS.find((l) => l.id === layer)?.label : undefined;
  }

  private matrix(): Uint8Array {
    if (!this.factory) throw new ProtocolError('This keyboard did not say where its keys are.');
    return this.factory;
  }

  private layer(id: LayerId): LayerPlace {
    const place = this.getLayerIds().includes(id) && LAYERS.find((l) => l.id === id);
    if (!place) throw new ProtocolError(`This keyboard has no ${id} layer.`);
    return place;
  }

  /**
   * The table of a layer, and what counts as its factory state. The keyboard tells that only for its
   * main layer; for the others it is what OpenKey found the first time, kept on this computer.
   */
  private async readLayer({ id, read, page }: LayerPlace) {
    const bytes = this.matrix().length;
    const [table] = await this.live().tables([[read, page * bytes, bytes]]);
    if (id === 'base') return { table: table!, factory: this.matrix() };
    const key = MIRROR.found(id);
    const found = await this.store.get<number[]>(key);
    if (found?.length === bytes) return { table: table!, factory: Uint8Array.from(found) };
    await this.store.set(key, [...table!]);
    return { table: table!, factory: table!.slice() };
  }

  private remappable(): number[] {
    return this.layout.keys.flatMap((k) => (k.slot < 0 ? [] : [k.slot]));
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const place = this.layer(layer);
    if (!this.v2) {
      const kept = await this.store.get<Record<number, KeyAction>>(MIRROR.keymap);
      return { layer, slots: kept ?? {}, provenance: kept ? 'mirror' : 'assumed-default' };
    }
    const { table, factory } = await this.readLayer(place);
    const legends = this.matrix();
    const slots: Record<number, KeyAction> = {};
    const own: Record<number, KeyAction> = {};
    for (const slot of this.remappable()) {
      const code = codeAt(table, slot);
      const before = codeAt(factory, slot);
      slots[slot] = sameCode(code, before) ? { kind: 'default' } : decodeCode(code);
      if (!sameCode(before, codeAt(legends, slot))) own[slot] = decodeCode(before);
    }
    return {
      layer,
      slots,
      ...(Object.keys(own).length ? { factory: own } : {}),
      provenance: 'device',
    };
  }

  override async setKeymap({ layer, slots }: KeymapState): Promise<void> {
    const place = this.layer(layer);
    const allowed = new Set(this.remappable());
    const { table, factory } = this.v2
      ? await this.readLayer(place)
      : { table: this.matrix().slice(), factory: this.matrix() };
    // A keyboard that cannot be read is written whole, from what OpenKey last wrote.
    const kept = this.v2 ? {} : (await this.getKeymap(layer)).slots;
    const wanted = withoutDefaults({ ...kept, ...slots });
    const before = table.slice();
    for (const [key, action] of Object.entries(this.v2 ? slots : wanted)) {
      const slot = Number(key);
      if (!allowed.has(slot))
        throw new ProtocolError(`Key ${slot} of this keyboard cannot be changed.`);
      table.set(
        action.kind === 'default' ? codeAt(factory, slot) : encodeCode(action, this.v2),
        slot * 3,
      );
    }
    const at = place.page * table.length;
    if (!this.v2) {
      await this.live().store(place.write, at, table);
      await this.store.set(MIRROR.keymap, wanted);
    } else if (table.some((v, i) => v !== before[i]))
      await this.live().store(place.write, at, table, { cmd: place.read, before });
  }

  // ── Macros ──────────────────────────────────────────────────────────────────────────────────────

  override getMacroPlayModes(): readonly MacroPlayMode[] {
    return PLAY_MODES;
  }

  override getMacroLimits(): MacroLimits {
    return macroLimits(this.macroBytes);
  }

  override async getMacros(): Promise<Macro[]> {
    return (await this.store.get<Macro[]>(MIRROR.macros)) ?? [];
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    this.matrix();
    const limits = this.getMacroLimits();
    for (const m of macros) {
      const problems = validateMacro(m, limits);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    await this.live().store(V2Cmd.WRITE_MACROS, 0, encodeMacros(macros, limits.storageBytes));
    await this.store.set(MIRROR.macros, macros);
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────────

  override getSettingsSchema(): SettingsSchema {
    if (this.v2) return {};
    return { pollingRateHz: POLLING_HZ.map((value) => ({ value, label: `${value} Hz` })) };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const s = await this.live().readSettings(SETTINGS_BYTES);
    const rate = this.v2 ? undefined : POLLING_HZ[s[Setting.POLLING]!];
    return {
      disableWinKey: s[Setting.WIN_LOCK] !== 0,
      nKeyRollover: s[Setting.ROLLOVER] !== 0,
      swapArrows: s[Setting.SWAP_ARROWS] !== 0,
      ...(rate ? { pollingRateHz: rate } : {}),
    };
  }

  override async setSystemSettings(next: SystemSettings): Promise<void> {
    const { pollingRateHz: hz } = next;
    const rate = POLLING_HZ.findIndex((v) => v === hz);
    if (hz !== undefined && (this.v2 || rate < 0))
      throw new ProtocolError(`${hz} Hz is not a setting of this keyboard.`);
    await this.live().changeSettings(SETTINGS_BYTES, (s) => {
      const put = (at: number, on: boolean | undefined, value: number) => {
        // A switch that already stands right keeps its own byte.
        if (on !== undefined && (s[at] !== 0) !== on) s[at] = on ? value : 0;
      };
      put(Setting.WIN_LOCK, next.disableWinKey, this.v2 ? 0xff : 1);
      put(Setting.ROLLOVER, next.nKeyRollover, 0xff);
      put(Setting.SWAP_ARROWS, next.swapArrows, 1);
      if (rate >= 0) s[Setting.POLLING] = rate;
    });
  }

  override async getPollingRate(): Promise<number> {
    const hz = (await this.getSystemSettings()).pollingRateHz;
    if (!hz) throw new ProtocolError('This keyboard did not report a known rate.');
    return hz;
  }
  override setPollingRate(hz: number): Promise<void> {
    return this.setSystemSettings({ pollingRateHz: hz });
  }
}
