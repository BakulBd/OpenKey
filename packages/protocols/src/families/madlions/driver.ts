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
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyAction,
  KeyboardLayout,
  KeymapState,
  LayerId,
  PerKeyRgb,
  Rgb,
  RgbConfig,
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
  MADLIONS_SPEED_MAX,
  MAD_VENDOR_PREFIX,
  MadCmd,
  MadLightSub,
  MadSub,
} from './constants.js';
import type { MadlionsBoard } from './constants.js';

const SRC =
  'MADLIONS / FGG 32-byte vendor HID protocol (madlions-control, MIT; hardware-verified on MAD60 HE & MAD68 HE RGB)';

export interface MadlionsActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}

export function madMmToScale255(mm: number): number {
  if (mm <= 0) return 0;
  const bounded = Math.max(0, Math.min(4.0, mm));
  return clamp(Math.round((bounded * 255) / 4.0), 1, 255);
}

export function scale255ToMadMm(v: number): number {
  if (v <= 0) return 0;
  const bounded = Math.max(0, Math.min(255, v));
  return Math.round(((bounded * 4.0) / 255) * 100) / 100;
}

const MAD_EFFECTS: readonly { id: number; name: string; color: boolean; speed: boolean }[] = [
  { id: 0, name: 'Off', color: false, speed: false },
  { id: 1, name: 'Solid Colour', color: true, speed: false },
  { id: 2, name: 'Breathing', color: true, speed: true },
  { id: 3, name: 'Rainbow Wave', color: false, speed: true },
  { id: 4, name: 'Spectrum Cycle', color: false, speed: true },
  { id: 5, name: 'Reactive Ripple', color: true, speed: true },
  { id: 6, name: 'Reactive Trail', color: true, speed: true },
  { id: 7, name: 'Raindrops', color: true, speed: true },
  { id: 8, name: 'Neon Stream', color: false, speed: true },
  { id: 9, name: 'Diagonal Wave', color: false, speed: true },
  { id: 10, name: 'Pulse', color: true, speed: true },
  { id: 11, name: 'Aurora', color: false, speed: true },
  { id: 12, name: 'Custom (Per-Key RGB)', color: false, speed: false },
];

export function buildMadPacket(bytes: ArrayLike<number>): Uint8Array {
  if (bytes.length > 0 && MADLIONS_FORBIDDEN_CMDS.includes(bytes[0]!)) {
    throw new ProtocolError(`MADLIONS command 0x${bytes[0]!.toString(16)} is not sent by OpenKey.`);
  }
  const out = new Uint8Array(MADLIONS_REPORT_SIZE);
  for (let i = 0; i < Math.min(bytes.length, MADLIONS_REPORT_SIZE); i++) out[i] = bytes[i]! & 0xff;
  return out;
}

