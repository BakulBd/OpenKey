import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  actionsEqual,
  clamp,
  configurable,
  describeAction,
  emptyCapabilities,
  feature,
  sleep as realSleep,
  travelScale,
  usageName,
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
  Macro,
  MacroLimits,
  MacroPlayMode,
  PerKeyRgb,
  Rgb,
  PhysicalKey,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { loadRoyuanBoard, royuanLayout, royuanName } from './boards.js';
import type { RoyuanModel } from './boards.js';
import {
  Cmd,
  DELAY_MS,
  FLAG_FIXED,
  FLAG_RAINBOW,
  GEN2_WRITE_CHUNK,
  MAX_MODE,
  MODES,
  MORE_MODES,
  MagParam,
  PICTURE_MODE,
  REPORT_BYTES,
  ROYUAN_PROTOCOL_ID,
} from './constants.js';
import {
  SLOTS,
  SLOT_BYTES,
  WRITABLE_SLOTS,
  bytesOf,
  codeOf,
  decodeSlot,
  encodeSlot,
  functionLabel,
  isFnCode,
} from './keymap.js';
import { MACRO_BYTES, MACRO_LIMITS, decodeMacro, encodeMacro, hasEnd } from './macros.js';
import { isAnswer, packet } from './packet.js';

const GRID_COLUMNS = 16;

export type RoyuanFamily = 'yc500' | 'gen2';

/** One command channel; every exchange is SET then GET, paced. */
export class RoyuanSession {
  constructor(
    readonly transport: HidTransport,
    private readonly delayMs = DELAY_MS,
    private readonly sleep: (ms: number) => Promise<void> = realSleep,
  ) {}

  /** Sends a GET-style command and returns the reply, or null when the firmware did not answer it. */
  async query(bytes: readonly number[]): Promise<Uint8Array | null> {
    const req = packet(bytes);
    await this.transport.sendFeatureReport(0, req);
    await this.sleep(this.delayMs);
    const reply = await this.transport.receiveFeatureReport(0, REPORT_BYTES);
    return isAnswer(reply, req) ? reply : null;
  }

  async write(
    bytes: readonly number[],
    checksum: 'bit7' | 'bit8',
    tail: readonly number[] = [],
  ): Promise<void> {
    await this.transport.sendFeatureReport(0, packet(bytes, checksum, tail));
    await this.sleep(this.delayMs);
  }

  /** Bulk page reads return raw page bytes without an opcode echo. */
  async page(bytes: readonly number[]): Promise<Uint8Array> {
    await this.transport.sendFeatureReport(0, packet(bytes));
    await this.sleep(this.delayMs);
    const page = await this.transport.receiveFeatureReport(0, REPORT_BYTES);
    // Pages are written back whole: a missing end would be stored as zeroes.
    if (page.length < REPORT_BYTES) throw new ProtocolError('Incomplete answer from the keyboard.');
    return page;
  }
}

/** Identify reply → device id (the vendor's model record number). */
export const deviceIdOf = (r: Uint8Array): number =>
  (r[1]! | (r[2]! << 8) | (r[3]! << 16) | (r[4]! << 24)) >>> 0;

/**
 * Speed is a frame divider, inverted: yc500 takes 1..5 (host 0 → 5), gen2 takes 0..4 (host 4 → 0).
 */
export const speedToWire = (host: number, f: RoyuanFamily): number =>
  f === 'yc500' ? 5 - host : 4 - host;
export const speedFromWire = (wire: number, f: RoyuanFamily): number =>
  Math.max(0, Math.min(4, f === 'yc500' ? 5 - wire : 4 - wire));

export interface RoyuanActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}

/** An Fn layer: its place in the commands, and what its keys do from the factory where that is known. */
interface FnLayer {
  id: LayerId;
  /** gen2 keeps separate Fn layers for Windows (0) and Mac (1). */
  system: number;
  index: number;
  label?: string;
  factory?: ReadonlyMap<number, number>;
}

const WAVE: readonly Direction[] = ['right', 'left', 'down', 'up'];
/** What the high half of byte 4 means for the effects that have a direction. */
const DIRECTIONS: Readonly<Record<number, readonly Direction[]>> = {
  4: WAVE,
  11: ['outwards', 'inwards'],
  12: ['right', 'left'],
  15: ['anticlockwise', 'clockwise'],
  24: ['right', 'left'],
};
const CHOICES: Readonly<Record<string, Direction>> = {
  right: 'right',
  left: 'left',
  down: 'down',
  up: 'up',
  out: 'outwards',
  in: 'inwards',
  'anti-clockwise': 'anticlockwise',
  clockwise: 'clockwise',
};

const PICTURE_BYTES = SLOTS * 3;
const PICTURE_PAGES = PICTURE_BYTES / REPORT_BYTES;
/** The colour bytes the app sends along with the per-key effect. */
const PICTURE_COLOR = [0, 200, 200] as const;

/** Travel arrays: bytes per key, and the lowest point, which yc500 stores as 0. */
const TRAVEL_FORMAT = {
  gen2: { bytes: 2, perMm: 100, lowest: 0 },
  yc500: { bytes: 1, perMm: 10, lowest: 0.1 },
} as const;
/** Travel in mm that 255 stands for in OpenKey's editors. */
const FULL_TRAVEL = 4;
/** The finest step 0–255 can show over that travel. */
const FINEST_STEP = 0.02;
/** For a magnetic board that is not listed: what most of the listed ones share. */
const UNLISTED_TRAVEL = [3.1, FINEST_STEP, 0.2, 2] as const;

const SLEEP_MINUTES = [1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60];
const NEVER = 0;
/** Firmware stores a change a moment after the last packet of it. */
const SETTLE_MS = 200;

