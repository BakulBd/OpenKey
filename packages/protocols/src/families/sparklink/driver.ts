import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  encodes,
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
  KeyActionKind,
  KeyboardLayout,
  KeyTravel,
  KeymapState,
  LayerId,
  PerKeyRgb,
  RgbConfig,
  SettingsSchema,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { ansiKeys, ansiLayout } from '@openkey/devices';
import type { AnsiSize } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  Kb2Cmd,
  Kb2KeyField,
  Kb2Order,
  Kb2TouchMode,
  SPARKLINK_BRIGHTNESS_MAX,
  SPARKLINK_CUSTOM_LIGHT_MODE,
  SPARKLINK_DEADZONE_QUERY,
  SPARKLINK_OFF_LIGHT_MODE,
  SPARKLINK_POLLING_QUERY,
  SPARKLINK_POLLING_RATES,
  SPARKLINK_PROFILE_QUERY,
  SPARKLINK_PROTOCOL_ID,
} from './constants.js';
import type { SparkLinkModel } from './constants.js';
import {
  buildSparkLinkPacket,
  decodeSparkLinkDb,
  decodeSparkLinkPrgb,
  decodeSparkLinkSync,
  encodeSparkLinkDb,
  encodeSparkLinkPrgb,
  parseSparkLinkReply,
  scale255ToSparkLinkMm,
  sparkLinkCodeToHz,
  sparkLinkHzToCode,
  sparkLinkMmToScale255,
} from './codec.js';
import type {
  SparkLinkActuation,
  SparkLinkGlobalDb,
  SparkLinkPrgb,
  SparkLinkReply,
  SparkLinkSyncInfo,
} from './codec.js';

const SRC =
  'Royal Kludge official web driver (drive.rkgaming.com): SparkLink KB2 protocol (0xFFA0/0x0001, 0x5C-framed 64-byte reports)';

const LIGHT_EFFECTS: readonly { id: number; name: string; color: boolean; speed: boolean }[] = [
  { id: 0, name: 'Static', color: true, speed: false },
  { id: 1, name: 'Rainbow Wave', color: false, speed: true },
  { id: 2, name: 'Spectrum Cycle', color: false, speed: true },
  { id: 3, name: 'Breathing', color: true, speed: true },
  { id: 4, name: 'Reactive Ripple', color: true, speed: true },
  { id: 5, name: 'Reactive Trail', color: true, speed: true },
  { id: 6, name: 'Raindrops', color: true, speed: true },
  { id: 7, name: 'Starlight', color: true, speed: true },
  { id: 8, name: 'Neon Stream', color: false, speed: true },
  { id: 9, name: 'Diagonal Wave', color: false, speed: true },
  { id: 10, name: 'Horizontal Sweep', color: true, speed: true },
  { id: 11, name: 'Vertical Sweep', color: true, speed: true },
  { id: 12, name: 'Vortex', color: false, speed: true },
  { id: 13, name: 'Pulse Grid', color: true, speed: true },
  { id: 14, name: 'Comet', color: true, speed: true },
  { id: 15, name: 'Meteor Shower', color: true, speed: true },
  { id: 16, name: 'Aurora', color: false, speed: true },
  { id: 17, name: 'Breathe Rainbow', color: false, speed: true },
  { id: 18, name: 'Laser', color: true, speed: true },
  { id: 19, name: 'Petal Drift', color: true, speed: true },
  { id: 20, name: 'Reactive Row', color: true, speed: true },
  { id: SPARKLINK_CUSTOM_LIGHT_MODE, name: 'Custom (Per-Key RGB)', color: false, speed: false },
  { id: SPARKLINK_OFF_LIGHT_MODE, name: 'Off', color: false, speed: false },
];

/** Serialised request-response channel over SparkLink's 64-byte 0xFFA0 pipe. */
export class SparkLinkSession {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    readonly transport: HidTransport,
    private readonly timeoutMs = 1000,
  ) {}

  request(
    cmd: number,
    payload: ArrayLike<number>,
    timeoutMs = this.timeoutMs,
  ): Promise<SparkLinkReply> {
    const run = async (): Promise<SparkLinkReply> => {
      const pkt = this.packet(cmd, payload);
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, pkt);
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const raw = await this.transport.readInputReport(Math.max(1, deadline - Date.now()));
        if (!raw) throw new TimeoutError(`SparkLink keyboard did not answer command ${cmd}.`);
        const reply = parseSparkLinkReply(raw);
        if (reply && reply.cmd === cmd && this.answers(cmd, payload, reply)) return reply;
        if (Date.now() >= deadline) {
          throw new TimeoutError(`SparkLink keyboard did not answer command ${cmd}.`);
        }
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  protected packet(cmd: number, payload: ArrayLike<number>): Uint8Array {
    return buildSparkLinkPacket(cmd, payload);
  }

  /** Whether a reply with the right command belongs to this request; throws when it is a refusal. */
  protected answers(cmd: number, _payload: ArrayLike<number>, reply: SparkLinkReply): boolean {
    if (reply.errCode === 0) return true;
    throw new ProtocolError(
      `SparkLink keyboard rejected command ${cmd} (error code ${reply.errCode}).`,
    );
  }

  order(order: number, arg = 0xff, timeoutMs = this.timeoutMs): Promise<Uint8Array> {
    return this.request(Kb2Cmd.CMD, [order, arg & 0xff, 0xff, 0xff], timeoutMs).then((r) =>
      r.data.subarray(2),
    );
  }
}

