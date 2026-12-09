import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  emptyCapabilities,
  feature,
  toHex,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyboardLayout,
  RgbConfig,
  SettingsSchema,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import { LoggingTransport } from '@openkey/hid';
import type { HidCollection, HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProbeStep,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import {
  AULA_SLEEP,
  BY_TECH_MODELS,
  effectCatalog,
  identityHex,
  modelFor,
} from '../by-tech/models.js';
import type { ByTechModel } from '../by-tech/models.js';
import { COLOR_CYCLE, FIRMWARE_COLORS, isValidPage, readSlot } from '../by-tech/page.js';

/**
 * The wireless channel of AULA's BY Tech keyboards (F75, F87, F99 …):
 * - 2.4 GHz USB receiver: 3554:FA09
 * - Bluetooth 5.0 (LE):   3554:FA07 (e.g. "AULA-F99 5.0", "AULA-F75 5.0")
 * - Bluetooth 3.0:        3554:FA08 (e.g. "AULA-F99 3.0")
 *
 * All three speak the vendor `CDev3632` framing on collection FF02:0002 with report ID 0x13
 * (19-byte payload after the ID = 20-byte frame):
 *   request: [cmd, total=1, index=0, (sub << 4) | len, data(14), sum]
 *   reply:   [cmd, (err << 7) | total, index, (sub << 4) | len, data(14), sum]
 * where `sum = (0x13 + sum(payload[0..17])) & 0xFF` and read commands are `write | 0x40`.
 *
 * Read commands only, each documented by independent MIT-licensed reverse engineering:
 * - 0x05 identity: six-byte model code on 2.4 GHz receivers (pradyumnac/aula-f99-controller, MIT;
 *   dnviti/aula-x99-pro-driver-linux)
 * - 0x4A profile/battery: single-packet read that works over both Bluetooth (3554:FA07) and
 *   2.4 GHz (3554:FA09); first payload byte is battery % (bakiakyol/aula-f75-hub, MIT;
 *   whiskey00/lumen75, MIT)
 * - 0x0B firmware and battery on AULA 2.4 GHz receivers (dnviti; never sent on Bluetooth or to
 *   non-AULA/RK boards where 0x0B sets the screen clock)
 * - 0x44 lighting/settings page, 128 bytes across 10 packets ending with 5A A5 (bakiakyol, dnviti):
 *   active effect (0x0A), Win lock (0x0F), sleep timer (0x18), per-effect slots (0x3A+)
 * - 0x49 effect palettes, 490 bytes across 35 packets; bytes 483..488 hold the 6-byte model code
 *   (bakiakyol/aula-f75-hub, MIT)
 *
 * Persistent writes are intentionally refused over wireless (2.4 GHz and Bluetooth): radio links
 * drop packets, and a corrupted wireless write has left keyboards unable to type until reflashed.
 * Settings are changed over the USB cable (`by-tech` adapter, 258A:010C).
 */
export const AULA_RECEIVER_ID = 'aula-receiver';
export const REPORT_ID = 0x13;
/** Payload after the report ID. */
export const REPORT_BYTES = 19;
const PAGE_DATA = 14;
const LED_WIN_LOCK_OFFSET = 0x0f;
const PALETTE_IDENTITY_OFFSET = 483;

export const AULA_VID = 0x3554;
export const AULA_PID_BT_LE = 0xfa07;
export const AULA_PID_BT_CLASSIC = 0xfa08;
export const AULA_PID_24G = 0xfa09;

export const Cmd = {
  IDENTITY: 0x05,
  VERSION: 0x0b,
  VERSION_REPLY: 0x0a,
  KEYMAP_PAGE: 0x41,
  CUSTOM_RGB_PAGE: 0x42,
  MACRO_PAGE: 0x43,
  LED_PAGE: 0x44,
  PALETTE_PAGE: 0x49,
  PROFILE: 0x4a,
} as const;

/** Opcodes OpenKey never sends wirelessly (writes, apply, factory reset). */
export const FORBIDDEN: readonly number[] = [0x01, 0x02, 0x03, 0x04, 0x06, 0x09];

const ALLOWED_READS: ReadonlySet<number> = new Set([
  Cmd.IDENTITY,
  Cmd.VERSION,
  Cmd.KEYMAP_PAGE,
  Cmd.CUSTOM_RGB_PAGE,
  Cmd.MACRO_PAGE,
  Cmd.LED_PAGE,
  Cmd.PALETTE_PAGE,
  Cmd.PROFILE,
]);

const isChannel = (c: HidCollection) =>
  c.outputReports.some((r) => r.reportId === REPORT_ID && r.size === REPORT_BYTES) &&
  c.inputReports.some((r) => r.reportId === REPORT_ID && r.size === REPORT_BYTES);

const isKnownAulaWirelessId = (g: Pick<HidDeviceGroup, 'identity'>) =>
  g.identity.vendorId === AULA_VID &&
  (g.identity.productId === AULA_PID_24G ||
    g.identity.productId === AULA_PID_BT_LE ||
    g.identity.productId === AULA_PID_BT_CLASSIC);

export const findChannel = (g: HidDeviceGroup): HidInterfaceInfo | undefined =>
  g.interfaces.find((i) => i.collections.some(isChannel)) ??
  (isKnownAulaWirelessId(g)
    ? g.interfaces.find(
        (i) =>
          i.sizesKnown === false &&
          i.collections.some((c) => c.usagePage === 0xff02 && c.usage === 0x0002),
      )
    : undefined);

/** AULA's own wireless VID, the one the version/battery read (0x0B) is documented for. */
const isAulaIdentity = (g: HidDeviceGroup) => g.identity.vendorId === AULA_VID;

/** True when this group represents an AULA / BY Tech Bluetooth link (3554:FA07 or FA08). */
export function isBluetoothLink(g: Pick<HidDeviceGroup, 'identity' | 'transportHint'>): boolean {
  if (g.transportHint === 'bluetooth') return true;
  return (
    g.identity.vendorId === AULA_VID &&
    (g.identity.productId === AULA_PID_BT_LE || g.identity.productId === AULA_PID_BT_CLASSIC)
  );
}

/**
 * Infers an AULA BY Tech model from its Bluetooth product name (e.g. "AULA-F99 5.0") after the
 * keyboard has already answered a checksummed CDev3632 command (0x4A). Never guesses Max models
 * (F75 Max is Sonix; F99 Max is unknown silicon).
 */
export function modelFromProductName(productName: string): ByTechModel | null {
  const s = productName.trim();
  if (!/aula/i.test(s)) return null;
  if (/f99\s*max/i.test(s) || /f75\s*max/i.test(s)) return null;
  const pick = (model: string) =>
    BY_TECH_MODELS.find((m) => m.brand === 'AULA' && m.model === model) ?? null;
  if (/f99\s*pro/i.test(s)) return pick('F99 Pro');
  if (/f99/i.test(s)) return pick('F99');
  if (/f87\s*pro/i.test(s)) return pick('F87 PRO');
  if (/f87/i.test(s)) return pick('F87');
  if (/f75/i.test(s)) return pick('F75');
  if (/h108/i.test(s)) return pick('H108');
  return null;
}

/** A read request: payload after report ID 0x13, checksum over the whole 20-byte report at the end. */
export function request(cmd: number, sub = 0): Uint8Array {
  if (FORBIDDEN.includes(cmd) || !ALLOWED_READS.has(cmd))
    throw new ProtocolError(
      `Receiver command 0x${cmd.toString(16)} writes or resets the keyboard; OpenKey never sends it.`,
    );
  const p = new Uint8Array(REPORT_BYTES);
  p[0] = cmd;
  p[1] = 0x01;
  p[2] = 0x00;
  p[3] = (sub & 0x0f) << 4;
  p[REPORT_BYTES - 1] =
    (REPORT_ID + p.subarray(0, REPORT_BYTES - 1).reduce((a, b) => a + b, 0)) & 0xff;
  return p;
}

export interface AulaReply {
  cmd: number;
  total: number;
  index: number;
  error: boolean;
  sub: number;
  data: Uint8Array;
}

/** Decodes one 19-byte payload reply if its length, command and 8-bit sum checksum match. */
export function parseReply(r: Uint8Array | null, cmd?: number): AulaReply | null {
  if (!r || r.length !== REPORT_BYTES) return null;
  if (cmd !== undefined && r[0] !== cmd) return null;
  const sum = (REPORT_ID + r.subarray(0, REPORT_BYTES - 1).reduce((a, b) => a + b, 0)) & 0xff;
  if (sum !== r[REPORT_BYTES - 1]) return null;
  const total = r[1]! & 0x7f;
  const error = (r[1]! & 0x80) !== 0;
  const index = r[2]!;
  const sub = (r[3]! >> 4) & 0x0f;
  const len = Math.min(PAGE_DATA, r[3]! & 0x0f);
  return { cmd: r[0]!, total, index, error, sub, data: r.subarray(4, 4 + len) };
}

/** A reply is valid only if it has the right length, command, checksum, and no error flag. */
export function isReply(r: Uint8Array | null, cmd: number): r is Uint8Array {
  const rep = parseReply(r, cmd);
  return rep !== null && !rep.error;
}

export interface AulaSessionOptions {
  timeoutMs?: number;
  bluetooth?: boolean;
  /** Default retry count for multi-packet reads (defaults: 8 over Bluetooth, 3 over 2.4 GHz). */
  retries?: number;
  /** Delay between retry bursts (tests pass `() => Promise.resolve()`). */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class AulaReceiverSession {
  private readonly timeoutMs: number;
  private readonly bluetooth: boolean;
  private readonly defaultRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly transport: HidTransport,
    opts: number | AulaSessionOptions = 1000,
  ) {
    if (typeof opts === 'number') {
      this.timeoutMs = opts;
      this.bluetooth = false;
      this.defaultRetries = 3;
      this.sleep = defaultSleep;
    } else {
      this.timeoutMs = opts.timeoutMs ?? 1000;
      this.bluetooth = opts.bluetooth ?? false;
      this.defaultRetries = opts.retries ?? (this.bluetooth ? 8 : 3);
      this.sleep = opts.sleep ?? defaultSleep;
    }
  }

  /**
   * Sends one read command and reassembles its multi-packet reply by index.
   *
   * Over Bluetooth, multi-packet replies drop packets mid-burst and the keyboard always resends
   * the whole reply on retry, so we repeat the request and accumulate chunks by index across
   * attempts until all `total` packets arrive (as documented by bakiakyol/aula-f75-hub).
   */
  async read(
    cmd: number,
    reply = cmd,
    opts: { sub?: number; retries?: number } = {},
  ): Promise<Uint8Array[]> {
    const sub = opts.sub ?? 0;
    const maxAttempts = Math.max(1, opts.retries ?? this.defaultRetries);
    const parts = new Map<number, Uint8Array>();
    let total: number | null = null;
    const packet = request(cmd, sub);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0 && this.bluetooth) {
        // Shift subsequent bursts against BLE connection intervals.
        await this.sleep(15 + ((attempt * 13) % 35));
      }
      this.transport.drainInput();
      await this.transport.sendOutputReport(REPORT_ID, packet);

      const deadline = Date.now() + this.timeoutMs;
      const burstGapMs = Math.min(250, this.timeoutMs);
      let gotInAttempt = false;
      let lastPacketAt = 0;

      while (Date.now() < deadline) {
        const remaining = deadline - Date.now();
        const waitMs = gotInAttempt
          ? Math.min(remaining, Math.max(1, burstGapMs - (Date.now() - lastPacketAt)))
          : remaining;
        if (waitMs <= 0) break;
        const r = await this.transport.readInputReport(waitMs);
        if (!r) break;
        const parsed = parseReply(r, reply);
        if (!parsed) continue;
        if (parsed.error) return [];
        gotInAttempt = true;
        lastPacketAt = Date.now();
        if (parsed.total > 0) total = parsed.total;
        if (total !== null && parsed.index < total) parts.set(parsed.index, r);
        if (total !== null && parts.size >= total) {
          return Array.from({ length: total }, (_, i) => parts.get(i)!);
        }
      }

      // If the keyboard answered nothing at all on the first try over 2.4 GHz (or single-attempt),
      // stop early rather than stalling on an unsupported command.
      if (!gotInAttempt && total === null && !this.bluetooth) break;
    }

    if (total === null) return [];
    const ordered: Uint8Array[] = [];
    for (let i = 0; i < total; i++) {
      const p = parts.get(i);
      if (p) ordered.push(p);
    }
    return ordered;
  }

  /** Reassembles the payload bytes of a read command, requiring all packets when `complete` is true. */
  async readPayload(
    cmd: number,
    opts: { reply?: number; sub?: number; retries?: number; complete?: boolean } = {},
  ): Promise<Uint8Array | null> {
    const reply = opts.reply ?? cmd;
    const pages = await this.read(cmd, reply, {
      ...(opts.sub !== undefined ? { sub: opts.sub } : {}),
      ...(opts.retries !== undefined ? { retries: opts.retries } : {}),
    });
    if (!pages.length) return null;
    const first = parseReply(pages[0]!, reply);
    if (!first) return null;
    if (opts.complete !== false && first.total > 0 && pages.length < first.total) return null;
    const out: number[] = [];
    for (const p of pages) {
      const parsed = parseReply(p, reply);
      if (parsed) out.push(...parsed.data);
    }
    return Uint8Array.from(out);
  }

  /** Six-byte model code (0x05; 2.4 GHz receivers). */
  async identity(): Promise<Uint8Array | null> {
    const [p] = await this.read(Cmd.IDENTITY, Cmd.IDENTITY, { retries: 1 });
    const parsed = parseReply(p ?? null, Cmd.IDENTITY);
    return parsed && !parsed.error && parsed.data.length >= 6 ? parsed.data.slice(0, 6) : null;
  }

  /**
   * Single-packet profile / battery read (0x4A = 0x0A | 0x40; works over Bluetooth and 2.4 GHz).
   * First payload byte is battery % (0..100) per bakiakyol/aula-f75-hub and whiskey00/lumen75.
   */
  async profile(): Promise<{ battery: number | null; raw: Uint8Array } | null> {
    const [p] = await this.read(Cmd.PROFILE, Cmd.PROFILE, { retries: this.bluetooth ? 2 : 1 });
    const parsed = parseReply(p ?? null, Cmd.PROFILE);
    if (!parsed || parsed.error) return null;
    const b0 = parsed.data[0];
    const battery = b0 !== undefined && b0 <= 100 ? b0 : null;
    return { battery, raw: parsed.data.slice() };
  }

  /** Firmware & battery read (0x0B → 0x0A; AULA 2.4 GHz receivers only). */
  async version(): Promise<{ firmware: number; battery: number | null } | null> {
    const [p] = await this.read(Cmd.VERSION, Cmd.VERSION_REPLY, { retries: 1 });
    const parsed = parseReply(p ?? null, Cmd.VERSION_REPLY);
    if (!parsed || parsed.error) return null;
    return {
      firmware: parsed.data[0] ?? 0,
      battery: parsed.data[2] === 0x01 ? (parsed.data[1] ?? null) : null,
    };
  }

  /** 128-byte LED & device settings page (0x44, 10 packets, ends with 5A A5). */
  async settingsPage(): Promise<Uint8Array | null> {
    const data = await this.readPayload(Cmd.LED_PAGE, { complete: true });
    if (!data || data.length < 128) return null;
    return data.slice(0, 128);
  }

  /**
   * Six-byte model identity from the 7-byte tail of the 490-byte effect-palette table (0x49,
   * bytes 483..488; documented by bakiakyol/aula-f75-hub).
   */
  async paletteIdentity(): Promise<Uint8Array | null> {
    const data = await this.readPayload(Cmd.PALETTE_PAGE, { complete: true });
    if (!data || data.length < PALETTE_IDENTITY_OFFSET + 6) return null;
    const id = data.slice(PALETTE_IDENTITY_OFFSET, PALETTE_IDENTITY_OFFSET + 6);
    return id.some((b) => b !== 0) ? id : null;
  }
}

