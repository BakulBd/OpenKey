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
  emptyCapabilities,
  feature,
  travelScale,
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
  PerKeyRgb,
  Rgb,
  RgbConfig,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { ansiKeys } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  MADLIONS_BRIGHTNESS_MAX,
  MADLIONS_FORBIDDEN_CMDS,
  MADLIONS_KNOWN_VERSION,
  MADLIONS_MAX_TRAVEL_MM,
  MADLIONS_MIN_TRAVEL_MM,
  MADLIONS_PROTOCOL_ID,
  MADLIONS_REPORT_SIZE,
  MADLIONS_PER_KEY_EFFECT,
  MADLIONS_SPEED,
  MAD_VENDOR_PREFIX,
  MadCmd,
  MadLightSub,
  MadSub,
} from './constants.js';
import type { MadlionsBoard } from './constants.js';
import { decodeKeycode, encodeKeycode } from '../via/keycodes.js';

const SRC =
  'MADLIONS / FGG 32-byte vendor HID protocol (madlions-control, MIT; hardware-verified on MAD60 HE & MAD68 HE RGB)';

export interface MadlionsActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}

const MAD_TRAVEL: KeyTravel = {
  full: 4,
  min: MADLIONS_MIN_TRAVEL_MM,
  max: MADLIONS_MAX_TRAVEL_MM,
  rtMin: MADLIONS_MIN_TRAVEL_MM,
  step: 0.02,
};
const travel = travelScale(MAD_TRAVEL);
/** 0–255 to hundredths of a millimetre, and back. */
const toRaw = (v: number) =>
  clamp(
    Math.round(travel.mm(travel.toStep(v)) * 100),
    MADLIONS_MIN_TRAVEL_MM * 100,
    MADLIONS_MAX_TRAVEL_MM * 100,
  );
const fromRaw = (raw: number) => travel.fromStep(raw / 100 / MAD_TRAVEL.step);
/** What QMK calls MO(1), in the numbering this firmware uses. */
const FN_KEYCODE = 0x5221;

/** Number, name, takes a colour, moves. The numbers are the firmware's own; it skips some. */
const MAD_EFFECTS: readonly (readonly [number, string, boolean, boolean])[] = [
  [0, 'Off', false, false],
  [MADLIONS_PER_KEY_EFFECT, 'Colours per key', false, false],
  [2, 'Solid colour', true, false],
  [3, 'Focus', true, false],
  [4, 'Rainbow, vertical', true, false],
  [5, 'Rainbow, horizontal', true, false],
  [6, 'Breathing', true, true],
  [7, 'Ribbon 1', true, true],
  [8, 'Ribbon 2', true, true],
  [9, 'Rotating belt 1', true, true],
  [11, 'Rotating belt 2', true, true],
  [13, 'Spectrum cycle', false, true],
  [19, 'Colour swirl 1', false, true],
  [23, 'Colour swirl 2', false, true],
  [25, 'Christmas', false, false],
  [26, 'Spectrum breathing', true, true],
  [28, 'Spectrum floating', true, true],
  [30, 'Digital rain', false, false],
  [31, 'Lighting up', true, true],
  [36, 'Crucifix', true, true],
  [39, 'Fingertip rainbow', false, true],
];

export function buildMadPacket(bytes: ArrayLike<number>): Uint8Array {
  if (bytes.length > 0 && MADLIONS_FORBIDDEN_CMDS.includes(bytes[0]!)) {
    throw new ProtocolError(`MADLIONS command 0x${bytes[0]!.toString(16)} is not sent by OpenKey.`);
  }
  const out = new Uint8Array(MADLIONS_REPORT_SIZE);
  for (let i = 0; i < Math.min(bytes.length, MADLIONS_REPORT_SIZE); i++) out[i] = bytes[i]! & 0xff;
  return out;
}

type Row = readonly [name: string, column: number, width?: number][];
const run = (names: string, from: number): Row => [...names].map((n, i) => [n, from + i]);
/**
 * Which column of the matrix each key sits on. The columns under wide keys are empty: Enter is on 13,
 * Z on 2 and Space on 6. Read back key by key from a MAD68 HE RGB by madlions-control.
 */