export interface KeyBatchItem {
  keyId: number;
  field: number;
  value: number;
}

/**
 * Full WebHID driver for Royal Kludge SparkLink Hall-effect keyboards (RK C87 HE, C61/C68/C84/C96/C98,
 * X87, M75 HE): Hall-effect actuation & Rapid Trigger (in exact microns, avoiding RK's own web-driver
 * scaling bug), RGB effects, Per-Key RGB (Pattern Studio), Base + Fn keymaps, 125–8000 Hz polling rate,
 * and 4 onboard profiles — all with read-back verification.
 */
/** A key sends one plain key; codes with another meaning are kept as they were read. */
function encodeKey(action: KeyAction): number {
  if (action.kind === 'disabled') return 0;
  if (action.kind === 'raw' && action.bytes.length === 2)
    return action.bytes[0]! | (action.bytes[1]! << 8);
  if (action.kind === 'keyboard') {
    if (action.modifiers)
      throw new ProtocolError('A key of this keyboard sends one key, without Ctrl, Shift or Alt.');
    if (action.usage >= 4 && action.usage <= 0xe7) return action.usage;
  }
  throw new ProtocolError('A key of this keyboard cannot do this.');
}

export class SparkLinkDriver extends BaseKeyboardDriver {
  readonly protocolId = SPARKLINK_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: SparkLinkSession | null = null;
  syncInfo: SparkLinkSyncInfo | null = null;
  protoVersion = '';
  minTravelMm = 0.05;
  maxTravelMm = 3.5;
  precisionMm = 0.01;
  /** What the sliders offer, on the scale of 0 to 255 for 4 mm. */
  travelMm: KeyTravel = { full: 4, min: 0.1, max: 4, step: 0.02, rtMax: 2 };
  private keyIds: number[] = [];
  protected layout: KeyboardLayout;
  /** Highest brightness and speed. */
  protected readonly topLevel: number = SPARKLINK_BRIGHTNESS_MAX;

  constructor(
    protected readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly model: SparkLinkModel | undefined,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
  ) {
    super();
    this.transport = group.transportHint;
    this.maxTravelMm = model?.maxTravelMm ?? 3.5;
    const size = model?.size ?? 'tkl';
    // The layout must match the physical board: a 65% model built from the TKL block carries
    // phantom keys (F-row, nav cluster, `~) whose slots the keyboard refuses to keep.
    const ansiSize: AnsiSize = size === '60' || size === '65' || size === 'full' ? size : 'tkl';
    const usageByName = new Map(ansiKeys(ansiSize, 'fn').map((k) => [k.name, k.usage]));
    this.layout = ansiLayout({
      id: `sparklink-${group.identity.productId.toString(16)}`,
      name: model
        ? `${model.brand} ${model.model}`
        : group.identity.productName || 'RK Hall Effect',
      size: ansiSize,
      rightMods: 'fn',
      // SparkLink addresses keys directly by their HID Usage ID (e.g. A=4, W=26, Esc=41).
      slot: (n) => {
        const u = usageByName.get(n) ?? 0;
        return u > 0 ? u : -1;
      },
      light: (n) => {
        const u = usageByName.get(n) ?? 0;
        return u > 0 ? u : null;
      },
      source: SRC,
    });
    this.keyIds = this.layout.keys.filter((k) => k.slot > 0).map((k) => k.slot);
  }

  protected s(): SparkLinkSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  protected createSession(transport: HidTransport): SparkLinkSession {
    return new SparkLinkSession(transport, 1200);
  }