export interface AulaDriverOptions {
  /** Battery % already read during the 0x4A probe, avoiding a duplicate read on connect. */
  initialBattery?: number | null;
  /** How the board was identified ('identity' = 0x05 model code; 'profile' = 0x4A). */
  identifiedVia?: 'identity' | 'profile';
  /** Delay helper for Bluetooth retries (tests pass noSleep). */
  sleep?: (ms: number) => Promise<void>;
}

/** Read-only view of an AULA BY Tech keyboard over its 2.4 GHz receiver or Bluetooth link. */
export class AulaReceiverDriver extends BaseKeyboardDriver {
  readonly protocolId = AULA_RECEIVER_ID;
  readonly transport: TransportMode;
  private session: AulaReceiverSession | null = null;
  private version: { firmware: number; battery: number | null } | null = null;
  private profileBattery: number | null;
  private readonly identifiedVia: 'identity' | 'profile';
  private readonly sleep?: (ms: number) => Promise<void>;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly identity: Uint8Array,
    readonly model: ByTechModel | null,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
    opts: AulaDriverOptions = {},
  ) {
    super();
    this.transport = isBluetoothLink(group) ? 'bluetooth' : '2.4ghz';
    this.profileBattery = opts.initialBattery ?? null;
    this.identifiedVia = opts.identifiedVia ?? (identity.length >= 6 ? 'identity' : 'profile');
    this.sleep = opts.sleep;
  }

  private s(): AulaReceiverSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  async connect(): Promise<void> {
    this.session = new AulaReceiverSession(await this.open(this.iface), {
      bluetooth: this.transport === 'bluetooth',
      ...(this.sleep ? { sleep: this.sleep } : {}),
    });
    if (this.transport === 'bluetooth') {
      // Never send 0x0B over Bluetooth; 0x4A is the documented CDev3632 profile/battery read.
      if (this.profileBattery === null) {
        const prof = await this.session.profile().catch(() => null);
        this.profileBattery = prof?.battery ?? null;
      }
      return;
    }
    // 0x0B is a version read on AULA 2.4 GHz receivers only: RK's L-series receivers share
    // 3554:FA09, and on RK's platform the same byte sets the screen clock. It is sent only when
    // the keyboard's model code (0x05, a read) is a known AULA model.
    this.version = this.versionReadable ? await this.session.version().catch(() => null) : null;
    if (this.version?.battery == null && this.profileBattery === null && this.versionReadable) {
      const prof = await this.session.profile().catch(() => null);
      this.profileBattery = prof?.battery ?? null;
    }
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return getLayout(this.model?.layoutId ?? 'ak820-pro');
  }

  private get batteryLevel(): number | null {
    return this.version?.battery ?? this.profileBattery;
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: this.identifiedVia === 'identity' ? Evidence.VERIFIED : Evidence.OBSERVED,
      source:
        this.identifiedVia === 'identity'
          ? 'receiver command 0x05'
          : 'wireless profile command 0x4A',
    });
    c.battery =
      this.batteryLevel !== null
        ? feature(FeatureStatus.READ_ONLY, {
            read: 'device',
            confidence: Evidence.INFERRED,
            source:
              this.version?.battery != null
                ? 'receiver command 0x0B (one source)'
                : 'wireless profile command 0x4A (bakiakyol/aula-f75-hub, experimental)',
          })
        : feature(FeatureStatus.UNKNOWN, { confidence: Evidence.UNKNOWN });
    const cable =
      this.transport === 'bluetooth'
        ? 'Settings are changed over the USB cable; over Bluetooth OpenKey only reads (radio writes risk packet-loss corruption).'
        : 'Settings are changed over the USB cable; through the receiver OpenKey only reads.';
    c.rgb = this.model?.pageLayout
      ? feature(FeatureStatus.READ_ONLY, {
          read: 'device',
          confidence: Evidence.INFERRED,
          note: cable,
          source: 'wireless command 0x44, cable page layout',
        })
      : feature(FeatureStatus.TRANSPORT_LIMITED, { confidence: Evidence.INFERRED, note: cable });
    if (this.model?.pageLayout && this.model.effects === 'aula-fw24') {
      c.sleep = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        note: cable,
        source: 'wireless command 0x44 byte 0x18',
      });
      c.winLock = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        note: cable,
        source: 'wireless command 0x44 byte 0x0F (bakiakyol/aula-f75-hub)',
      });
    } else {
      c.sleep = feature(FeatureStatus.TRANSPORT_LIMITED, {
        confidence: Evidence.INFERRED,
        note: cable,
      });
    }
    for (const f of ['keymap', 'fnLayer', 'macros', 'perKeyRgb'] as const)
      c[f] = feature(FeatureStatus.TRANSPORT_LIMITED, {
        confidence: Evidence.INFERRED,
        note: cable,
      });
    return c;
  }

  private get linkLabel(): string {
    if (this.transport === 'bluetooth') {
      return this.group.identity.productId === AULA_PID_BT_CLASSIC
        ? 'Bluetooth 3.0'
        : 'Bluetooth 5.0';
    }
    return '2.4 GHz receiver';
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const name = this.model ? `${this.model.brand} ${this.model.model}` : 'AULA keyboard';
    const level = this.batteryLevel;
    const fields: DeviceInfo['fields'] = [];
    if (this.identity.length >= 6) {
      fields.push({
        key: 'modelCode',
        label: 'Model code',
        value: identityHex(this.identity),
        confidence: Evidence.VERIFIED,
        source: 'receiver command 0x05',
      });
    } else if (this.model) {
      fields.push({
        key: 'modelFromName',
        label: 'Model (from Bluetooth name)',
        value: name,
        confidence: Evidence.INFERRED,
        source: 'product string after 0x4A profile reply',
      });
    }
    return {
      model: `${name} (${this.linkLabel})`,
      profileId: 'aula-receiver',
      identity: this.group.identity,
      firmware: {
        version: this.version ? String(this.version.firmware) : null,
        source: this.version ? 'receiver command 0x0B' : 'not reported over Bluetooth',
        confidence: this.version ? Evidence.INFERRED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name:
          this.transport === 'bluetooth'
            ? 'AULA wireless protocol (Bluetooth, report 0x13)'
            : 'AULA receiver protocol (report 0x13)',
      },
      battery: level != null ? { level, charging: false } : null,
      fields,
      ...(this.identity.length ? { raw: { identity: toHex(this.identity) } } : {}),
    };
  }

  /** AULA's 2.4 GHz receiver identity and a model code from AULA's own table (see connect). */
  private get versionReadable(): boolean {
    return (
      this.transport !== 'bluetooth' && isAulaIdentity(this.group) && this.model?.brand === 'AULA'
    );
  }

  override async getBattery(): Promise<{ level: number; charging: boolean } | null> {
    if (this.transport === 'bluetooth') {
      const prof = await this.s().profile();
      if (prof?.battery != null) {
        this.profileBattery = prof.battery;
        return { level: prof.battery, charging: false };
      }
      return this.profileBattery != null ? { level: this.profileBattery, charging: false } : null;
    }
    if (!this.versionReadable) return null;
    const v = await this.s().version();
    if (v?.battery != null) return { level: v.battery, charging: false };
    const prof = await this.s().profile();
    if (prof?.battery != null) {
      this.profileBattery = prof.battery;
      return { level: prof.battery, charging: false };
    }
    return null;
  }

  override getRgbEffects(): EffectCatalog {
    if (!this.model?.effects) throw new ProtocolError('Effect list unknown for this model.');
    return effectCatalog(this.model);
  }

  private async readValidSettingsPage(): Promise<Uint8Array> {
    const page = await this.s().settingsPage();
    if (!page || !isValidPage(page)) {
      throw new ProtocolError(
        this.transport === 'bluetooth'
          ? 'The keyboard did not return a complete settings page over Bluetooth (packets were dropped; on macOS Bluetooth often drops multi-packet replies — use the 2.4 GHz receiver or USB cable).'
          : 'The receiver did not return a complete settings page.',
      );
    }
    return page;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const layout = this.model?.pageLayout;
    if (!layout) throw new ProtocolError('The settings layout of this model is not known.');
    const page = await this.readValidSettingsPage();
    const effect = page[layout.effect]!;
    const slot = readSlot(page, layout, effect) ?? { brightness: 0, speed: 0, color: 0 };
    const c = FIRMWARE_COLORS[slot.color] ?? FIRMWARE_COLORS[6]!;
    return {
      effect,
      brightness: slot.brightness,
      speed: slot.speed,
      colorful: slot.color === COLOR_CYCLE,
      color: { r: c[1], g: c[2], b: c[3] },
      direction: 'right',
    };
  }

  override getSettingsSchema(): SettingsSchema {
    return this.model?.effects === 'aula-fw24'
      ? { sleepTime: [{ value: 0, label: 'Never' }, ...AULA_SLEEP] }
      : {};
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const layout = this.model?.pageLayout;
    if (!layout || this.model?.effects !== 'aula-fw24')
      throw new ProtocolError('The settings layout of this model is not known.');
    const page = await this.readValidSettingsPage();
    return {
      ...(layout.sleep !== null ? { sleepTime: page[layout.sleep]! } : {}),
      disableWinKey: page[LED_WIN_LOCK_OFFSET] === 1,
    };
  }
}