const ROWS: Record<MadlionsBoard['layout'], readonly Row[]> = {
  '65': [
    [['Esc', 0], ...run('1234567890-=', 1), ['Backspace', 13, 2], ['Ins', 14]],
    [['Tab', 0, 1.5], ...run('QWERTYUIOP[]', 1), ['\\', 13, 1.5], ['Del', 14]],
    [['Caps', 0, 1.75], ...run("ASDFGHJKL;'", 1), ['Enter', 13, 2.25], ['PgUp', 14]],
    [['LShift', 0, 2.25], ...run('ZXCVBNM,./', 2), ['RShift', 12, 1.75], ['Up', 13], ['PgDn', 14]],
    [
      ['LCtrl', 0, 1.25],
      ['LWin', 1, 1.25],
      ['LAlt', 2, 1.25],
      ['Space', 6, 6.25],
      ['RAlt', 9],
      ['Fn', 10],
      ['RCtrl', 11],
      ['Left', 12],
      ['Down', 13],
      ['Right', 14],
    ],
  ],
  '60': [
    [['Esc', 0], ...run('1234567890-=', 1), ['Backspace', 13, 2]],
    [['Tab', 0, 1.5], ...run('QWERTYUIOP[]', 1), ['\\', 13, 1.5]],
    [['Caps', 0, 1.75], ...run("ASDFGHJKL;'", 1), ['Enter', 13, 2.25]],
    [['LShift', 0, 2.25], ...run('ZXCVBNM,./', 2), ['RShift', 13, 2.75]],
    [
      ['LCtrl', 0, 1.25],
      ['LWin', 1, 1.25],
      ['LAlt', 2, 1.25],
      ['Space', 6, 6.25],
      ['Fn', 10, 1.25],
      ['Menu', 11, 1.25],
      ['RCtrl', 12, 1.25],
      ['Fn2', 13, 1.25],
    ],
  ],
};

/** Slots count through the whole matrix: row × columns + column. */
function madlionsLayout(board: MadlionsBoard): KeyboardLayout {
  const known = new Map(ansiKeys('tkl', 'fn').map((k) => [k.name, k]));
  const keys: KeyboardLayout['keys'] = ROWS[board.layout].flatMap((row, y) => {
    let x = 0;
    return row.map(([name, column, w = 1]) => {
      const slot = y * board.cols + column;
      const label = name === 'Fn2' ? 'Fn' : (known.get(name)?.label ?? name);
      const key = { id: name, label, slot, light: slot, usage: known.get(name)?.usage ?? 0 };
      x += w;
      return { ...key, x: x - w, y, w, h: 1 };
    });
  });
  return {
    id: `madlions-${board.productId.toString(16)}`,
    name: `MADLIONS ${board.name}`,
    width: board.layout === '65' ? 16 : 15,
    height: 5,
    keys,
    source: SRC,
  };
}

/** How many leading bytes of a reply repeat the request, so an old answer is not taken for it. */
const echoed = (p: Uint8Array): readonly number[] => {
  if (p[0] === MadCmd.GET_KEYCODE) return [0, 1, 2, 3];
  if (p[0] === MadCmd.CUSTOM_GET && p[1] === MadLightSub.PER_KEY_GET) return [0, 1, 2, 3, 4];
  if (p[0] === MadCmd.CUSTOM_GET || p[0] === MadCmd.CUSTOM_SET) return [0, 1];
  if (p[0] === MadCmd.GET_KEYBOARD_VALUE && BULK.includes(p[2]!)) return [0, 1, 2, 5, 6, 7];
  if (p[0] === MadCmd.GET_KEYBOARD_VALUE || p[0] === MadCmd.SET_KEYBOARD_VALUE) return [0, 1, 2];
  return [0];
};
const BULK: readonly number[] = [MadSub.BULK_ACTUATION, MadSub.BULK_RT];

export class MadlionsSession {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    readonly transport: HidTransport,
    private readonly timeoutMs = 1000,
  ) {}

  exchange(bytes: ArrayLike<number>, timeoutMs = this.timeoutMs): Promise<Uint8Array> {
    const run = async (): Promise<Uint8Array> => {
      const pkt = buildMadPacket(bytes);
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, pkt);
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const reply = await this.transport.readInputReport(Math.max(1, deadline - Date.now()));
        if (!reply) throw new TimeoutError('MADLIONS keyboard did not answer.');
        if (echoed(pkt).every((i) => reply[i] === pkt[i])) return reply;
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }
}