/** Builds a 60% or 65% matrix layout for MADLIONS boards with linear slot = row * cols + col. */
function madlionsLayout(board: MadlionsBoard): KeyboardLayout {
  const is65 = board.layout === '65';
  const rows65: [string, number][][] = [
    [
      ...['Esc', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='].map(
        (n): [string, number] => [n, 1],
      ),
      ['Backspace', 2],
      ...(is65 ? [['Ins', 1] as [string, number]] : []),
    ],
    [
      ['Tab', 1.5],
      ...['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']'].map((n): [string, number] => [
        n,
        1,
      ]),
      ['\\', 1.5],
      ...(is65 ? [['Del', 1] as [string, number]] : []),
    ],
    [
      ['Caps', 1.75],
      ...['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', "'"].map((n): [string, number] => [
        n,
        1,
      ]),
      ['Enter', 2.25],
      ...(is65 ? [['PgUp', 1] as [string, number]] : []),
    ],
    [
      ['LShift', 2.25],
      ...['Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/'].map((n): [string, number] => [n, 1]),
      ['RShift', is65 ? 1.75 : 2.75],
      ...(is65
        ? ([
            ['Up', 1],
            ['PgDn', 1],
          ] as [string, number][])
        : []),
    ],
    is65
      ? [
          ['LCtrl', 1.25],
          ['LWin', 1.25],
          ['LAlt', 1.25],
          ['Space', 6.25],
          ['RAlt', 1],
          ['Fn', 1],
          ['RCtrl', 1],
          ['Left', 1],
          ['Down', 1],
          ['Right', 1],
        ]
      : [
          ['LCtrl', 1.25],
          ['LWin', 1.25],
          ['LAlt', 1.25],
          ['Space', 6.25],
          ['RAlt', 1.25],
          ['Fn', 1.25],
          ['Menu', 1.25],
          ['RCtrl', 1.25],
        ],
  ];
  const usageMap = new Map(ansiKeys('tkl', 'fn').map((k) => [k.name, k]));
  const keys: KeyboardLayout['keys'] = [];
  rows65.forEach((row, r) => {
    let x = 0;
    row.forEach(([name, w], c) => {
      const a = usageMap.get(name);
      const slot = r * board.cols + c;
      keys.push({
        id: name,
        label: a?.label ?? name,
        slot,
        light: slot,
        usage: a?.usage ?? 0,
        x,
        y: r,
        w,
        h: 1,
      });
      x += w;
    });
  });
  return {
    id: `madlions-${board.productId.toString(16)}`,
    name: `MADLIONS ${board.name}`,
    width: is65 ? 16 : 15,
    height: 5,
    keys,
    source: SRC,
  };
}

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
      const reply = await this.transport.readInputReport(timeoutMs);
      if (!reply) throw new TimeoutError('MADLIONS keyboard did not answer.');
      return reply;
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
  private cachedWinLock = false;
  private cachedGameMode = false;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly board: MadlionsBoard,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = madlionsLayout(board);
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
    const ev = this.board.verified ? Evidence.OBSERVED : Evidence.INFERRED;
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
      value: '13 modes, RGB, speed 0–4, brightness 0–210',
    });
    c.perKeyRgb = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; 0x08 0x45 / 0x07 0x42 (9 keys/packet)`,
      value: `${this.layout.keys.length} keys (Pattern Studio ready)`,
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

  // ---- Hall-effect Actuation & Rapid Trigger (bulk 0x0D & 0x0E) ----

  async getActuations(): Promise<MadlionsActuation[]> {
    const total = this.board.rows * this.board.cols;
    const actMm = new Array<number>(total).fill(1.5);
    const rtEn = new Array<boolean>(total).fill(false);
    const rtRel = new Array<number>(total).fill(0.2);
    const rtPre = new Array<number>(total).fill(0.2);

    // Bulk actuation read: up to 11 keys (22 bytes) per 32-byte reply (data starts at offset 8).
    for (let off = 0; off < total; off += 11) {
      const count = Math.min(11, total - off);
      const r = await this.s().exchange([
        MadCmd.GET_KEYBOARD_VALUE,
        MAD_VENDOR_PREFIX,
        MadSub.BULK_ACTUATION,
        0,
        0,
        (off >> 8) & 0xff,
        off & 0xff,
        count,
      ]);
      for (let i = 0; i < count; i++) {
        const raw = ((r[8 + i * 2] ?? 0) << 8) | (r[8 + i * 2 + 1] ?? 0);
        if (raw > 0 && raw <= 450) actMm[off + i] = raw / 100;
      }
    }

    // Bulk RT read: 5 bytes per key (up to 4 keys per 32-byte reply, data starts at offset 8).
    for (let off = 0; off < total; off += 4) {
      const count = Math.min(4, total - off);
      const r = await this.s().exchange([
        MadCmd.GET_KEYBOARD_VALUE,
        MAD_VENDOR_PREFIX,
        MadSub.BULK_RT,
        0,
        0,
        (off >> 8) & 0xff,
        off & 0xff,
        count,
      ]);
      for (let i = 0; i < count; i++) {
        const b = 8 + i * 5;
        rtEn[off + i] = (r[b] ?? 0) !== 0;
        const rel = ((r[b + 1] ?? 0) << 8) | (r[b + 2] ?? 0);
        const pre = ((r[b + 3] ?? 0) << 8) | (r[b + 4] ?? 0);
        if (rel > 0) rtRel[off + i] = rel / 100;
        if (pre > 0) rtPre[off + i] = pre / 100;
      }
    }

    return Array.from({ length: total }, (_, i) => ({
      actuationPoint: madMmToScale255(actMm[i]!),
      rtDown: rtEn[i] ? madMmToScale255(rtPre[i]!) : 0,
      rtUp: rtEn[i] ? madMmToScale255(rtRel[i]!) : 0,
      continuous: false,
    }));
  }

  async setActuations(changes: Record<number, MadlionsActuation>): Promise<void> {
    const total = this.board.rows * this.board.cols;
    const entries = Object.entries(changes)
      .map(([k, v]) => ({ idx: Number(k), v }))
      .filter((e) => e.idx >= 0 && e.idx < total);
    if (!entries.length) return;

    const clampMm = (mm: number) =>
      Math.max(MADLIONS_MIN_TRAVEL_MM, Math.min(MADLIONS_MAX_TRAVEL_MM, mm));

    for (let i = 0; i < entries.length; i++) {
      const { idx, v } = entries[i]!;
      const flash = i === entries.length - 1 ? 0x03 : 0x00;
      const actRaw = Math.round(clampMm(scale255ToMadMm(v.actuationPoint)) * 100);
      await this.s().exchange([
        MadCmd.SET_KEYBOARD_VALUE,
        MAD_VENDOR_PREFIX,
        MadSub.BULK_ACTUATION,
        0,
        0,
        (idx >> 8) & 0xff,
        idx & 0xff,
        1,
        flash,
        (actRaw >> 8) & 0xff,
        actRaw & 0xff,
      ]);

      const rtOn = v.rtDown > 0 || v.rtUp > 0;
      const preRaw = rtOn ? Math.max(5, Math.round(scale255ToMadMm(v.rtDown) * 100)) : 20;
      const relRaw = rtOn
        ? Math.max(5, Math.round(scale255ToMadMm(v.rtUp > 0 ? v.rtUp : v.rtDown) * 100))
        : 20;
      await this.s().exchange([
        MadCmd.SET_KEYBOARD_VALUE,
        MAD_VENDOR_PREFIX,
        MadSub.BULK_RT,
        0,
        0,
        (idx >> 8) & 0xff,
        idx & 0xff,
        1,
        flash,
        rtOn ? 1 : 0,
        (relRaw >> 8) & 0xff,
        relRaw & 0xff,
        (preRaw >> 8) & 0xff,
        preRaw & 0xff,
      ]);
    }

    // Read-back verification on the first changed key.
    const back = await this.getActuations();
    const first = entries[0]!;
    const expectedAct = madMmToScale255(clampMm(scale255ToMadMm(first.v.actuationPoint)));
    if (Math.abs((back[first.idx]?.actuationPoint ?? 0) - expectedAct) > 2) {
      throw new ReadbackMismatchError(
        `MADLIONS keyboard did not keep actuation for slot ${first.idx}.`,
      );
    }
  }

  // ---- Global RGB (0x08/0x07 sub 0x41) & Per-Key RGB (0x45/0x42) ----

  override getRgbEffects(): EffectCatalog {
    return {
      effects: MAD_EFFECTS.map((e) => ({
        id: e.id,
        name: e.name,
        controls: {
          color: e.color,
          colorful: !e.color && e.id !== 0 && e.id !== 12,
          brightness: e.id !== 0,
          speed: e.speed,
          direction: [],
        },
      })),
      brightness: { min: 0, max: MADLIONS_BRIGHTNESS_MAX },
      speed: { min: 0, max: MADLIONS_SPEED_MAX },
      customEffect: 12,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const r = await this.s().exchange([MadCmd.CUSTOM_GET, MadLightSub.GLOBAL]);
    return {
      effect: r[2] ?? 0,
      speed: clamp(r[4] ?? 2, 0, MADLIONS_SPEED_MAX),
      color: { r: r[5] ?? 255, g: r[6] ?? 255, b: r[7] ?? 255 },
      colorful: false,
      brightness: clamp(r[8] ?? MADLIONS_BRIGHTNESS_MAX, 0, MADLIONS_BRIGHTNESS_MAX),
      direction: 'right',
    };
  }

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    const bri = clamp(c.brightness, 0, MADLIONS_BRIGHTNESS_MAX);
    const spd = clamp(c.speed, 0, MADLIONS_SPEED_MAX);
    await this.s().exchange([
      MadCmd.CUSTOM_SET,
      MadLightSub.GLOBAL,
      c.effect & 0xff,
      0,
      spd,
      clamp(c.color.r, 0, 255),
      clamp(c.color.g, 0, 255),
      clamp(c.color.b, 0, 255),
      bri,
    ]);
    await this.s().exchange([MadCmd.SET_KEYBOARD_VALUE, MAD_VENDOR_PREFIX, MadSub.SAVE_LIGHT]);
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const leds: PerKeyRgb = {};
    for (let row = 0; row < this.board.rows; row++) {
      for (let col = 0; col < this.board.cols; col += 9) {
        const count = Math.min(9, this.board.cols - col);
        const r = await this.s().exchange([
          MadCmd.CUSTOM_GET,
          MadLightSub.PER_KEY_GET,
          row,
          col,
          count,
        ]);
        for (let i = 0; i < count; i++) {
          const base = 5 + i * 3;
          const idx = row * this.board.cols + (col + i);
          leds[idx] = { r: r[base] ?? 0, g: r[base + 1] ?? 0, b: r[base + 2] ?? 0 };
        }
      }
    }
    return leds;
  }

  override async setPerKeyRgb(map: PerKeyRgb): Promise<void> {
    // Write row by row, up to 9 RGB triplets per packet (starting at byte 5).
    const entries = new Map<number, Rgb>();
    for (const [k, v] of Object.entries(map)) entries.set(Number(k), v);
    for (let row = 0; row < this.board.rows; row++) {
      for (let col = 0; col < this.board.cols; col += 9) {
        const count = Math.min(9, this.board.cols - col);
        const pkt = new Array<number>(5 + count * 3).fill(0);
        pkt[0] = MadCmd.CUSTOM_SET;
        pkt[1] = MadLightSub.PER_KEY_SET;
        pkt[2] = row;
        pkt[3] = col;
        pkt[4] = count;
        let hasAny = false;
        for (let i = 0; i < count; i++) {
          const idx = row * this.board.cols + (col + i);
          const rgb = entries.get(idx);
          if (rgb) {
            hasAny = true;
            pkt[5 + i * 3] = clamp(rgb.r, 0, 255);
            pkt[5 + i * 3 + 1] = clamp(rgb.g, 0, 255);
            pkt[5 + i * 3 + 2] = clamp(rgb.b, 0, 255);
          }
        }
        if (hasAny) await this.s().exchange(pkt);
      }
    }
    await this.s().exchange([MadCmd.SET_KEYBOARD_VALUE, MAD_VENDOR_PREFIX, MadSub.SAVE_LIGHT]);
  }

  // ---- Keymap (VIA 0x04 / 0x05) ----

  override async getKeymap(layer: LayerId): Promise<KeymapState> {
    const layerIdx = layer === 'fn' ? 1 : 0;
    const slots: Record<number, KeyAction> = {};
    for (const k of this.layout.keys) {
      const row = Math.floor(k.slot / this.board.cols);
      const col = k.slot % this.board.cols;
      const r = await this.s().exchange([MadCmd.GET_KEYCODE, layerIdx, row, col]);
      const code = ((r[4] ?? 0) << 8) | (r[5] ?? 0);
      slots[k.slot] =
        code === 0
          ? { kind: 'disabled' }
          : code === k.usage
            ? { kind: 'default' }
            : { kind: 'keyboard', usage: code & 0xff, modifiers: 0 };
    }
    return { layer, slots, provenance: 'device' };
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    const layerIdx = state.layer === 'fn' ? 1 : 0;
    const defaultUsage = new Map(this.layout.keys.map((k) => [k.slot, k.usage]));
    for (const [slotStr, action] of Object.entries(state.slots)) {
      const slot = Number(slotStr);
      const row = Math.floor(slot / this.board.cols);
      const col = slot % this.board.cols;
      let code = defaultUsage.get(slot) ?? 0;
      if (action.kind === 'disabled') code = 0;
      else if (action.kind === 'keyboard') code = action.usage & 0xff;
      else if (action.kind !== 'default') continue;
      await this.s().exchange([
        MadCmd.SET_KEYCODE,
        layerIdx,
        row,
        col,
        (code >> 8) & 0xff,
        code & 0xff,
      ]);
      const back = await this.s().exchange([MadCmd.GET_KEYCODE, layerIdx, row, col]);
      const got = ((back[4] ?? 0) << 8) | (back[5] ?? 0);
      if (got !== code) {
        throw new ReadbackMismatchError(`MADLIONS keyboard did not keep keycode for slot ${slot}.`);
      }
    }
  }

  // ---- Win Lock & Game Mode ----

  override async getSystemSettings(): Promise<SystemSettings> {
    return { disableWinKey: this.cachedWinLock, gameMode: this.cachedGameMode };
  }

  override async setSystemSettings(s: SystemSettings): Promise<void> {
    if (s.disableWinKey !== undefined) {
      this.cachedWinLock = s.disableWinKey;
      await this.s().exchange([
        MadCmd.SET_KEYBOARD_VALUE,
        MAD_VENDOR_PREFIX,
        MadSub.FEATURES,
        0,
        0,
        0,
        s.disableWinKey ? 1 : 0,
        1,
      ]);
    }
    if (s.gameMode !== undefined) {
      this.cachedGameMode = s.gameMode;
      await this.s().exchange([
        MadCmd.SET_KEYBOARD_VALUE,
        MAD_VENDOR_PREFIX,
        MadSub.GAME_MODE,
        s.gameMode ? 1 : 0,
      ]);
    }
  }
}