export const aulaReceiverProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: AULA_RECEIVER_ID,
  manifest: {
    version: '0.2.0',
    status: 'community',
    transports: { input: ['2.4ghz', 'bluetooth'], configuration: [] },
    verification:
      'Read commands documented by independent MIT projects (CDev3632 report 0x13 over 2.4 GHz 3554:FA09 and Bluetooth 3554:FA07/FA08); descriptors verified against user diagnostic openkey-diagnostics-3554-FA07.json.',
    safety:
      'Read-only: identity (0x05), profile/battery (0x4A), version (0x0B on AULA 2.4 GHz only) and the settings page (0x44). All write, apply and factory-reset opcodes are refused by the request builder.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/pradyumnac/aula-f99-controller docs/reference/f99/protocol.md (MIT): framing, checksum, model query 0x05',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/bakiakyol/aula-f75-hub docs/protocol.md (MIT): OemDrv.exe CDev3632 report 0x13 framing, 0x4A profile/battery, 0x44 LED/settings block, Bluetooth 3554:FA07 packet-loss reassembly',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/whiskey00/lumen75 (MIT): Bluetooth 3554:FA07 (LE) & 3554:FA08 (classic) support',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/dnviti/aula-x99-pro-driver-linux PROTOCOL.md (no licence; facts only): multi-page replies, 0x0B, 0x44',
        status: Evidence.INFERRED,
      },
      {
        source: 'descriptor',
        reference:
          'Issue #18 diagnostic fixtures/diagnostics/aula-f99-5.0-3554-fa07.json: AULA-F99 5.0 (3554:FA07) exposes FF02:0002 report 0x13 19 B in/out',
        status: Evidence.OBSERVED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Read-only: settings, key maps and lighting are changed over the USB cable (258A:010C). Wireless writes are intentionally refused because radio packet loss can corrupt firmware.',
      'Over Bluetooth on macOS, multi-packet replies (0x44 settings/lighting) frequently drop frames; single-packet battery/profile (0x4A) works, or use the 2.4 GHz dongle / USB cable.',
      'Battery percentage from 0x4A / 0x0B is experimental and shown as unconfirmed.',
      'The F99 Max is not covered by any source and is not assumed to be compatible.',
    ],
    fixtures: ['fixtures/diagnostics/aula-f99-5.0-3554-fa07.json'],
    verifiedIdentities: [],
  },
  name: 'AULA wireless (2.4 GHz & Bluetooth 5.0: F75, F87, F99 …, read-only)',
  family: 'by-tech',
  priority: 41,
  supportedDevices:
    'AULA F75, F87, F99 / F99 Pro over 2.4 GHz receiver (3554:FA09) or Bluetooth (3554:FA07 / FA08)',
  supportedFirmware: 'CDev3632 wireless protocol with report 0x13',
  requiredUsagePages: [0xff02],
  requiredReports: ['output/input id 0x13 19B'],
  evidence: [
    'bakiakyol/aula-f75-hub (MIT)',
    'whiskey00/lumen75 (MIT)',
    'pradyumnac/aula-f99-controller (MIT)',
    'dnviti/aula-x99-pro-driver-linux',
  ],
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF02:0002',
        reportId: REPORT_ID,
        payloadPrefix: '05',
        purpose: 'Identity query (2.4 GHz receiver): the keyboard’s six-byte model code. A read.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF02:0002',
        reportId: REPORT_ID,
        payloadPrefix: '4A',
        purpose: 'Profile/battery query (CDev3632, Bluetooth & 2.4 GHz): one-packet read.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF02:0002',
        reportId: REPORT_ID,
        payloadPrefix: '',
        purpose: 'Reply with the model code or profile/battery and an 8-bit checksum.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent: () => ({
      auto: false,
      reason:
        'read-only identity/profile query (0x05 / 0x4A); asked first until verified on hardware',
    }),
  },
  match(group): CandidateMatch {
    const ch = findChannel(group);
    if (!ch)
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['no 19-byte report 0x13 in both directions'],
      };
    // RK's receivers use the same framing, but there 0x0B sets the screen clock (rk-m87-receiver).
    if (group.identity.vendorId === 0x258a)
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['RK receiver (258A): its 0x0B command sets the screen clock, not a read'],
      };
    const reasons = [
      ch.sizesKnown === false
        ? 'FF02:0002 vendor channel on known AULA wireless ID'
        : 'report 0x13 (19 B) in and out: AULA wireless command channel',
    ];
    let score = 40;
    if (group.identity.vendorId === AULA_VID) {
      score += 5;
      reasons.push('vendor ID 3554 (AULA wireless link, also used by other BY Tech brands)');
      if (group.identity.productId === AULA_PID_BT_LE) {
        score += 10;
        reasons.push('PID FA07: Bluetooth 5.0 (LE) link');
      } else if (group.identity.productId === AULA_PID_BT_CLASSIC) {
        score += 10;
        reasons.push('PID FA08: Bluetooth 3.0 link');
      } else if (group.identity.productId === AULA_PID_24G) {
        score += 5;
        reasons.push('PID FA09: 2.4 GHz receiver');
      }
    }
    return { applicable: true, score, reasons, rejections: [] };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const ch = findChannel(ctx.group);
    if (!ch)
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'Channel missing',
        steps: [],
        facts: {},
      };
    if (ctx.level !== 'handshake')
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'Descriptor signature only.',
        steps: [],
        facts: {},
      };

    const bt = isBluetoothLink(ctx.group);
    const session = new AulaReceiverSession(await ctx.open(ch), { bluetooth: bt });
    const steps: ProbeStep[] = [];

    const tryIdentity = async (): Promise<ProbeResult | null> => {
      const id = await session.identity().catch(() => null);
      const ok = !!id && id.some((b) => b !== 0);
      const model = ok ? modelFor(id!, 0x010c) : undefined;
      steps.push({
        name: 'identity (05)',
        status: ok ? 'pass' : 'fail',
        detail: ok ? identityHex(id!) : 'no valid reply',
        ...(id ? { raw: toHex(id) } : {}),
      });
      if (!ok) return null;
      return {
        status: 'pass',
        confidence: Evidence.OBSERVED,
        summary: `${bt ? 'Bluetooth keyboard' : 'Receiver'} answered with model code ${identityHex(id!)}${model ? ` (${model.brand} ${model.model})` : ''}`,
        steps,
        facts: {
          identifiedVia: 'identity',
          identity: identityHex(id!),
          model: model ? `${model.brand} ${model.model}` : null,
        },
        identified: true,
      };
    };

    const tryProfile = async (): Promise<ProbeResult | null> => {
      const prof = await session.profile().catch(() => null);
      const ok = !!prof;
      const model = ok ? modelFromProductName(ctx.group.identity.productName) : null;
      steps.push({
        name: 'profile (4A)',
        status: ok ? 'pass' : 'fail',
        detail: ok
          ? prof!.battery !== null
            ? `battery ${prof!.battery}%`
            : 'valid reply'
          : 'no valid reply',
        ...(prof ? { raw: toHex(prof.raw) } : {}),
      });
      if (!ok) return null;
      return {
        status: 'pass',
        confidence: Evidence.OBSERVED,
        summary: `${bt ? 'Bluetooth keyboard' : 'Wireless device'} answered profile query (0x4A)${model ? ` (${model.brand} ${model.model})` : ''}${prof!.battery !== null ? `, battery ${prof!.battery}%` : ''}`,
        steps,
        facts: {
          identifiedVia: 'profile',
          ...(prof!.battery !== null ? { battery: prof!.battery } : {}),
          ...(model ? { model: `${model.brand} ${model.model}` } : {}),
        },
        identified: true,
      };
    };

    // Over Bluetooth (3554:FA07 / FA08), 0x05 is dongle-only and gets no reply; try CDev3632 0x4A
    // first so identification succeeds in one packet. Over 2.4 GHz (3554:FA09), try 0x05 first
    // (returns the exact 6-byte model code), falling back to 0x4A if 0x05 isn't implemented.
    const result = bt
      ? ((await tryProfile()) ?? (await tryIdentity()))
      : ((await tryIdentity()) ?? (await tryProfile()));

    if (result) return result;
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: bt
        ? 'No Bluetooth reply (press a key to wake the keyboard; on macOS, Bluetooth often drops vendor replies — use the 2.4 GHz receiver or USB cable)'
        : 'No receiver answer (is the keyboard awake and in 2.4 GHz mode?)',
      steps,
      facts: {},
      identified: false,
    };
  },
  async createDriver(group, opts) {
    const ch = findChannel(group);
    if (!ch) throw new Error('AULA wireless channel missing');
    const identity = Uint8Array.from(
      String(opts.probe?.facts.identity ?? '')
        .split(' ')
        .filter(Boolean)
        .map((h) => parseInt(h, 16)),
    );
    const model =
      (identity.length >= 6 ? modelFor(identity, 0x010c) : undefined) ??
      modelFromProductName(group.identity.productName);
    const rawBattery = opts.probe?.facts.battery;
    const initialBattery = typeof rawBattery === 'number' ? rawBattery : null;
    const identifiedVia = opts.probe?.facts.identifiedVia === 'profile' ? 'profile' : 'identity';
    return new AulaReceiverDriver(
      group,
      ch,
      identity,
      model ?? null,
      async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
      {
        initialBattery,
        identifiedVia,
        ...(opts.sleep ? { sleep: opts.sleep } : {}),
      },
    );
  },
};