export class MadlionsDriver extends BaseKeyboardDriver {
  readonly protocolId = MADLIONS_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: MadlionsSession | null = null;
  protocolVersion = 0;
  layerCount = 4;
  private readonly layout: KeyboardLayout;
  /** Finer than what the 0–255 scale can hold is rounded to 0.02 mm. */
  readonly travelMm: KeyTravel = MAD_TRAVEL;
  readonly deadZoneRangeMm = { min: 0, max: 0.5 };

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly board: MadlionsBoard,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
    private readonly store: StateStore,
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = madlionsLayout(board);
  }

  private get key(): string {
    return `madlions/${this.board.productId.toString(16)}`;
  }

  private s(): MadlionsSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  async connect(): Promise<void> {
    this.session = new MadlionsSession(await this.open(this.iface), 1000);
    const ver = await this.session.exchange([MadCmd.GET_PROTOCOL_VERSION]);
    this.protocolVersion = ((ver[1] ?? 0) << 8) | (ver[2] ?? 0);
    const layers = await this.session.exchange([MadCmd.GET_LAYER_COUNT]).catch(() => null);
    if (layers && (layers[1] ?? 0) > 0 && (layers[1] ?? 0) <= 8) this.layerCount = layers[1]!;
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    // The packets were checked on one firmware protocol; another number is a reason for care.
    const ev =
      this.board.verified && this.protocolVersion === MADLIONS_KNOWN_VERSION
        ? Evidence.OBSERVED
        : Evidence.INFERRED;
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.VERIFIED,
      source: SRC,
    });
    c.actuation = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; bulk 0x02/0x03 0x96 0x0D`,
      value: `${MADLIONS_MIN_TRAVEL_MM}–${MADLIONS_MAX_TRAVEL_MM} mm (0.01 mm step)`,
    });
    c.rapidTrigger = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; bulk 0x02/0x03 0x96 0x0E`,
      value: 'per-key Rapid Trigger press & release',
    });
    c.rgb = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; 0x08/0x07 sub 0x41 + save 0x03 0x96 0x12`,
      value: `${MAD_EFFECTS.length} effects`,
    });
    // Colours read back corrected for the LEDs, so they never prove what was written.
    c.perKeyRgb = configurable('mirror', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; 0x08 0x45 / 0x07 0x42 (9 keys/packet)`,
      value: `${this.layout.keys.length} keys`,
    });
    c.keymap = configurable('device', true, ev, {
      safety: SafetyLevel.CAUTION,
      source: `${SRC}; VIA 0x04/0x05`,
      value: `${this.layerCount} layers`,
    });
    c.fnLayer = configurable('device', true, ev, {
      safety: SafetyLevel.CAUTION,
      source: `${SRC}; VIA layer 1`,
    });
    c.winLock = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; 0x03 0x96 0x11`,
    });
    c.gameMode = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; 0x03 0x96 0x1E`,
    });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.group.identity,
      profileId: `madlions-${this.board.productId.toString(16)}`,
      model: `MADLIONS ${this.board.name}`,
      firmware: {
        version: `VIA v${this.protocolVersion || MADLIONS_KNOWN_VERSION}`,
        source: 'GET_PROTOCOL_VERSION (0x01)',
        confidence: Evidence.OBSERVED,
      },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name: 'MADLIONS / FGG Hall-Effect VIA+0x96',
      },
      fields: [],
    };
  }

  // ---- Magnetic switches: a table of travels (2 bytes a key) and one of Rapid Trigger (5 bytes) ----

  private get total(): number {
    return this.board.rows * this.board.cols;
  }

  /** A whole table, `size` bytes for each place in the matrix. */
  private async readTable(sub: number, size: number): Promise<Uint8Array> {
    const out = new Uint8Array(this.total * size);
    const per = Math.floor(23 / size);
    for (let at = 0; at < this.total; at += per) {
      const count = Math.min(per, this.total - at);
      const head = [MadCmd.GET_KEYBOARD_VALUE, MAD_VENDOR_PREFIX, sub, 0, 0, at >> 8, at & 0xff];
      const r = await this.s().exchange([...head, count]);
      if (r.length < 8 + count * size) throw new ProtocolError('Incomplete switch settings.');
      out.set(r.subarray(8, 8 + count * size), at * size);
    }
    return out;
  }

  /** Stores a whole table, the way the source's app saves: every part with the flash flag. */
  private async writeTable(sub: number, size: number, table: Uint8Array): Promise<void> {
    const per = Math.floor(23 / size);
    for (let at = 0; at < this.total; at += per) {
      const count = Math.min(per, this.total - at);
      const head = [MadCmd.SET_KEYBOARD_VALUE, MAD_VENDOR_PREFIX, sub, 0, 0, at >> 8, at & 0xff];
      const part = table.subarray(at * size, (at + count) * size);
      await this.s().exchange([...head, count, FLASH, ...part]);
    }
    const back = await this.readTable(sub, size);
    const real = new Set(this.layout.keys.map((k) => k.slot));
    if (back.some((b, i) => b !== table[i] && real.has(Math.floor(i / size))))
      throw new ReadbackMismatchError('The keyboard did not keep the switch settings.');
  }

  async getActuations(): Promise<MadlionsActuation[]> {
    const point = await this.readTable(MadSub.BULK_ACTUATION, 2);
    const rapid = await this.readTable(MadSub.BULK_RT, 5);
    const real = new Set(this.layout.keys.map((k) => k.slot));
    return Array.from({ length: this.total }, (_, i) => {
      const on = real.has(i) && rapid[i * 5] !== 0;
      return {
        actuationPoint: real.has(i) ? fromRaw(word(point, i * 2)) : 0,
        rtDown: on ? fromRaw(word(rapid, i * 5 + 3)) : 0,
        rtUp: on ? fromRaw(word(rapid, i * 5 + 1)) : 0,
        continuous: false,
      };
    });
  }

  async setActuations(changes: Record<number, MadlionsActuation>): Promise<void> {
    const entries = Object.entries(changes).map(([k, v]) => [Number(k), v] as const);
    for (const [slot, v] of entries) {
      this.checkSlot(slot);
      if ([v.actuationPoint, v.rtDown, v.rtUp].some((n) => !(n >= 0 && n <= 255)))
        throw new ProtocolError('A switch distance is out of range.');
    }
    if (!entries.length) return;
    const point = await this.readTable(MadSub.BULK_ACTUATION, 2);
    const rapid = await this.readTable(MadSub.BULK_RT, 5);
    for (const [slot, v] of entries) {
      setWord(point, slot * 2, toRaw(v.actuationPoint));
      const on = v.rtDown > 0 || v.rtUp > 0;
      rapid[slot * 5] = on ? 1 : 0;
      if (!on) continue; // the distances stay for when it is switched on again
      setWord(rapid, slot * 5 + 1, toRaw(v.rtUp || v.rtDown));
      setWord(rapid, slot * 5 + 3, toRaw(v.rtDown || v.rtUp));
    }
    await this.writeTable(MadSub.BULK_ACTUATION, 2, point);
    await this.writeTable(MadSub.BULK_RT, 5, rapid);
  }

  /** Duck-typed: the dead zones at the top and bottom of the travel, for the whole keyboard. */
  async getGlobalDb(): Promise<{
    globalTouchTravelMm: number;
    pressDeadMm: number;
    releaseDeadMm: number;
  }> {
    const r = await this.get(MadSub.DEAD_BAND);
    return {
      globalTouchTravelMm: 0,
      pressDeadMm: word(r, 3) / 100,
      releaseDeadMm: word(r, 5) / 100,
    };
  }

  async setGlobalDb(db: { pressDeadMm: number; releaseDeadMm: number }): Promise<void> {
    const { min, max } = this.deadZoneRangeMm;
    const raw = [db.pressDeadMm, db.releaseDeadMm].map((mm) =>
      Math.round(Math.min(max, Math.max(min, mm)) * 100),
    );
    const bytes = raw.flatMap((v) => [v >> 8, v & 0xff]);
    await this.set(MadSub.DEAD_BAND, bytes);
  }

  // ---- Settings under 0x96 ----

  private get(sub: number): Promise<Uint8Array> {
    return this.s().exchange([MadCmd.GET_KEYBOARD_VALUE, MAD_VENDOR_PREFIX, sub]);
  }

  private async set(sub: number, bytes: readonly number[]): Promise<void> {
    await this.s().exchange([MadCmd.SET_KEYBOARD_VALUE, MAD_VENDOR_PREFIX, sub, ...bytes]);
    const back = await this.get(sub);
    if (bytes.some((b, i) => back[3 + i] !== b))
      throw new ReadbackMismatchError('The keyboard did not keep the setting.');
  }

  private checkSlot(slot: number): void {
    if (!this.layout.keys.some((k) => k.slot === slot))
      throw new ProtocolError(`This keyboard has no key at place ${slot}.`);
  }

  // ---- Lighting ----

  override getRgbEffects(): EffectCatalog {
    return {
      effects: MAD_EFFECTS.map(([id, name, color, speed]) => ({
        id,
        name,
        controls: { color, colorful: false, brightness: id !== 0, speed, direction: [] },
      })),
      brightness: { min: 0, max: MADLIONS_BRIGHTNESS_MAX },
      speed: MADLIONS_SPEED,
      customEffect: MADLIONS_PER_KEY_EFFECT,
    };
  }

  /**
   * Colours come back corrected for the LEDs, not as they were sent. While the keyboard still
   * answers what it answered right after the last write, the colour sent is the one it has.
   */
  private async asSent(slot: string, read: Rgb): Promise<Rgb> {
    const last = await this.store.get<Sent>(`${this.key}/${slot}`);
    return last && sameColour(last.read, read) ? last.sent : read;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const r = await this.s().exchange([MadCmd.CUSTOM_GET, MadLightSub.GLOBAL]);
    return {
      effect: r[2]!,
      speed: clamp(r[4]!, MADLIONS_SPEED.min, MADLIONS_SPEED.max),
      color: await this.asSent('colour', colourAt(r, 5)),
      colorful: false,
      brightness: clamp(r[8]!, 0, MADLIONS_BRIGHTNESS_MAX),
      direction: 'right',
    };
  }

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    if (!MAD_EFFECTS.some(([id]) => id === c.effect))
      throw new ProtocolError(`Effect ${c.effect} is not offered on this keyboard.`);
    const rest = [
      0,
      clamp(c.speed, MADLIONS_SPEED.min, MADLIONS_SPEED.max),
      ...bytesOf(c.color),
      // A brighter value is ignored without a word.
      clamp(c.brightness, 0, MADLIONS_BRIGHTNESS_MAX),
    ];
    // Colour and brightness are ignored while the lighting is off: set them first, then switch off.
    for (const effect of c.effect === 0 ? [2, 0] : [c.effect])
      await this.s().exchange([MadCmd.CUSTOM_SET, MadLightSub.GLOBAL, effect, ...rest]);
    await this.saveLight();
    const back = await this.s().exchange([MadCmd.CUSTOM_GET, MadLightSub.GLOBAL]);
    await this.store.set(`${this.key}/colour`, { sent: c.color, read: colourAt(back, 5) });
  }

  private async saveLight(): Promise<void> {
    await this.s().exchange([MadCmd.SET_KEYBOARD_VALUE, MAD_VENDOR_PREFIX, MadSub.SAVE_LIGHT]);
  }

  /** The parts of the colour table: up to nine keys of one row. */
  private *parts(): Generator<{ row: number; column: number; count: number; first: number }> {
    for (let row = 0; row < this.board.rows; row++)
      for (let column = 0; column < this.board.cols; column += 9) {
        const count = Math.min(9, this.board.cols - column);
        yield { row, column, count, first: row * this.board.cols + column };
      }
  }

  private async readColours(): Promise<Rgb[]> {
    const out: Rgb[] = [];
    for (const { row, column, count } of this.parts()) {
      const r = await this.s().exchange([
        MadCmd.CUSTOM_GET,
        MadLightSub.PER_KEY_GET,
        row,
        column,
        count,
      ]);
      for (let i = 0; i < count; i++) out.push(colourAt(r, 5 + i * 3));
    }
    return out;
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const read = await this.readColours();
    const last = (await this.store.get<Record<number, Sent>>(`${this.key}/keys`)) ?? {};
    return Object.fromEntries(
      read.map((c, i) => [i, last[i] && sameColour(last[i].read, c) ? last[i].sent : c]),
    );
  }

  override async setPerKeyRgb(map: PerKeyRgb): Promise<void> {
    const changes = new Map(Object.entries(map).map(([k, v]) => [Number(k), v]));
    if ([...changes.keys()].some((i) => !Number.isInteger(i) || i < 0 || i >= this.total))
      throw new ProtocolError('A colour is for a key this keyboard does not have.');
    if (!changes.size) return;
    const wanted = { ...(await this.getPerKeyRgb()), ...map };
    for (const { row, column, count, first } of this.parts()) {
      const slots = Array.from({ length: count }, (_, i) => first + i);
      if (!slots.some((i) => changes.has(i))) continue;
      await this.s().exchange([
        MadCmd.CUSTOM_SET,
        MadLightSub.PER_KEY_SET,
        row,
        column,
        count,
        ...slots.flatMap((i) => bytesOf(wanted[i]!)),
      ]);
    }
    const light = await this.getRgbConfig();
    if (light.effect === MADLIONS_PER_KEY_EFFECT) await this.saveLight();
    else await this.setRgbConfig({ ...light, effect: MADLIONS_PER_KEY_EFFECT });
    const read = await this.readColours();
    await this.store.set(
      `${this.key}/keys`,
      Object.fromEntries(read.map((c, i) => [i, { sent: wanted[i]!, read: c }])),
    );
  }

  // ---- Keys (VIA 0x04 / 0x05, QMK key codes) ----

  /** What a key does from the factory is known for the first layer only. */
  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    const kinds: KeyActionKind[] = [
      'keyboard',
      'consumer',
      'system',
      'layer',
      'special',
      'disabled',
    ];
    return layer === 'base' ? ['default', ...kinds] : kinds;
  }

  private factoryCode(slot: number): number {
    const k = this.layout.keys.find((x) => x.slot === slot)!;
    return k.usage || FN_KEYCODE;
  }

  private async readKeycode(layer: number, slot: number): Promise<number> {
    const place = [Math.floor(slot / this.board.cols), slot % this.board.cols];
    return word(await this.s().exchange([MadCmd.GET_KEYCODE, layer, ...place]), 4);
  }

  override async getKeymap(layer: LayerId): Promise<KeymapState> {
    const slots: Record<number, KeyAction> = {};
    for (const { slot } of this.layout.keys) {
      const code = await this.readKeycode(layer === 'fn' ? 1 : 0, slot);
      slots[slot] =
        layer === 'base' && code === this.factoryCode(slot)
          ? { kind: 'default' }
          : decodeKeycode(code, 2);
    }
    return { layer, slots, provenance: 'device' };
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    const layer = state.layer === 'fn' ? 1 : 0;
    // Everything is checked before the first key is written.
    const writes = Object.entries(state.slots).map(([k, action]) => {
      const slot = Number(k);
      this.checkSlot(slot);
      if (action.kind !== 'default') return [slot, encodeKeycode(action, 2)] as const;
      if (layer) throw new ProtocolError('What this key does from the factory is not known.');
      return [slot, this.factoryCode(slot)] as const;
    });
    for (const [slot, code] of writes) {
      await this.s().exchange([
        MadCmd.SET_KEYCODE,
        layer,
        Math.floor(slot / this.board.cols),
        slot % this.board.cols,
        code >> 8,
        code & 0xff,
      ]);
      if ((await this.readKeycode(layer, slot)) !== code)
        throw new ReadbackMismatchError(`The keyboard did not keep the key at place ${slot}.`);
    }
  }

  // ---- Win lock and game mode ----

  override async getSystemSettings(): Promise<SystemSettings> {
    return {
      disableWinKey: (await this.get(MadSub.FEATURES))[WIN_LOCK] !== 0,
      gameMode: (await this.get(MadSub.GAME_MODE))[3] !== 0,
    };
  }

  override async setSystemSettings(s: SystemSettings): Promise<void> {
    if (s.disableWinKey !== undefined) {
      // One packet for five switches: light area, WASD swap, Mac mode, Win lock, all keys at once.
      const five = [...(await this.get(MadSub.FEATURES)).subarray(3, 8)];
      five[WIN_LOCK - 3] = s.disableWinKey ? 1 : 0;
      await this.set(MadSub.FEATURES, five);
    }
    if (s.gameMode !== undefined) await this.set(MadSub.GAME_MODE, [s.gameMode ? 1 : 0]);
  }
}

/** Writes and keeps; without it a table is lost when the keyboard loses power. */
const FLASH = 0x03;
const WIN_LOCK = 6;

interface Sent {
  sent: Rgb;
  read: Rgb;
}
const word = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const setWord = (b: Uint8Array, at: number, v: number) => b.set([v >> 8, v & 0xff], at);
const colourAt = (b: Uint8Array, at: number): Rgb => ({ r: b[at]!, g: b[at + 1]!, b: b[at + 2]! });
const bytesOf = (c: Rgb) => [c.r, c.g, c.b].map((v) => clamp(v, 0, 255));
const sameColour = (a: Rgb, b: Rgb) => a.r === b.r && a.g === b.g && a.b === b.b;