  async connect(): Promise<void> {
    this.session = this.createSession(await this.open(this.iface));
    const syncReply = await this.session.request(Kb2Cmd.SYNC, [1, 2, 3, 4, 0xff, 0xff]);
    this.syncInfo = decodeSparkLinkSync(syncReply.data);
    if (this.syncInfo.runMode === 255) {
      throw new ProtocolError(
        'Keyboard is in bootloader mode; OpenKey does not write to bootloaders.',
      );
    }
    const pv = await this.session.order(Kb2Order.GET_PROTO_VER).catch(() => null);
    if (pv && pv.length >= 2) {
      this.protoVersion = `${pv[1]! & 0x0f}.${(pv[0]! >> 4) & 0x0f}.${pv[0]! & 0x0f}`;
    }
    const tr = await this.session.order(Kb2Order.TRAVEL).catch(() => null);
    if (tr && tr.length >= 5) {
      const prec = tr[0]! / 1000;
      const minMm = ((tr[2]! << 8) | tr[1]!) / 1000;
      const maxMm = ((tr[4]! << 8) | tr[3]!) / 1000;
      if (prec > 0) this.precisionMm = prec;
      if (minMm > 0 && minMm < 4) this.minTravelMm = minMm;
      if (maxMm >= 1 && maxMm <= 4.5) this.maxTravelMm = maxMm;
    }
    this.travelMm = {
      ...this.travelMm,
      min: this.minTravelMm,
      max: Math.min(4, this.maxTravelMm),
    };
    await this.readMatrix();
  }