const sameBytes = (a: ArrayLike<number>, b: ArrayLike<number>, n = b.length): boolean => {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** Full brightness of a colour is sent as FA, as the vendor software does for white. */
const storedColor = ({ r, g, b }: Rgb): Rgb => {
  const c = (v: number) => clamp(v, 0, 0xfa);
  return { r: c(r), g: c(g), b: c(b) };
};

/**
 * ROYUAN driver. The identify answer is a device number, and ROYUAN's own web driver has a list of
 * them: a listed keyboard gets its name, its drawing, its factory key map, its light effects and the
 * features the app has for it. Any other keyboard of the family gets lighting and its key map, with
 * the keys labelled by what they type.
 */
export class RoyuanDriver extends BaseKeyboardDriver {
  readonly protocolId = ROYUAN_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: RoyuanSession | null = null;
  family: RoyuanFamily = 'gen2';
  firmware: string | null = null;
  profile = 0;
  /** The keyboard's entry in ROYUAN's app. */
  board: RoyuanModel | null = null;
  /** Base-layer slots of a board that is not listed, as read at connect: they shape the layout. */
  private base: Uint8Array | null = null;
  /** An unlisted gen2 board answers the magnetic arrays with distances that make sense. */
  private foundMagnetic = false;
  /** Sleep time in seconds as last read, so that the list of choices has it. */
  private sleepNow: number | undefined;
  /** Macros read in this session: only these are erased when they are taken off the list. */
  private readonly seenMacros = new Set<number>();
  private readonly store: StateStore;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly deviceId: number,
    private readonly opts: {
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
      store?: StateStore;
      delayMs?: number;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.store = opts.store ?? new MemoryStateStore();
  }

  private s(): RoyuanSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  private get gen2(): boolean {
    return this.family === 'gen2';
  }

  private async settle(): Promise<void> {
    if (this.opts.delayMs !== 0) await (this.opts.sleep ?? realSleep)(SETTLE_MS);
  }

  async connect(): Promise<void> {
    this.session = new RoyuanSession(
      await this.opts.open(this.iface),
      this.opts.delayMs ?? DELAY_MS,
      this.opts.sleep,
    );
    this.board = this.deviceId ? await loadRoyuanBoard(this.deviceId) : null;
    const rev = await this.session.query([Cmd.REVISION]);
    const word = rev ? (rev[2]! << 8) | rev[1]! : 0;
    // The app picks the command set by the device number alone.
    this.family = this.board ? (this.board.gen2 ? 'gen2' : 'yc500') : word ? 'yc500' : 'gen2';
    if (word) this.firmware = word.toString(16);
    else {
      const id = await this.session.query([Cmd.IDENTIFY]);
      const v = this.gen2 && id ? (id[8]! << 8) | id[7]! : 0;
      this.firmware = v ? v.toString(16) : null;
    }
    const p = await this.session.query([this.gen2 ? Cmd.GET_PROFILE_GEN2 : Cmd.GET_PROFILE_YC500]);
    this.profile = p && p[1]! < this.profileCount ? p[1]! : 0;
    if (this.board) {
      if (this.board.sleep) this.sleepNow = (await this.readSleep().catch(() => null))?.[2];
      return;
    }
    this.base = await this.readTable('base').catch(() => null);
    if (this.gen2 && this.base) this.foundMagnetic = await this.looksMagnetic(this.base);
  }

  /** Profiles in the keyboard. gen2 magnetic boards count four key layers for each. */
  private get profileCount(): number {
    const n = this.board?.profiles;
    if (!n) return 4;
    return this.gen2 && (this.board!.travel || this.board!.travelCode) ? Math.ceil(n / 4) : n;
  }

  /** An unlisted gen2 board: most of its first 32 keys have an actuation point of 0.1–4 mm. */
  private async looksMagnetic(base: Uint8Array): Promise<boolean> {
    const page = await this.s()
      .page([Cmd.GET_MAGNETISM, MagParam.ACTUATION, 1, 0])
      .catch(() => null);
    // Firmware without the command replays its last answer, which was the end of the key map.
    if (!page || sameBytes(page, base.subarray(7 * 64, 8 * 64))) return false;
    let valid = 0;
    for (let i = 0; i < 64; i += 2) {
      const v = page[i]! | (page[i + 1]! << 8);
      if (v >= 10 && v <= 400) valid++;
    }
    return valid >= 8;
  }

  private get fnLayers(): FnLayer[] {
    const b = this.board;
    if (!b) return this.gen2 ? [] : [{ id: 'fn', system: 0, index: 0 }];
    const count = b.ownKeys ? 0 : (b.fnLayers ?? 0);
    const systems = b.gen2 ? 2 : 1;
    const out: FnLayer[] = [];
    for (let system = 0; system < systems; system++)
      for (let index = 0; index < count; index++) {
        const n = out.length + 1;
        const name = count > 1 ? `FN${index + 1} layer` : 'FN layer';
        out.push({
          id: n === 1 ? 'fn' : `layer${n}`,
          system,
          index,
          ...(systems > 1
            ? { label: `${name} (${system ? 'Mac' : 'Windows'})` }
            : count > 1
              ? { label: name }
              : {}),
          // The app has one factory table for each system, for its first Fn layer.
          ...(index === 0 ? { factory: system ? b.fnMac : b.fn } : {}),
        });
      }
    return out;
  }

  private fnLayer(layer: LayerId): FnLayer | null {
    if (layer === 'base') return null;
    const hit = this.fnLayers.find((l) => l.id === layer);
    if (!hit) throw new ProtocolError(`Layer ${layer} does not exist on this keyboard.`);
    return hit;
  }

  private requireKeys(): void {
    if (this.board?.ownKeys)
      throw new ProtocolError(
        'The maker’s app uses other key commands for this keyboard; OpenKey does not know them.',
      );
  }

  /** Reads one layer's 512-byte slot table (eight 64-byte pages). */
  private async readTable(layer: LayerId): Promise<Uint8Array> {
    this.requireKeys();
    const fn = this.fnLayer(layer);
    const out = new Uint8Array(SLOTS * SLOT_BYTES);
    for (let page = 0; page < 8; page++) {
      const req = this.gen2
        ? fn
          ? [Cmd.GET_FN, fn.system, fn.index, 0xff, page]
          : [Cmd.GET_KEYMAP_GEN2, this.profile, 0xff, page, 0]
        : fn
          ? [Cmd.GET_FN, fn.index, page]
          : [Cmd.GET_KEYMAP_YC500, this.profile, page];
      out.set((await this.s().page(req)).subarray(0, 64), page * 64);
    }
    return out;
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  /**
   * A listed board has its drawing. For any other, which physical key a slot is is not known, so the
   * layout is a grid of the slots that hold a key on the base layer, each labelled with what it types.
   */
  getLayout(): KeyboardLayout {
    if (this.board) return royuanLayout(this.board);
    if (!this.base) return getLayout('ak820-pro');
    const keys: PhysicalKey[] = [];
    for (let slot = 0; slot < SLOTS; slot++) {
      const a = decodeSlot(this.base.subarray(slot * 4, slot * 4 + 4), false);
      if (a.kind === 'disabled') continue;
      const n: number = keys.length;
      keys.push({
        id: `s${slot}`,
        label: describeAction(a, usageName),
        slot,
        light: null,
        usage: a.kind === 'keyboard' ? a.usage : 0,
        x: n % GRID_COLUMNS,
        y: Math.floor(n / GRID_COLUMNS),
        w: 1,
        h: 1,
      });
    }
    return {
      id: `royuan-${this.deviceId}`,
      name: 'Key slots (labelled by the base layer)',
      width: Math.min(GRID_COLUMNS, keys.length),
      height: Math.ceil(keys.length / GRID_COLUMNS),
      keys,
      source: 'base-layer read',
    };
  }

  /**
   * An empty entry switches a key off on the normal layer and falls through on the Fn layer. Only a
   * listed board's normal layer has a default: the keyboard itself does not say what it was.
   */
  override canAssign(action: KeyAction, layer: LayerId = 'base'): boolean {
    return encodes(action, (a) => this.encode(a, layer, 0));
  }
  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    const kinds: KeyActionKind[] = layer === 'base' ? ['disabled'] : ['default'];
    if (layer === 'base' && this.board) kinds.unshift('default');
    kinds.push('keyboard', 'consumer', 'mouse', 'system');
    if (this.board) kinds.push('macro');
    if (this.getSpecialActions().length) kinds.push('special');
    return kinds;
  }

  /** The functions with a name that this board's own factory layers have. */
  override getSpecialActions(): readonly { code: number; label: string }[] {
    const b = this.board;
    if (!b || b.ownKeys) return [];
    const codes = new Set([...b.base.values(), ...b.fn.values(), ...b.fnMac.values()]);
    return [...codes].flatMap((code) => {
      const label = functionLabel(code);
      return label ? [{ code, label }] : [];
    });
  }

  override getLayerIds(): readonly LayerId[] {
    return ['base', ...this.fnLayers.map((l) => l.id)];
  }

  override getLayerLabel(layer: LayerId): string | undefined {
    return this.fnLayers.find((l) => l.id === layer)?.label;
  }

  private factory(layer: LayerId): ReadonlyMap<number, number> | undefined {
    return layer === 'base' ? this.board?.base : this.fnLayer(layer)?.factory;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const fn = this.fnLayer(layer) !== null;
    const table = await this.readTable(layer);
    const factory = this.factory(layer);
    const runs = await this.macroRuns(table);
    const slots: Record<number, KeyAction> = {};
    const defaults: Record<number, KeyAction> = {};
    for (const k of this.getLayout().keys) {
      if (k.slot < 0) continue;
      const bytes = table.subarray(k.slot * 4, k.slot * 4 + 4);
      const code = codeOf(bytes);
      const own = factory ? (factory.get(k.slot) ?? 0) : undefined;
      slots[k.slot] =
        code === own
          ? { kind: 'default' }
          : fn && code === 0 && own
            ? { kind: 'raw', bytes: [0, 0, 0, 0], label: 'Same as without Fn' }
            : decodeSlot(bytes, fn, (i) => runs.get(i) ?? 1);
      // Printed nowhere on the key: what an Fn layer does from the factory.
      if (fn && own) defaults[k.slot] = decodeSlot(bytesOf(own), true);
    }
    return {
      layer,
      slots,
      ...(Object.keys(defaults).length ? { factory: defaults } : {}),
      provenance: 'device',
      updatedAt: new Date().toISOString(),
    };
  }

  /** The four bytes for an action; `default` is the factory entry where it is known. */
  private encode(action: KeyAction, layer: LayerId, slot: number): number[] {
    const fn = layer !== 'base';
    const factory = this.factory(layer);
    if (action.kind === 'default' && factory) return bytesOf(factory.get(slot) ?? 0);
    if (action.kind === 'macro' && !this.board)
      throw new ProtocolError('Macros are written only on keyboards ROYUAN’s app lists.');
    if (action.kind === 'special' && !this.getSpecialActions().some((s) => s.code === action.code))
      throw new ProtocolError('This keyboard’s own layers do not have that function.');
    return encodeSlot(action, fn);
  }

  /**
   * Reads the layer, changes the given keys and reads it again. yc500 takes one packet per key, gen2
   * the whole layer (126 slots) in nine packets, as RK's and ROYUAN's web drivers write it. Some yc500
   * firmware drops single-key writes; the read-back reports that instead of assuming success.
   */
  override async setKeymap(state: KeymapState): Promise<void> {
    const layer = state.layer;
    const isFn = this.fnLayer(layer) !== null;
    const before = await this.readTable(layer);
    const known = await this.macroRuns(before);
    const next = before.slice(0, WRITABLE_SLOTS * SLOT_BYTES);
    const changed: number[] = [];
    const runs = new Map<number, number>();
    for (const [slotStr, action] of Object.entries(state.slots)) {
      const slot = Number(slotStr);
      const old = before.subarray(slot * 4, slot * 4 + 4);
      if (action.kind === 'macro' && (action.mode === 'once' || action.mode === 'repeat')) {
        const count = action.mode === 'once' ? 1 : clamp(action.repeat, 1, 0xffff);
        if ((runs.get(action.index) ?? count) !== count)
          throw new ProtocolError(
            `Macro ${action.index + 1} is on two keys with different repeat counts; this keyboard keeps one count per macro.`,
          );
        runs.set(action.index, count);
      }
      const value = this.encode(action, layer, slot);
      if (sameBytes(value, old)) continue;
      // The same key written another way (`00 E0 04 00` and `00 00 E0 04`) stays as it is.
      if (
        actionsEqual(
          action,
          decodeSlot(old, isFn, (i) => known.get(i) ?? 1),
        )
      )
        continue;
      if (!Number.isInteger(slot) || slot < 0 || slot >= WRITABLE_SLOTS)
        throw new ProtocolError(`Slot ${slot} is not written.`);
      if (isFnCode(codeOf(old)))
        throw new ProtocolError('Fn keys are not changed: they open the keyboard’s other layer.');
      next.set(value, slot * 4);
      changed.push(slot);
    }
    for (const [index, count] of runs) await this.setMacroRuns(index, count);
    if (!changed.length) return;
    if (this.gen2) await this.writeGen2Layer(layer, next);
    else {
      const fn = this.fnLayer(layer);
      const cmd = fn ? [Cmd.SET_FN_KEY_YC500, fn.index] : [Cmd.SET_KEY_YC500, this.profile];
      for (const slot of changed)
        await this.s().write(
          [...cmd, slot],
          'bit7',
          Array.from(next.subarray(slot * 4, slot * 4 + 4)),
        );
    }
    await this.settle();
    const after = await this.readTable(layer);
    const missed = changed.filter(
      (slot) => !sameBytes(after.subarray(slot * 4), next.subarray(slot * 4, slot * 4 + 4)),
    );
    if (missed.length)
      throw new ReadbackMismatchError(
        `The keyboard did not keep ${missed.length} key(s).${this.gen2 ? '' : ' This firmware may ignore single-key writes.'}`,
        { slots: missed },
      );
    if (layer === 'base' && this.base) this.base = after;
  }

  private async writeGen2Layer(layer: LayerId, data: Uint8Array): Promise<void> {
    const fn = this.fnLayer(layer);
    const pages = Math.ceil(data.length / GEN2_WRITE_CHUNK);
    for (let page = 0; page < pages; page++) {
      const chunk = data.subarray(page * GEN2_WRITE_CHUNK, (page + 1) * GEN2_WRITE_CHUNK);
      const last = page === pages - 1 ? 1 : 0;
      await this.s().write(
        fn
          ? [Cmd.SET_FN_GEN2, fn.system, fn.index, 0xff, page, chunk.length, last]
          : [Cmd.SET_KEYMAP_GEN2, this.profile, 0xff, page, chunk.length, last, 0],
        'bit7',
        Array.from(chunk),
      );
    }
  }

  // ── Macros ──────────────────────────────────────────────────────────────────────────────────────

  override getMacroPlayModes(): readonly MacroPlayMode[] {
    return ['once', 'repeat', 'toggle', 'while-held'];
  }
  override getMacroLimits(): MacroLimits {
    return this.macrosOffered ? MACRO_LIMITS : super.getMacroLimits();
  }

  private get macrosOffered(): boolean {
    return !!this.board && !this.board.ownKeys;
  }

  private async readMacro(index: number): Promise<Uint8Array> {
    const out = new Uint8Array(MACRO_BYTES);
    for (let page = 0; page < MACRO_BYTES / REPORT_BYTES; page++) {
      out.set((await this.s().page([Cmd.GET_MACRO, index, page])).subarray(0, 64), page * 64);
      if (hasEnd(out.subarray(0, (page + 1) * 64))) break;
    }
    return out;
  }

  private async writeMacro(index: number, data: Uint8Array): Promise<void> {
    const pages = Math.ceil(data.length / GEN2_WRITE_CHUNK);
    for (let page = 0; page < pages; page++) {
      const chunk = new Uint8Array(GEN2_WRITE_CHUNK);
      chunk.set(data.subarray(page * GEN2_WRITE_CHUNK, (page + 1) * GEN2_WRITE_CHUNK));
      await this.s().write(
        [
          this.gen2 ? Cmd.SET_MACRO_GEN2 : Cmd.SET_MACRO_YC500,
          index,
          page,
          GEN2_WRITE_CHUNK,
          page === pages - 1 ? 1 : 0,
        ],
        'bit7',
        Array.from(chunk),
      );
    }
    await this.settle();
    if (!sameBytes(await this.readMacro(index), data))
      throw new ReadbackMismatchError(`The keyboard did not keep macro ${index + 1}.`, { index });
  }

  /** How often the macros on this layer's keys play. */
  private async macroRuns(table: Uint8Array): Promise<Map<number, number>> {
    const out = new Map<number, number>();
    if (!this.macrosOffered) return out;
    for (let slot = 0; slot < SLOTS; slot++) {
      const index = table[slot * 4 + 2]!;
      if (table[slot * 4] !== 0x09 || table[slot * 4 + 1] !== 0 || out.has(index)) continue;
      out.set(index, decodeMacro(await this.readMacro(index), index)?.runs ?? 1);
    }
    return out;
  }

  private async setMacroRuns(index: number, runs: number): Promise<void> {
    const raw = await this.readMacro(index);
    const now = decodeMacro(raw, index);
    // The count is part of the macro, so an empty one has no place for it.
    if (!now && runs > 1)
      throw new ProtocolError(
        `Macro ${index + 1} is empty. Record it first, then choose how often it plays.`,
      );
    if (!now || now.runs === runs) return;
    let end = 2;
    while (!sameBytes(raw.subarray(end, end + 4), [0, 0, 0, 0]) && end + 4 < raw.length) end++;
    const next = raw.slice(0, end + 4);
    next[0] = runs & 0xff;
    next[1] = runs >> 8;
    await this.writeMacro(index, next);
  }

  private get macroNames(): string {
    return `royuan/${this.deviceId}/macro-names`;
  }

  override async getMacros(): Promise<Macro[]> {
    if (!this.macrosOffered) return super.getMacros();
    const names = (await this.store.get<Record<number, string>>(this.macroNames)) ?? {};
    const out: Macro[] = [];
    for (let index = 0; index < MACRO_LIMITS.slots; index++) {
      const hit = decodeMacro(await this.readMacro(index), index);
      if (!hit) continue;
      this.seenMacros.add(index);
      out.push({ ...hit.macro, ...(names[index] ? { name: names[index] } : {}) });
    }
    return out;
  }

  /** Writes the macros that changed; one that was read before and is gone from the list is emptied. */
  override async setMacros(macros: Macro[]): Promise<void> {
    if (!this.macrosOffered) return super.setMacros(macros);
    for (const m of macros) {
      const problems = validateMacro(m, MACRO_LIMITS);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
      encodeMacro(m);
    }
    for (const m of macros) {
      const now = decodeMacro(await this.readMacro(m.index), m.index);
      const data = encodeMacro(m, now?.runs ?? 1);
      if (now && sameBytes(encodeMacro(now.macro, now.runs), data, data.length)) continue;
      await this.writeMacro(m.index, data);
      this.seenMacros.add(m.index);
    }
    for (const index of this.seenMacros) {
      if (macros.some((m) => m.index === index)) continue;
      await this.writeMacro(index, new Uint8Array(6));
      this.seenMacros.delete(index);
    }
    await this.store.set(
      this.macroNames,
      Object.fromEntries(macros.flatMap((m) => (m.name ? [[m.index, m.name]] : []))),
    );
  }

  // ── What the keyboard can do ────────────────────────────────────────────────────────────────────

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.VERIFIED,
      source: 'identify 0x8F',
    });
    const b = this.board;
    const APP = 'ROYUAN’s own web driver (iotdriver.qmk.top), entry for this device number';
    if (this.transport !== 'usb') {
      for (const f of ['rgb', 'keymap'] as const)
        c[f] = feature(FeatureStatus.TRANSPORT_LIMITED, {
          confidence: Evidence.INFERRED,
          note: 'Through the receiver every packet must be relayed; connect the cable.',
        });
      return c;
    }
    const write = (source: string, extra: { note?: string; value?: string } = {}) =>
      configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source,
        ...extra,
      });
    c.factoryDefaults = feature(FeatureStatus.NOT_SUPPORTED, {
      confidence: Evidence.OBSERVED,
      note: 'Factory reset exists; OpenKey never sends it.',
    });
    if (!b) {
      c.rgb = write('LEDPARAM 0x87/0x07 (sharkfin, hardware-tested on other boards)', {
        note: 'Some boards swap “fixed colour” and “rainbow”; the brightness range is 0–4 on most boards.',
      });
      c.keymap = write(
        this.gen2
          ? 'RK’s own web driver (drive.rkgaming.com, ROYUAN SET_KEYMATRIX 0x0A): the whole layer in nine packets; read with 0x8A'
          : 'sharkfin: 0x89 read, 0x13 single-slot write (hardware-tested)',
        {
          note: 'This keyboard is not in ROYUAN’s app list, so its keys are labelled by what they type on the base layer. Every write is read back.',
        },
      );
      c.fnLayer = this.fnLayers.length
        ? write('sharkfin: 0x90 read, 0x15 single-slot write')
        : feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, { confidence: Evidence.INFERRED });
      for (const f of ['macros', 'perKeyRgb', 'sleep', 'keyResponse', 'tft'] as const)
        c[f] = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
          confidence: Evidence.INFERRED,
          note: 'OpenKey writes these only on keyboards ROYUAN’s app lists: the app says which board has them.',
        });
    } else {
      c.rgb = b.effects.length
        ? write(APP)
        : feature(FeatureStatus.NOT_SUPPORTED, {
            confidence: Evidence.INFERRED,
            note: 'The maker’s app lists this version without lights.',
          });
      if (b.ownKeys) {
        const reason =
          'The maker’s app uses other key commands for this keyboard. OpenKey does not know them yet, so it leaves the keys alone.';
        for (const f of ['keymap', 'fnLayer', 'macros', 'perKeyRgb'] as const)
          c[f] = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
            confidence: Evidence.INFERRED,
            note: reason,
            blockedReason: reason,
          });
      } else {
        c.keymap = write(APP, { note: 'Every write is read back.' });
        c.fnLayer = this.fnLayers.length
          ? write(APP)
          : feature(FeatureStatus.NOT_SUPPORTED, {
              confidence: Evidence.INFERRED,
              note: 'The maker’s app has no Fn layer to edit on this keyboard.',
            });
        c.macros = write(APP, {
          note: 'The keyboard keeps one repeat count for each macro, not for each key.',
        });
        c.perKeyRgb = this.hasPicture
          ? write(APP)
          : feature(FeatureStatus.NOT_SUPPORTED, {
              confidence: Evidence.INFERRED,
              note: 'The maker’s app has no per-key colours for this keyboard.',
            });
      }
      if (b.sleep)
        c.sleep = write(APP, {
          note: 'One time for Bluetooth and the 2.4 GHz receiver. The lights go off at that time at the latest.',
        });
      if (b.debounce) c.keyResponse = write(APP, { value: `1–${b.debounce} ms` });
    }
    if (this.magnetic) {
      const source = b ? APP : 'ROYUAN’s own web driver (0xE5/0x65, gen2 format)';
      c.actuation = write(source, {
        note: 'Actuation point of every key, read from the keyboard and read back after a change.',
      });
      c.rapidTrigger = write(source, {
        note: 'On or off for every key, with its press and release distance.',
      });
    } else if (b?.travelCode)
      for (const f of ['actuation', 'rapidTrigger'] as const)
        c[f] = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
          confidence: Evidence.INFERRED,
          note: 'The maker’s app scales the distances of this keyboard by the version of its radio chip, which OpenKey cannot read.',
        });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const id = this.group.identity;
    return {
      model: this.board ? royuanName(this.board) : id.productName || 'ROYUAN keyboard',
      profileId: `royuan-${this.deviceId}`,
      identity: id,
      firmware: {
        version: this.firmware,
        source: this.gen2 ? 'identify bytes 7..8' : 'GET 0x80',
        confidence: this.firmware ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: `ROYUAN (${this.family})` },
      battery: null,
      fields: [
        {
          key: 'deviceId',
          label: 'Device record',
          value: this.deviceId,
          confidence: Evidence.VERIFIED,
          source: 'identify 0x8F',
        },
        {
          key: 'family',
          label: 'Command set',
          value: this.family,
          confidence: Evidence.OBSERVED,
          source: this.board ? 'ROYUAN’s app, by device number' : 'GET 0x80 (zeros on gen2)',
        },
        {
          key: 'profile',
          label: 'Active profile',
          value: this.profile + 1,
          confidence: Evidence.INFERRED,
          source: this.gen2 ? 'GET 0x84' : 'GET 0x85',
        },
      ],
    };
  }

  // ── Lighting ────────────────────────────────────────────────────────────────────────────────────

  private get flags(): readonly [fixed: number, rainbow: number] {
    return this.board?.flags ?? [FLAG_FIXED, FLAG_RAINBOW];
  }

  /** The keyboard stores how far the speed is below this. */
  private get speedFrom(): number {
    return this.board ? (this.board.speedMax ?? 4) : speedToWire(0, this.family);
  }

  override getRgbEffects(): EffectCatalog {
    const b = this.board;
    if (!b)
      return {
        effects: MODES.map(([id, name]) => ({
          id,
          name,
          controls: {
            color: true,
            colorful: true,
            brightness: true,
            speed: id !== 1,
            direction: [],
          },
        })),
        brightness: { min: 0, max: 4 },
        speed: { min: 0, max: 4 },
      };
    const [fixed, rainbow] = this.flags;
    const names = new Map(MODES);
    const effects = b.effects.map(([id, colors, , speed, choices = '']) => ({
      id,
      name: names.get(id) ?? MORE_MODES[id] ?? `Effect ${id}`,
      controls: {
        color: (colors & 1) !== 0,
        // Boards with one flag for both cannot tell them apart.
        colorful: (colors & 2) !== 0 && fixed !== rainbow,
        brightness: true,
        speed: speed > 0,
        direction: DIRECTIONS[id]
          ? choices.split(' ').flatMap((name) => (CHOICES[name] ? [CHOICES[name]] : []))
          : [],
      },
    }));
    return {
      effects: [
        {
          id: 0,
          name: 'Off',
          controls: {
            color: false,
            colorful: false,
            brightness: false,
            speed: false,
            direction: [],
          },
        },
        ...effects,
      ],
      brightness: { min: 0, max: Math.max(...b.effects.map((e) => e[2])) },
      speed: { min: 0, max: Math.max(...b.effects.map((e) => e[3])) },
      offEffect: 0,
      storedColor,
      ...(this.hasPicture ? { customEffect: PICTURE_MODE } : {}),
    };
  }

  private async readLed(): Promise<Uint8Array> {
    const r = await this.s().query([Cmd.GET_LEDPARAM]);
    if (!r) throw new ProtocolError('The keyboard did not answer the lighting read.');
    return r;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const r = await this.readLed();
    const { speed } = this.getRgbEffects();
    const [fixed, rainbow] = this.flags;
    return {
      effect: r[1]!,
      speed: clamp(this.speedFrom - r[2]!, speed.min, speed.max),
      brightness: r[3]!,
      colorful: rainbow !== fixed && (r[4]! & 0x0f) === rainbow,
      color: { r: r[5]!, g: r[6]!, b: r[7]! },
      direction: DIRECTIONS[r[1]!]?.[r[4]! >> 4] ?? 'right',
    };
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const catalog = this.getRgbEffects();
    const effect = catalog.effects.find((e) => e.id === config.effect);
    if (!effect || (!this.board && config.effect > MAX_MODE))
      throw new ProtocolError(`Lighting mode ${config.effect} is not offered for this keyboard.`);
    const before = await this.readLed();
    const picture = config.effect === PICTURE_MODE;
    // An effect that is on already keeps its variant; a new one starts with its first.
    let option = before[1] === config.effect || !this.board ? before[4]! >> 4 : 0;
    if (effect.controls.direction.includes(config.direction))
      option = DIRECTIONS[config.effect]!.indexOf(config.direction);
    if (picture) option = 0;
    const [fixed, rainbow] = this.flags;
    const flag = picture ? 0 : !config.colorful ? fixed : rainbow;
    const kept = storedColor(config.color);
    const body = [
      Cmd.SET_LEDPARAM,
      config.effect,
      this.speedFrom - clamp(config.speed, catalog.speed.min, catalog.speed.max),
      clamp(config.brightness, catalog.brightness.min, catalog.brightness.max),
      (option << 4) | flag,
      ...(picture ? PICTURE_COLOR : [kept.r, kept.g, kept.b]),
    ];
    await this.s().write(body, 'bit8');
    const after = await this.readLed();
    const bad = [1, 2, 3, 4, 5, 6, 7].filter((i) => after[i] !== body[i]);
    if (bad.length)
      throw new ReadbackMismatchError('The keyboard did not keep the lighting setting.', {
        bytes: bad,
      });
  }

  private get hasPicture(): boolean {
    const b = this.board;
    return (
      !!b &&
      !b.ownKeys &&
      b.effects.some(([id]) => id === PICTURE_MODE) &&
      b.effects.some(([, colors]) => (colors & 1) !== 0)
    );
  }

  private async readPicture(): Promise<Uint8Array> {
    const out = new Uint8Array(PICTURE_BYTES);
    for (let page = 0; page < PICTURE_PAGES; page++)
      out.set(
        await this.s().page(
          this.gen2 ? [Cmd.GET_PICTURE, 0, 0xff, page] : [Cmd.GET_PICTURE, 0, page],
        ),
        page * REPORT_BYTES,
      );
    return out;
  }

  private get lights(): number[] {
    return this.getLayout().keys.flatMap((k) =>
      k.light !== null && k.light < WRITABLE_SLOTS ? [k.light] : [],
    );
  }

  /** The keyboard's first picture. */
  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.hasPicture) return super.getPerKeyRgb();
    const raw = await this.readPicture();
    return Object.fromEntries(
      this.lights.map((i) => [i, { r: raw[i * 3]!, g: raw[i * 3 + 1]!, b: raw[i * 3 + 2]! }]),
    );
  }

  /** Changes the first picture, reads it back and shows it. */
  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.hasPicture) return super.setPerKeyRgb(colors);
    const next = await this.readPicture();
    for (const i of this.lights) {
      const c = colors[i];
      if (c) next.set([c.r, c.g, c.b], i * 3);
    }
    const data = next.subarray(0, WRITABLE_SLOTS * 3);
    const pages = Math.ceil(data.length / GEN2_WRITE_CHUNK);
    for (let page = 0; page < pages; page++) {
      const chunk = data.subarray(page * GEN2_WRITE_CHUNK, (page + 1) * GEN2_WRITE_CHUNK);
      await this.s().write(
        this.gen2
          ? [Cmd.SET_PICTURE, 0, 0xff, page, chunk.length, page === pages - 1 ? 1 : 0]
          : [Cmd.SET_PICTURE, 0, PICTURE_BYTES & 0xff, PICTURE_BYTES >> 8, page],
        'bit7',
        Array.from(chunk),
      );
    }
    await this.settle();
    if (!sameBytes(await this.readPicture(), data))
      throw new ReadbackMismatchError('The keyboard did not keep the per-key colours.');
    const now = await this.getRgbConfig();
    if (now.effect !== PICTURE_MODE || now.brightness === 0)
      await this.setRgbConfig({
        ...now,
        effect: PICTURE_MODE,
        brightness: now.brightness || this.getRgbEffects().brightness.max,
      });
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────────

  /** Seconds: lights off on Bluetooth and 2.4 GHz, sleep on Bluetooth and 2.4 GHz. */
  private async readSleep(): Promise<[number, number, number, number] | null> {
    const r = await this.s().query([this.gen2 ? Cmd.GET_SLEEP_GEN2 : Cmd.GET_SLEEP_YC500]);
    if (!r) return null;
    const at = this.gen2 ? 8 : 1;
    const word = (i: number) => r[at + i * 2]! | (r[at + i * 2 + 1]! << 8);
    return [word(0), word(1), word(2), word(3)];
  }

  private async readDebounce(): Promise<number | undefined> {
    const r = await this.s().query([this.gen2 ? Cmd.GET_DEBOUNCE_GEN2 : Cmd.GET_DEBOUNCE_YC500]);
    return r?.[this.gen2 ? 1 : 2];
  }

  override getSettingsSchema(): SettingsSchema {
    const b = this.board;
    if (!b || this.transport !== 'usb') return {};
    const name = (s: number) => (s % 60 ? `${s} s` : `${s / 60} min`);
    const choices = b.sleep
      ? new Set(SLEEP_MINUTES.filter((m) => m >= b.sleep![0]).map((m) => m * 60))
      : null;
    if (choices && this.sleepNow) choices.add(this.sleepNow);
    return {
      ...(choices
        ? {
            sleepTime: [
              ...[...choices].sort((x, y) => x - y).map((s) => ({ value: s, label: name(s) })),
              ...(b.sleep![1] || this.sleepNow === NEVER ? [{ value: NEVER, label: 'Never' }] : []),
            ],
          }
        : {}),
      ...(b.debounce
        ? {
            keyResponseTime: Array.from({ length: b.debounce }, (_, i) => ({
              value: i + 1,
              label: `${i + 1} ms`,
            })),
          }
        : {}),
    };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const b = this.board;
    if (!b?.sleep && !b?.debounce) return super.getSystemSettings();
    const out: SystemSettings = {};
    if (b.sleep) {
      const now = await this.readSleep();
      if (now) out.sleepTime = this.sleepNow = now[2];
    }
    if (b.debounce) {
      const ms = await this.readDebounce();
      if (ms !== undefined) out.keyResponseTime = ms;
    }
    return out;
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    const b = this.board;
    if (!b?.sleep && !b?.debounce) return super.setSystemSettings(settings);
    const schema = this.getSettingsSchema();
    if (b.sleep && settings.sleepTime !== undefined)
      await this.setSleep(settings.sleepTime, schema);
    const ms = settings.keyResponseTime;
    if (b.debounce && ms !== undefined && ms !== (await this.readDebounce())) {
      if (!schema.keyResponseTime!.some((o) => o.value === ms))
        throw new ProtocolError(`${ms} ms is not a debounce time of this keyboard.`);
      await this.s().write(
        this.gen2 ? [Cmd.SET_DEBOUNCE_GEN2, ms] : [Cmd.SET_DEBOUNCE_YC500, 0, ms],
        'bit7',
      );
      await this.settle();
      if ((await this.readDebounce()) !== ms)
        throw new ReadbackMismatchError('The keyboard did not keep the debounce time.');
    }
  }

  private async setSleep(seconds: number, schema: SettingsSchema): Promise<void> {
    const now = await this.readSleep();
    if (!now) throw new ProtocolError('The keyboard did not answer the sleep-time read.');
    if (now[2] === seconds && now[3] === seconds) return;
    if (!schema.sleepTime!.some((o) => o.value === seconds))
      throw new ProtocolError(`${seconds} s is not a sleep time of this keyboard.`);
    // The lights go off before the keyboard sleeps, not after.
    const lights = (t: number) => (seconds !== NEVER && t > seconds ? seconds : t);
    const next = [lights(now[0]), lights(now[1]), seconds, seconds];
    await this.s().write(
      [this.gen2 ? Cmd.SET_SLEEP_GEN2 : Cmd.SET_SLEEP_YC500],
      'bit7',
      next.flatMap((t) => [t & 0xff, t >> 8]),
    );
    await this.settle();
    const back = await this.readSleep();
    if (!back || !sameBytes(back, next))
      throw new ReadbackMismatchError('The keyboard did not keep the sleep time.');
    this.sleepNow = seconds;
  }

  // ── Magnetic switches ───────────────────────────────────────────────────────────────────────────

  private get magnetic(): boolean {
    return this.transport === 'usb' && (this.board ? !!this.board.travel : this.foundMagnetic);
  }

  /** Duck-typed: what the switches accept, for the actuation editor. */
  get travelMm(): KeyTravel | undefined {
    if (!this.magnetic) return undefined;
    const [max, step, rtMin, rtMax] = this.board?.travel ?? UNLISTED_TRAVEL;
    return { full: FULL_TRAVEL, min: 0.1, max, step: Math.max(step, FINEST_STEP), rtMin, rtMax };
  }

  private get rtMin(): number {
    return (this.board?.travel ?? UNLISTED_TRAVEL)[2];
  }

  private requireMagnetic(): void {
    if (!this.magnetic) throw new ProtocolError('This ROYUAN keyboard is not a magnetic board.');
  }

  /** One value per slot. The modes are a byte per key on every board, distances depend on it. */
  private async readMag(param: number): Promise<number[]> {
    const size = param === MagParam.KEY_MODE ? 1 : TRAVEL_FORMAT[this.family].bytes;
    const out: number[] = [];
    for (let page = 0; page < (SLOTS * size) / REPORT_BYTES; page++) {
      const r = await this.s().page([Cmd.GET_MAGNETISM, param, 1, page]);
      for (let i = 0; i < REPORT_BYTES; i += size)
        out.push(size === 2 ? r[i]! | (r[i + 1]! << 8) : r[i]!);
    }
    return out;
  }

  /** Sends the packets that hold changed keys; the last one of the whole change says so. */
  private async writeMag(arrays: readonly { param: number; from: number[]; to: number[] }[]) {
    const packets = arrays.flatMap(({ param, from, to }) => {
      const size = param === MagParam.KEY_MODE ? 1 : TRAVEL_FORMAT[this.family].bytes;
      const data = to.flatMap((v) => (size === 2 ? [v & 0xff, v >> 8] : [v & 0xff]));
      const pages = new Set(
        to.flatMap((v, i) => (v === from[i] ? [] : [Math.floor((i * size) / GEN2_WRITE_CHUNK)])),
      );
      return [...pages]
        .sort((a, b) => a - b)
        .map((page) => ({
          param,
          page,
          data: data.slice(page * GEN2_WRITE_CHUNK, (page + 1) * GEN2_WRITE_CHUNK),
        }));
    });
    for (const [i, { param, page, data }] of packets.entries())
      await this.s().write(
        [Cmd.SET_MAGNETISM, param, 1, page, i === packets.length - 1 ? 1 : 0],
        'bit7',
        data,
      );
    if (packets.length) await this.settle();
  }

  /**
   * Between stored distances and the editor's 0–255. `lowest` is what a stored 0 stands for; the
   * Rapid Trigger distances count from nothing.
   */
  private travelCodec(lowest: number) {
    const { perMm } = TRAVEL_FORMAT[this.family];
    const travel = this.travelMm!;
    const scale = travelScale(travel);
    return {
      show: (v: number) =>
        Math.max(scale.fromStep(1), scale.fromStep(Math.round((v / perMm + lowest) / travel.step))),
      store: (v: number, min: number, max: number) =>
        Math.max(
          0,
          Math.round((Math.max(min, Math.min(max, scale.mm(scale.toStep(v)))) - lowest) * perMm),
        ),
    };
  }

  /** Duck-typed Hall-effect actuation reader consumed by ActuationStudio. */
  async getActuations(): Promise<RoyuanActuation[]> {
    this.requireMagnetic();
    const point = this.travelCodec(TRAVEL_FORMAT[this.family].lowest);
    const rt = this.travelCodec(0);
    // Sequential reads: the single shared 0xFFFF feature-report channel cannot interleave commands.
    const act = await this.readMag(MagParam.ACTUATION);
    const press = await this.readMag(MagParam.RT_PRESS);
    const release = await this.readMag(MagParam.RT_RELEASE);
    const modes = await this.readMag(MagParam.KEY_MODE);
    return Array.from({ length: WRITABLE_SLOTS }, (_, slot) => {
      const on = (modes[slot]! & 0x80) !== 0;
      return {
        actuationPoint: point.show(act[slot]!),
        rtDown: on ? rt.show(press[slot]!) : 0,
        rtUp: on ? rt.show(release[slot]!) : 0,
        continuous: false,
      };
    });
  }

  /**
   * Duck-typed Hall-effect actuation writer consumed by ActuationStudio. A key keeps the other
   * functions it has (dynamic keystroke, snap …): only bit 7 of its mode is Rapid Trigger. The point
   * where it lets go moves along when it was the same as the actuation point.
   */
  async setActuations(changes: Record<number, RoyuanActuation>): Promise<void> {
    this.requireMagnetic();
    const { min, max, rtMax } = this.travelMm!;
    const point = this.travelCodec(TRAVEL_FORMAT[this.family].lowest);
    const rt = this.travelCodec(0);
    // A distance that still reads as before keeps its exact value.
    const distance = (now: number, v: number) =>
      rt.show(now) === v ? now : rt.store(v || 1, this.rtMin, rtMax!);
    const params = [
      MagParam.ACTUATION,
      MagParam.RELEASE,
      MagParam.RT_PRESS,
      MagParam.RT_RELEASE,
      MagParam.KEY_MODE,
    ] as const;
    const arrays: { param: number; from: number[]; to: number[] }[] = [];
    for (const param of params) {
      const from = await this.readMag(param);
      arrays.push({ param, from, to: from.slice() });
    }
    const [act, lift, press, release, mode] = arrays.map((a) => a.to) as [
      number[],
      number[],
      number[],
      number[],
      number[],
    ];
    for (const [slotStr, v] of Object.entries(changes)) {
      const slot = Number(slotStr);
      if (!Number.isInteger(slot) || slot < 0 || slot >= WRITABLE_SLOTS) continue;
      if (point.show(act[slot]!) !== v.actuationPoint) {
        const next = point.store(v.actuationPoint, min, max);
        if (lift[slot] === act[slot]) lift[slot] = next;
        act[slot] = next;
      }
      const on = v.rtDown > 0 || v.rtUp > 0;
      if (on) {
        press[slot] = distance(press[slot]!, v.rtDown);
        release[slot] = distance(release[slot]!, v.rtUp);
      }
      mode[slot] = (mode[slot]! & 0x7f) | (on ? 0x80 : 0);
    }
    const changed = arrays.filter(({ from, to }) => !sameBytes(from, to));
    await this.writeMag(changed);
    for (const { param, to } of changed)
      if (!sameBytes(await this.readMag(param), to, WRITABLE_SLOTS))
        throw new ReadbackMismatchError('The keyboard did not keep the new actuation settings.');
  }
}