  /** Probe default key matrix (6 rows × 21 cols, 2 rows per request) to discover exact key IDs. */
  protected async readMatrix(): Promise<void> {
    const discovered = new Set<number>();
    for (const [r0, r1] of [
      [0, 1],
      [2, 3],
      [4, 5],
    ] as const) {
      const rep = await this.s()
        .request(Kb2Cmd.DEFKEY, [0, r0, r1], 400)
        .catch(() => null);
      if (rep && rep.data.length >= 23) {
        for (let i = 2; i < rep.data.length; i++) {
          const id = rep.data[i]!;
          if (id > 0 && id < 0xff) discovered.add(id);
        }
      }
    }
    if (discovered.size >= 40) {
      // Keep every layout key ID + any hardware key ID discovered from the matrix.
      for (const k of this.keyIds) discovered.add(k);
      this.keyIds = [...discovered];
    }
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
    const ev = Evidence.INFERRED;
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.VERIFIED,
      source: SRC,
    });
    c.rgb = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; KB2_CMD_PRGB (cmd 24)`,
      value: '21 effects, Static, Custom per-key, Off, brightness 0–5, speed 0–5',
      note: 'Read from the keyboard, updated in place and verified back.',
    });
    c.perKeyRgb = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; KB2_CMD_KRGB (cmd 42)`,
      value: `${this.layout.keys.filter((k) => k.light !== null).length} keys`,
      note: 'Supports full Per-Key RGB Pattern Studio and custom painting with read-back verification.',
    });
    c.keymap = configurable('device', true, ev, {
      safety: SafetyLevel.CAUTION,
      source: `${SRC}; KB2_CMD_KEY (cmd 35, FN0)`,
      value: 'base layer HID keycodes',
      note: 'Read from the keyboard and verified back after every write.',
    });
    c.fnLayer = configurable('device', true, ev, {
      safety: SafetyLevel.CAUTION,
      source: `${SRC}; KB2_CMD_KEY (cmd 35, FN1)`,
      value: 'Fn layer HID keycodes',
      note: 'Read from the keyboard and verified back after every write.',
    });
    c.actuation = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; KB2_CMD_DB (cmd 41) & KB2_CMD_KEY (cmd 35, DB0)`,
      value: `${this.minTravelMm.toFixed(2)}–${this.maxTravelMm.toFixed(2)} mm`,
      note: 'Always encoded in exact microns (mm × 1000) with read-back verification, avoiding the 10× scaling bug in RK’s own web driver.',
    });
    c.rapidTrigger = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; KB2_CMD_KEY (cmd 35, MODE / RT_Press / RT_Release)`,
      value: 'per-key Rapid Trigger press & release sensitivity',
      note: 'Per-key Rapid Trigger in microns with full read-back verification.',
    });
    c.pollingRate = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; KB2_CMD SetReportRate (80)`,
      value: '125–8000 Hz',
    });
    c.profiles = configurable('device', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: `${SRC}; KB2_CMD SwitchProfile (112)`,
      value: '4 onboard profiles',
    });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const id = this.group.identity;
    return {
      identity: id,
      profileId: `sparklink-${id.productId.toString(16).padStart(4, '0')}`,
      model: this.model
        ? `${this.model.brand} ${this.model.model}`
        : id.productName || 'RK Hall Effect',
      firmware: {
        version: this.syncInfo?.fwVersion || this.protoVersion || null,
        source: 'KB2_CMD_SYNC (cmd 1)',
        confidence: Evidence.OBSERVED,
      },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name: 'SparkLink KB2 (RK Hall Effect)',
      },
      fields: [],
    };
  }

  // ---- Low-level KB2_CMD_KEY batch helper (14 entries per 64-byte packet) ----

  protected async transferKeyFields(
    rw: 0 | 1,
    items: readonly KeyBatchItem[],
  ): Promise<Map<string, number>> {
    const results = new Map<string, number>();
    for (let i = 0; i < items.length; i += 14) {
      const chunk = items.slice(i, i + 14);
      const payload = new Uint8Array(57);
      payload[0] = rw;
      let off = 1;
      for (let j = 0; j < 14; j++) {
        const it = chunk[j];
        if (it) {
          payload[off++] = it.keyId & 0xff;
          payload[off++] = it.field & 0xff;
          payload[off++] = it.value & 0xff;
          payload[off++] = (it.value >> 8) & 0xff;
        } else {
          payload[off++] = 0xff;
          payload[off++] = 0xff;
          payload[off++] = 0xff;
          payload[off++] = 0xff;
        }
      }
      const reply = await this.s().request(Kb2Cmd.KEY, payload);
      let rOff = 1;
      for (let j = 0; j < 14 && rOff + 3 < reply.data.length; j++) {
        const keyId = reply.data[rOff++]!;
        const field = reply.data[rOff++]!;
        const val = reply.data[rOff]! | (reply.data[rOff + 1]! << 8);
        rOff += 2;
        if (keyId !== 0 && keyId !== 0xff) results.set(`${keyId}:${field}`, val);
      }
    }
    return results;
  }

  // ---- Global RGB lighting (`KB2_CMD_PRGB`, cmd 24) ----

  override getRgbEffects(): EffectCatalog {
    return {
      effects: LIGHT_EFFECTS.map((e) => ({
        id: e.id,
        name: e.name,
        controls: {
          color: e.color,
          // An effect without a colour of its own always runs through all of them.
          colorful: false,
          brightness: e.id !== SPARKLINK_OFF_LIGHT_MODE,
          speed: e.speed,
          direction: e.speed ? ['left', 'right'] : [],
        },
      })),
      brightness: { min: 0, max: this.topLevel },
      speed: { min: 0, max: this.topLevel },
      customEffect: SPARKLINK_CUSTOM_LIGHT_MODE,
    };
  }

  private async readPrgb(): Promise<SparkLinkPrgb> {
    const req = new Uint8Array(43);
    req[0] = 0; // Read
    const reply = await this.s().request(Kb2Cmd.PRGB, req);
    return decodeSparkLinkPrgb(reply.data);
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const p = await this.readPrgb();
    const colorIdx = p.staticLightMode < p.colors.length ? p.staticLightMode : 0;
    const color = p.colors[colorIdx] ?? p.colors[0] ?? { r: 255, g: 255, b: 255 };
    return {
      effect: !p.lightSwitch ? SPARKLINK_OFF_LIGHT_MODE : p.mode,
      color,
      colorful: false,
      brightness: clamp(p.brightness, 0, this.topLevel),
      speed: clamp(p.speed, 0, this.topLevel),
      direction: p.forward ? 'right' : 'left',
    };
  }

  override async setRgbConfig(cfg: RgbConfig): Promise<void> {
    const cur = await this.readPrgb();
    const isOff = cfg.effect === SPARKLINK_OFF_LIGHT_MODE;
    const nextColors = cur.colors.map((c) => ({ ...c }));
    const colorIdx = cur.staticLightMode < nextColors.length ? cur.staticLightMode : 0;
    // Numbers past the seven colours are a fixed gradient. A new colour only shows on one of the seven.
    const shown = nextColors[colorIdx]!;
    const recolored =
      cfg.effect === 0 &&
      (shown.r !== cfg.color.r || shown.g !== cfg.color.g || shown.b !== cfg.color.b);
    nextColors[colorIdx] = { ...cfg.color };
    const next: SparkLinkPrgb = {
      ...cur,
      colors: nextColors,
      staticLightMode: recolored ? colorIdx : cur.staticLightMode,
      lightSwitch: !isOff,
      mode: isOff ? cur.mode : cfg.effect,
      brightness: clamp(cfg.brightness, 0, this.topLevel),
      speed: clamp(cfg.speed, 0, this.topLevel),
      forward: cfg.direction !== 'left',
    };
    await this.s().request(Kb2Cmd.PRGB, encodeSparkLinkPrgb(next));
    const back = await this.readPrgb();
    if (back.lightSwitch !== next.lightSwitch || back.brightness !== next.brightness) {
      throw new ReadbackMismatchError('Keyboard did not keep the lighting change.');
    }
  }

  // ---- Per-Key RGB (`KB2_CMD_KRGB`, cmd 42) ----

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const leds: PerKeyRgb = {};
    const indices = this.layout.keys.filter((k) => k.light !== null).map((k) => k.light!);
    for (let i = 0; i < indices.length; i += 14) {
      const chunk = indices.slice(i, i + 14);
      const req = new Uint8Array(57);
      req[0] = 0; // Read
      let off = 1;
      for (let j = 0; j < 14; j++) {
        req[off++] = chunk[j] ?? 0xff;
        req[off++] = 0;
        req[off++] = 0;
        req[off++] = 0;
      }
      const reply = await this.s().request(Kb2Cmd.KRGB, req);
      let rOff = 1;
      for (let j = 0; j < 14 && rOff + 3 < reply.data.length; j++) {
        const keyId = reply.data[rOff++]!;
        const r = reply.data[rOff++]!;
        const g = reply.data[rOff++]!;
        const b = reply.data[rOff++]!;
        if (keyId !== 0 && keyId !== 0xff) leds[keyId] = { r, g, b };
      }
    }
    return leds;
  }

  override async setPerKeyRgb(map: PerKeyRgb): Promise<void> {
    const entries = Object.entries(map)
      .map(([k, rgb]) => ({ keyId: Number(k), rgb }))
      .filter((e) => e.keyId > 0 && e.keyId < 0xff);
    for (let i = 0; i < entries.length; i += 14) {
      const chunk = entries.slice(i, i + 14);
      const req = new Uint8Array(57);
      req[0] = 1; // Write
      let off = 1;
      for (let j = 0; j < 14; j++) {
        const e = chunk[j];
        if (e) {
          req[off++] = e.keyId & 0xff;
          req[off++] = clamp(e.rgb.r, 0, 255);
          req[off++] = clamp(e.rgb.g, 0, 255);
          req[off++] = clamp(e.rgb.b, 0, 255);
        } else {
          req[off++] = 0xff;
          req[off++] = 0xff;
          req[off++] = 0xff;
          req[off++] = 0xff;
        }
      }
      await this.s().request(Kb2Cmd.KRGB, req);
    }
    // Switch active lighting mode to SelfDefine (21) so custom per-key colours display immediately.
    const cur = await this.readPrgb();
    if (!cur.lightSwitch || cur.mode !== SPARKLINK_CUSTOM_LIGHT_MODE) {
      await this.s().request(
        Kb2Cmd.PRGB,
        encodeSparkLinkPrgb({ ...cur, lightSwitch: true, mode: SPARKLINK_CUSTOM_LIGHT_MODE }),
      );
    }
    // Read back a sample to confirm writes persisted.
    if (entries.length > 0) {
      const check = await this.getPerKeyRgb();
      const first = entries[0]!;
      const got = check[first.keyId];
      if (!got || got.r !== first.rgb.r || got.g !== first.rgb.g || got.b !== first.rgb.b) {
        throw new ReadbackMismatchError('Keyboard did not keep the per-key RGB colours.');
      }
    }
  }

  // ---- Keymap & Fn Layer (`KB2_CMD_KEY`, cmd 35, FN0 & FN1) ----

  override getKeyActionKinds(): readonly KeyActionKind[] {
    return ['default', 'disabled', 'keyboard'];
  }
  override canAssign(action: KeyAction): boolean {
    return encodes(action, encodeKey);
  }

  override async getKeymap(layer: LayerId): Promise<KeymapState> {
    const field = layer === 'fn' ? Kb2KeyField.FN1 : Kb2KeyField.FN0;
    const items = this.layout.keys
      .filter((k) => k.slot > 0)
      .map((k) => ({ keyId: k.slot, field, value: 0 }));
    const res = await this.transferKeyFields(0, items);
    const slots: Record<number, KeyAction> = {};
    for (const k of this.layout.keys) {
      if (k.slot <= 0) continue;
      const code = res.get(`${k.slot}:${field}`) ?? k.usage;
      slots[k.slot] =
        code === 0
          ? { kind: 'disabled' }
          : code === k.usage
            ? { kind: 'default' }
            : code >= 4 && code <= 0xe7
              ? { kind: 'keyboard', usage: code, modifiers: 0 }
              : { kind: 'raw', bytes: [code & 0xff, code >> 8] };
    }
    return { layer, slots, provenance: 'device' };
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    const field = state.layer === 'fn' ? Kb2KeyField.FN1 : Kb2KeyField.FN0;
    const defaultUsage = new Map(this.layout.keys.map((k) => [k.slot, k.usage]));
    const writes: KeyBatchItem[] = [];
    for (const [slotStr, action] of Object.entries(state.slots)) {
      const keyId = Number(slotStr);
      if (keyId <= 0 || keyId >= 0xff) continue;
      const val =
        action.kind === 'default' ? (defaultUsage.get(keyId) ?? keyId) : encodeKey(action);
      writes.push({ keyId, field, value: val });
    }
    if (!writes.length) return;
    await this.transferKeyFields(1, writes);
    const back = await this.transferKeyFields(
      0,
      writes.map((w) => ({ keyId: w.keyId, field: w.field, value: 0 })),
    );
    for (const w of writes) {
      if (back.get(`${w.keyId}:${w.field}`) !== w.value) {
        throw new ReadbackMismatchError(`Keyboard did not keep keymap change for key ${w.keyId}.`);
      }
    }
  }

  // ---- Hall-Effect Actuation & Rapid Trigger (`KB2_CMD_DB` + `KB2_CMD_KEY`) ----

  async getGlobalDb(): Promise<SparkLinkGlobalDb> {
    const req = new Uint8Array(15);
    req[0] = 0; // Read
    return decodeSparkLinkDb((await this.s().request(Kb2Cmd.DB, req)).data);
  }

  async setGlobalDb(db: SparkLinkGlobalDb): Promise<void> {
    const payload = encodeSparkLinkDb(db);
    await this.s().request(Kb2Cmd.DB, payload);
    const back = await this.getGlobalDb();
    const expected = decodeSparkLinkDb(payload);
    if (
      Math.abs(back.globalTouchTravelMm - expected.globalTouchTravelMm) > 0.02 ||
      Math.abs(back.pressDeadMm - expected.pressDeadMm) > 0.02 ||
      Math.abs(back.releaseDeadMm - expected.releaseDeadMm) > 0.02
    ) {
      throw new ReadbackMismatchError(
        'Keyboard did not keep the global actuation/deadzone change.',
      );
    }
  }

  /** Duck-typed Hall-effect actuation reader for ActuationStudio (indexed by keyId slot 0..254). */
  async getActuations(): Promise<SparkLinkActuation[]> {
    const db = await this.getGlobalDb();
    const activeIds = this.layout.keys.filter((k) => k.slot > 0).map((k) => k.slot);
    const queries: KeyBatchItem[] = [];
    for (const keyId of activeIds) {
      queries.push({ keyId, field: Kb2KeyField.MODE, value: 0 });
      queries.push({ keyId, field: Kb2KeyField.DB0, value: 0 });
      queries.push({ keyId, field: Kb2KeyField.RT_PRESS, value: 0 });
      queries.push({ keyId, field: Kb2KeyField.RT_RELEASE, value: 0 });
    }
    const vals = await this.transferKeyFields(0, queries);
    const maxSlot = Math.max(255, ...activeIds) + 1;
    // Numbers without a key always say the same: they must not look changed with the global travel.
    const out: SparkLinkActuation[] = Array.from({ length: maxSlot }, () => ({
      actuationPoint: sparkLinkMmToScale255(1.5),
      rtDown: 0,
      rtUp: 0,
      continuous: false,
    }));
    for (const keyId of activeIds) {
      const modeByte = vals.get(`${keyId}:${Kb2KeyField.MODE}`) ?? 0;
      const touchMode = (modeByte >> 4) & 0x0f;
      const db0Microns = vals.get(`${keyId}:${Kb2KeyField.DB0}`) ?? 0;
      const rtDownMicrons = vals.get(`${keyId}:${Kb2KeyField.RT_PRESS}`) ?? 0;
      const rtUpMicrons = vals.get(`${keyId}:${Kb2KeyField.RT_RELEASE}`) ?? 0;
      const actMm =
        touchMode === Kb2TouchMode.GLOBAL || db0Microns === 0
          ? db.globalTouchTravelMm || 1.5
          : db0Microns / 1000;
      const rtOn = touchMode === Kb2TouchMode.RAPID_TRIGGER;
      out[keyId] = {
        actuationPoint: sparkLinkMmToScale255(actMm),
        rtDown: rtOn ? sparkLinkMmToScale255(rtDownMicrons / 1000) : 0,
        rtUp: rtOn ? sparkLinkMmToScale255(rtUpMicrons / 1000) : 0,
        continuous: false,
      };
    }
    return out;
  }

  /**
   * Duck-typed Hall-effect actuation writer with full micron precision and read-back verification.
   * Once every key has the same distance it is also written as the keyboard-wide one (`KB2_CMD_DB`,
   * in microns), which keys without a distance of their own follow.
   */
  async setActuations(changes: Record<number, SparkLinkActuation>): Promise<void> {
    const entries = Object.entries(changes)
      .map(([k, v]) => ({ keyId: Number(k), v }))
      .filter((e) => e.keyId > 0 && e.keyId < 0xff);
    if (!entries.length) return;

    // Read existing MODE lower nibble (advanced key type) so we never clobber DKS/SOCD/MT bits.
    const existingModes = await this.transferKeyFields(
      0,
      entries.map((e) => ({ keyId: e.keyId, field: Kb2KeyField.MODE, value: 0 })),
    );

    const clampMm = (mm: number) => Math.max(this.minTravelMm, Math.min(this.maxTravelMm, mm));
    const writes: KeyBatchItem[] = [];
    for (const { keyId, v } of entries) {
      const curMode = existingModes.get(`${keyId}:${Kb2KeyField.MODE}`) ?? 0;
      const advBits = curMode & 0x0f;
      const rtOn = v.rtDown > 0 || v.rtUp > 0;
      const touchMode = rtOn ? Kb2TouchMode.RAPID_TRIGGER : Kb2TouchMode.SINGLE;
      const actMicrons = Math.round(clampMm(scale255ToSparkLinkMm(v.actuationPoint)) * 1000);
      writes.push({ keyId, field: Kb2KeyField.MODE, value: (touchMode << 4) | advBits });
      writes.push({ keyId, field: Kb2KeyField.DB0, value: actMicrons });
      if (rtOn) {
        const rtDownMm = Math.max(this.precisionMm, scale255ToSparkLinkMm(v.rtDown));
        const rtUpMm = Math.max(
          this.precisionMm,
          scale255ToSparkLinkMm(v.rtUp > 0 ? v.rtUp : v.rtDown),
        );
        writes.push({ keyId, field: Kb2KeyField.RT_PRESS, value: Math.round(rtDownMm * 1000) });
        writes.push({ keyId, field: Kb2KeyField.RT_RELEASE, value: Math.round(rtUpMm * 1000) });
      }
    }
    await this.transferKeyFields(1, writes);

    // The keyboard-wide distance follows only when no key would move with it: a key left out of
    // this edit may have no distance of its own.
    const slots = this.layout.keys.filter((k) => k.slot > 0).map((k) => k.slot);
    const point = entries[0]!.v.actuationPoint;
    if (
      entries.length >= Math.max(10, Math.floor(slots.length * 0.8)) &&
      entries.every((e) => e.v.actuationPoint === point)
    ) {
      const now = await this.getActuations();
      const target = sparkLinkMmToScale255(clampMm(scale255ToSparkLinkMm(point)));
      if (slots.every((slot) => now[slot]?.actuationPoint === target))
        await this.setGlobalDb({
          ...(await this.getGlobalDb()),
          globalTouchTravelMm: clampMm(scale255ToSparkLinkMm(point)),
        });
    }

    // Read-back verification of every written per-key field.
    const back = await this.transferKeyFields(
      0,
      writes.map((w) => ({ keyId: w.keyId, field: w.field, value: 0 })),
    );
    for (const w of writes) {
      if (back.get(`${w.keyId}:${w.field}`) !== w.value) {
        throw new ReadbackMismatchError(
          `Keyboard did not keep actuation/RT setting for key ${w.keyId}.`,
        );
      }
    }
  }

  // ---- Polling Rate (125–8000 Hz), Profiles (0..3), and Deadzone settings ----

  override async getPollingRate(): Promise<number> {
    const res = await this.s().order(Kb2Order.SET_REPORT_RATE, SPARKLINK_POLLING_QUERY);
    return sparkLinkCodeToHz(res[0] ?? 0) ?? 1000;
  }

  override async setPollingRate(hz: number): Promise<void> {
    const code = sparkLinkHzToCode(hz);
    if (code === undefined) {
      throw new ProtocolError(`Unsupported SparkLink polling rate ${hz} Hz.`);
    }
    await this.s().order(Kb2Order.SET_REPORT_RATE, code);
    const back = await this.getPollingRate();
    if (back !== hz) {
      throw new ReadbackMismatchError(`Keyboard kept ${back} Hz instead of ${hz} Hz.`);
    }
  }

  async getProfile(): Promise<number> {
    const res = await this.s().order(Kb2Order.SWITCH_PROFILE, SPARKLINK_PROFILE_QUERY);
    return clamp(res[0] ?? 0, 0, 3);
  }

  async setProfile(index: number): Promise<void> {
    const target = clamp(index, 0, 3);
    await this.s().order(Kb2Order.SWITCH_PROFILE, target);
    const back = await this.getProfile();
    if (back !== target) {
      throw new ReadbackMismatchError(`Keyboard stayed on profile ${back + 1}.`);
    }
  }

  override getSettingsSchema(): SettingsSchema {
    return {
      pollingRateHz: SPARKLINK_POLLING_RATES.map((r) => ({ value: r.hz, label: `${r.hz} Hz` })),
    };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const pollingRateHz = await this.getPollingRate();
    await this.s()
      .order(Kb2Order.SWITCH_DEAD_ZONE, SPARKLINK_DEADZONE_QUERY)
      .catch(() => null);
    return { pollingRateHz };
  }

  override async setSystemSettings(s: SystemSettings): Promise<void> {
    if (s.pollingRateHz !== undefined) await this.setPollingRate(s.pollingRateHz);
  }

  // ---- Advanced Hall-effect features (`drive.rkgaming.com` & `drive2.rkgaming.com`) ----

  /**
   * Configures a hardware SOCD / Snap Tap key pair (`KB2_CMD_SOCD = 44`).
   * Mode mapping from `SOCDV2Pack`:
   *  - `'last-input'` -> `[0, 0]` (Last Input Priority / Snap Tap)
   *  - `'key-b'`      -> `[0, 1]`
   *  - `'key-a'`      -> `[1, 0]`
   *  - `'neutral'`    -> `[1, 1]`
   */
  async setSocdPair(
    keyA: number,
    keyB: number,
    mode: 'last-input' | 'key-b' | 'key-a' | 'neutral' = 'last-input',
  ): Promise<void> {
    const table: Record<typeof mode, [number, number]> = {
      'last-input': [0, 0],
      'key-b': [0, 1],
      'key-a': [1, 0],
      neutral: [1, 1],
    };
    const [pA, pB] = table[mode];
    // Write mode=1 (write), pairs [keyA, valA, prioA, keyB, valB, prioB]
    await this.s().request(Kb2Cmd.SOCD, [
      1,
      keyA & 0xff,
      keyA & 0xff,
      pA,
      keyB & 0xff,
      keyB & 0xff,
      pB,
    ]);
  }

  /** Configures a Mod Tap key (`KB2_CMD_MT = 36`): short tap emits `tapUsage`, hold emits `holdUsage`. */
  async setModTap(
    keyId: number,
    tapUsage: number,
    holdUsage: number,
    holdTimeMs = 200,
  ): Promise<void> {
    const time10 = clamp(Math.round(holdTimeMs / 10), 5, 250);
    await this.s().request(Kb2Cmd.MT, [1, keyId & 0xff, tapUsage & 0xff, holdUsage & 0xff, time10]);
  }

  /** Configures a Toggle Key (`KB2_CMD_TGL = 37`): tapping latches or releases `usage`. */
  async setToggleKey(keyId: number, usage: number, holdTimeMs = 200): Promise<void> {
    const time10 = clamp(Math.round(holdTimeMs / 10), 5, 250);
    await this.s().request(Kb2Cmd.TGL, [1, keyId & 0xff, usage & 0xff, time10]);
  }

  /**
   * Configures a 4-stage Dynamic Keystroke (`KB2_CMD_TDKS = 38`) with two travel thresholds
   * encoded in exact microns (`act1Mm * 1000`, `act2Mm * 1000`).
   */
  async setDks(
    keyId: number,
    opts: {
      keys: [number, number, number, number];
      triggers: [number, number, number, number];
      act1Mm: number;
      act2Mm: number;
    },
  ): Promise<void> {
    const db1 = Math.round(
      Math.max(this.minTravelMm, Math.min(this.maxTravelMm, opts.act1Mm)) * 1000,
    );
    const db2 = Math.round(
      Math.max(this.minTravelMm, Math.min(this.maxTravelMm, opts.act2Mm)) * 1000,
    );
    await this.s().request(Kb2Cmd.TDKS, [
      1,
      keyId & 0xff,
      opts.keys[0] & 0xff,
      opts.keys[1] & 0xff,
      opts.keys[2] & 0xff,
      opts.keys[3] & 0xff,
      opts.triggers[0] & 0xff,
      opts.triggers[1] & 0xff,
      opts.triggers[2] & 0xff,
      opts.triggers[3] & 0xff,
      db1 & 0xff,
      (db1 >> 8) & 0xff,
      db2 & 0xff,
      (db2 >> 8) & 0xff,
    ]);
  }

  /** Assigns a magnetic switch axis profile ID (`Kb2KeyField.KEY_AXIS = 25`) with read-back check. */
  async setSwitchAxis(keyIds: readonly number[], axisId: number): Promise<void> {
    const valid = keyIds.filter((k) => k > 0 && k < 0xff);
    if (!valid.length) return;
    const writes: KeyBatchItem[] = valid.map((keyId) => ({
      keyId,
      field: Kb2KeyField.KEY_AXIS,
      value: axisId & 0xffff,
    }));
    await this.transferKeyFields(1, writes);
    const back = await this.transferKeyFields(
      0,
      writes.map((w) => ({ keyId: w.keyId, field: w.field, value: 0 })),
    );
    for (const w of writes) {
      if (back.get(`${w.keyId}:${w.field}`) !== w.value) {
        throw new ReadbackMismatchError(
          `Keyboard did not keep switch axis profile for key ${w.keyId}.`,
        );
      }
    }
  }
}
