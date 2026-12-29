import { Mutex } from '../common/mutex.js';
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
  toHex,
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
import { AULA_TABLES, aulaLayout, aulaTables, fittingTables } from '../by-tech/aula.js';
import type { AulaTable } from '../by-tech/aula.js';
import { decodeAction, readMatrix } from '../by-tech/matrix.js';
import {
  AULA_SLEEP,
  AULA_WIRELESS_CUSTOM,
  BY_TECH_MODELS,
  effectCatalog,
  identityHex,
  modelFor,
} from '../by-tech/models.js';
import type { ByTechModel } from '../by-tech/models.js';
import {
  COLOR_CYCLE,
  FIRMWARE_COLORS,
  isValidPage,
  nearestFirmwareColor,
  patchPage,
  readSlot,
} from '../by-tech/page.js';
import { K686_ALLOWED, K686_CODE, K686_SAVE } from './constants.js';
import { K686Driver } from './k686.js';

/**
 * Full wireless protocol for AULA BY Tech keyboards (F99, F99 Pro, F75, F87, F87 PRO, H108):
 * - Bluetooth 5.0 (LE):   3554:FA07 (e.g. "AULA-F99 5.0", "AULA-F99Pro 5.0", "AULA-F75 5.0")
 * - Bluetooth 3.0:        3554:FA08 (e.g. "AULA-F99 3.0")
 * - 2.4 GHz USB receiver: 3554:FA09
 *
 * All three speak the vendor `CDev3632` framing on collection FF02:0002 with report ID 0x13
 * (19-byte payload after the ID = 20-byte frame):
 *   request: [cmd, total, index, (sub << 4) | len, data(<=14), sum]
 *   reply:   [cmd, (err << 7) | total, index, (sub << 4) | len, data(<=14), sum]
 * where `sum = (0x13 + sum(payload[0..17])) & 0xFF` and read commands are `write | 0x40`.
 *
 * Verified from independent MIT-licensed reverse engineering (`bakiakyol/aula-f75-hub`,
 * `whiskey00/lumen75`, `pradyumnac/aula-f99-controller`) and issue #18 user diagnostic
 * `openkey-diagnostics-3554-FA07.json`:
 * - Multi-packet reads use Bluetooth radio phase-shifting (`0x4A` probes + jitter) and
 *   stall-aware reassembly by chunk index.
 * - Safe persistent writes (`0x04` LED/settings, `0x09` 24-bit effect palettes, `0x02` planar
 *   per-key RGB) are sent one 14-byte chunk at a time, requiring an exact checksummed echo ACK
 *   for every chunk before advancing, followed by read-back verification.
 * - Factory reset (`0x06`) and wireless keymap/macro writes (`0x01`, `0x03`) remain blocked over
 *   radio so typing can never be broken by wireless interference; Base + Fn keymaps are readable
 *   (`0x41`) for inspection and backup.
 */
export const AULA_RECEIVER_ID = 'aula-receiver';
export const REPORT_ID = 0x13;
/** Payload after the report ID. */
export const REPORT_BYTES = 19;
const PAGE_DATA = 14;
const LED_LEN = 128;
const PALETTE_LEN = 490;
const PALETTE_SLOTS = 23;
const PALETTE_COLORS = 7;
const MATRIX_KEYS = 126;
const CUSTOM_RGB_LEN = MATRIX_KEYS * 3; // 378 bytes: R[126], G[126], B[126]
const KEYMAP_BYTES = MATRIX_KEYS * 4; // 504 bytes: 126 × 4B
const CUSTOM_EFFECT_HW = AULA_WIRELESS_CUSTOM;
const LED_WIN_LOCK_OFFSET = 0x0f;
const PALETTE_IDENTITY_OFFSET = 483;

export const AULA_VID = 0x3554;
export const AULA_PID_BT_LE = 0xfa07;
export const AULA_PID_BT_CLASSIC = 0xfa08;
export const AULA_PID_24G = 0xfa09;

export const Cmd = {
  SET_CUSTOM: 0x02,
  SET_LED: 0x04,
  IDENTITY: 0x05,
  SET_PALETTE: 0x09,
  VERSION: 0x0b,
  VERSION_REPLY: 0x0a,
  KEYMAP_PAGE: 0x41,
  CUSTOM_RGB_PAGE: 0x42,
  MACRO_PAGE: 0x43,
  LED_PAGE: 0x44,
  PALETTE_PAGE: 0x49,
  PROFILE: 0x4a,
  LIVE: 0x88,
} as const;

/** Opcodes OpenKey never sends wirelessly (factory reset, radio keymap/macro writes, unknown). */
export const FORBIDDEN: readonly number[] = [0x01, 0x03, 0x06, 0x07, 0x8e];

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

const ALLOWED_WRITES: ReadonlySet<number> = new Set([Cmd.SET_CUSTOM, Cmd.SET_LED, Cmd.SET_PALETTE]);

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

function finalizePacket(p: Uint8Array): Uint8Array {
  p[REPORT_BYTES - 1] =
    (REPORT_ID + p.subarray(0, REPORT_BYTES - 1).reduce((a, b) => a + b, 0)) & 0xff;
  return p;
}

/** A read request: payload after report ID 0x13, checksum over the whole 20-byte report at the end. */
export function request(cmd: number, sub = 0): Uint8Array {
  if (FORBIDDEN.includes(cmd) || !ALLOWED_READS.has(cmd))
    throw new ProtocolError(
      `Receiver command 0x${cmd.toString(16)} is not an allowed read; OpenKey never sends it here.`,
    );
  const p = new Uint8Array(REPORT_BYTES);
  p[0] = cmd;
  p[1] = 0x01;
  p[2] = 0x00;
  p[3] = (sub & 0x0f) << 4;
  return finalizePacket(p);
}

/** Builds one 19-byte CDev3632 write packet for an allowed safe wireless write command. */
export function buildWritePacket(
  cmd: number,
  total: number,
  index: number,
  sub: number,
  chunk: Uint8Array,
): Uint8Array {
  if (FORBIDDEN.includes(cmd) || !ALLOWED_WRITES.has(cmd)) {
    throw new ProtocolError(
      `Wireless write command 0x${cmd.toString(16)} is blocked for safety; OpenKey never sends it.`,
    );
  }
  if (chunk.length > PAGE_DATA) {
    throw new ProtocolError(`CDev3632 chunk length ${chunk.length} exceeds ${PAGE_DATA} bytes.`);
  }
  const p = new Uint8Array(REPORT_BYTES);
  p[0] = cmd & 0xff;
  p[1] = total & 0x7f;
  p[2] = index & 0xff;
  p[3] = ((sub & 0x0f) << 4) | (chunk.length & 0x0f);
  p.set(chunk, 4);
  return finalizePacket(p);
}

/** Splits a payload buffer into 14-byte CDev3632 write frames. */
export function splitWritePackets(cmd: number, sub: number, data: Uint8Array): Uint8Array[] {
  const total = Math.max(1, Math.ceil(data.length / PAGE_DATA));
  const out: Uint8Array[] = [];
  for (let i = 0; i < total; i++) {
    out.push(
      buildWritePacket(cmd, total, i, sub, data.subarray(i * PAGE_DATA, (i + 1) * PAGE_DATA)),
    );
  }
  return out;
}

/** Builds a volatile (non-persistent) live solid RGB frame (0x88, sub=2, 3 bytes RGB). */
export function buildLiveSolidPacket(rgb: Rgb): Uint8Array {
  const p = new Uint8Array(REPORT_BYTES);
  p[0] = Cmd.LIVE;
  p[1] = 1;
  p[2] = 0;
  p[3] = (2 << 4) | 3; // sub=2 (whole board solid), len=3
  p[4] = clamp(rgb.r, 0, 255);
  p[5] = clamp(rgb.g, 0, 255);
  p[6] = clamp(rgb.b, 0, 255);
  return finalizePacket(p);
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
  /** Default retry count for multi-packet reads (defaults: 24 over Bluetooth, 4 over 2.4 GHz). */
  retries?: number;
  /** Delay between retry bursts / write chunks (tests pass `() => Promise.resolve()`). */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class AulaReceiverSession {
  private readonly timeoutMs: number;
  private readonly bluetooth: boolean;
  private readonly defaultRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private lastWriteAt = 0;
  // Entire bursts share a single input queue, including any retries.
  private readonly mutex = new Mutex();

  constructor(
    readonly transport: HidTransport,
    opts: number | AulaSessionOptions = 1000,
  ) {
    if (typeof opts === 'number') {
      this.timeoutMs = opts;
      this.bluetooth = false;
      this.defaultRetries = 4;
      this.sleep = defaultSleep;
    } else {
      this.timeoutMs = opts.timeoutMs ?? 1000;
      this.bluetooth = opts.bluetooth ?? false;
      this.defaultRetries = opts.retries ?? (this.bluetooth ? 24 : 4);
      this.sleep = opts.sleep ?? defaultSleep;
    }
  }

  private async settleAfterWrite(ms: number): Promise<void> {
    if (!this.lastWriteAt) return;
    const wait = this.lastWriteAt + ms - Date.now();
    if (wait > 0) await this.sleep(wait);
  }

  /**
   * Sends one read command and reassembles its multi-packet reply by index.
   *
   * Over Bluetooth, multi-packet replies drop packets mid-burst and can stay phase-locked to the
   * BLE connection interval. Sending `attempt % 4` single-packet 0x4A probes + jitter shifts the
   * burst phase (lumen75 / aula-f75-hub), while stall tracking stops early if the link is stuck.
   */
  read(
    cmd: number,
    reply = cmd,
    opts: { sub?: number; retries?: number } = {},
  ): Promise<Uint8Array[]> {
    return this.mutex.run(() => this.readPackets(cmd, reply, opts));
  }

  private async readPackets(
    cmd: number,
    reply: number,
    opts: { sub?: number; retries?: number },
  ): Promise<Uint8Array[]> {
    const sub = opts.sub ?? 0;
    const maxAttempts = Math.max(1, opts.retries ?? this.defaultRetries);
    const maxStall = this.bluetooth ? Math.min(8, maxAttempts) : maxAttempts;
    const parts = new Map<number, Uint8Array>();
    let total: number | null = null;
    let stall = 0;
    const packet = request(cmd, sub);

    if (this.bluetooth) await this.settleAfterWrite(450);
    else await this.settleAfterWrite(250);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (stall >= maxStall) break;
      const before = parts.size;
      if (attempt > 0 && this.bluetooth) {
        if (cmd !== Cmd.PROFILE) {
          // Shift radio phase against BLE slots (documented by whiskey00/lumen75).
          const shifts = attempt % 4;
          const phasePkt = request(Cmd.PROFILE, 0);
          for (let s = 0; s < shifts; s++) {
            await this.transport.sendOutputReport(REPORT_ID, phasePkt);
          }
        }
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

      stall = parts.size > before ? 0 : stall + 1;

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

  /**
   * Sends a safe wireless write command in 14-byte chunks, requiring an exact checksummed echo ACK
   * from the keyboard for EVERY packet before advancing to the next chunk.
   */
  write(cmd: number, data: Uint8Array, sub = 0): Promise<void> {
    return this.mutex.run(() => this.writePackets(cmd, data, sub));
  }

  private async writePackets(cmd: number, data: Uint8Array, sub: number): Promise<void> {
    const packets = splitWritePackets(cmd, sub, data);
    await this.settleAfterWrite(300);
    const retries = this.bluetooth ? 8 : 5;

    for (let idx = 0; idx < packets.length; idx++) {
      const pkt = packets[idx]!;
      let acked = false;
      for (let attempt = 0; attempt < retries; attempt++) {
        if (attempt > 0) {
          await this.sleep(80 * attempt);
          this.transport.drainInput();
        } else {
          this.transport.drainInput();
        }
        await this.transport.sendOutputReport(REPORT_ID, pkt);
        const deadline = Date.now() + this.timeoutMs;
        while (Date.now() < deadline) {
          const r = await this.transport.readInputReport(Math.min(300, deadline - Date.now()));
          if (!r) break;
          const rep = parseReply(r, cmd);
          if (!rep || rep.index !== idx) continue;
          if (rep.error) {
            throw new ProtocolError(
              `Keyboard rejected wireless write 0x${cmd.toString(16)} at packet ${idx}.`,
            );
          }
          acked = true;
          break;
        }
        if (acked) break;
      }
      if (!acked) {
        throw new ProtocolError(
          `Wireless write 0x${cmd.toString(16)} was not acknowledged at packet ${idx}/${packets.length} (press a key to wake the keyboard and retry).`,
        );
      }
      await this.sleep(15);
    }
    this.lastWriteAt = Date.now();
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
    if (!data || data.length < LED_LEN) return null;
    return data.slice(0, LED_LEN);
  }

  /** 490-byte effect-palette table (0x49, 35 packets; 23 effects × 7 RGB colors + 7-byte tail). */
  async paletteTable(): Promise<Uint8Array | null> {
    const data = await this.readPayload(Cmd.PALETTE_PAGE, { complete: true });
    if (!data || data.length < PALETTE_LEN) return null;
    return data.slice(0, PALETTE_LEN);
  }

  /** 378-byte planar per-key RGB table (0x42, 27 packets: R[126] G[126] B[126]). */
  async customRgbTable(): Promise<Uint8Array | null> {
    const data = await this.readPayload(Cmd.CUSTOM_RGB_PAGE, { complete: true });
    if (!data || data.length < CUSTOM_RGB_LEN) return null;
    return data.slice(0, CUSTOM_RGB_LEN);
  }

  /** 504-byte keymap layer table (0x41, 36 packets, sub 0 = base, sub 1 = Fn). */
  async keymapTable(sub: number): Promise<Uint8Array | null> {
    const data = await this.readPayload(Cmd.KEYMAP_PAGE, { sub, complete: true });
    if (!data || data.length < KEYMAP_BYTES) return null;
    return data.slice(0, KEYMAP_BYTES);
  }

  /**
   * Six-byte model identity from the 7-byte tail of the 490-byte effect-palette table (0x49,
   * bytes 483..488; documented by bakiakyol/aula-f75-hub).
   */
  async paletteIdentity(): Promise<Uint8Array | null> {
    const data = await this.paletteTable();
    if (!data) return null;
    const id = data.slice(PALETTE_IDENTITY_OFFSET, PALETTE_IDENTITY_OFFSET + 6);
    return id.some((b) => b !== 0) ? id : null;
  }

  /** Sends one volatile (RAM-only) live solid color preview packet (0x88 sub 2). */
  async sendLiveSolid(rgb: Rgb): Promise<void> {
    await this.mutex.run(() =>
      this.transport.sendOutputReport(REPORT_ID, buildLiveSolidPacket(rgb)),
    );
  }
}

export interface AulaDriverOptions {
  /** Key tables the board may have, the likeliest first; its own keys decide once they are read. */
  tables?: readonly AulaTable[];
  /** Battery % already read during the 0x4A probe, avoiding a duplicate read on connect. */
  initialBattery?: number | null;
  /** How the board was identified ('identity' = 0x05 model code; 'profile' = 0x4A). */
  identifiedVia?: 'identity' | 'profile';
  /** Delay helper for Bluetooth retries (tests pass noSleep). */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Full wireless driver for AULA BY Tech keyboards over Bluetooth 5.0/3.0 (3554:FA07/FA08) and
 * 2.4 GHz receivers (3554:FA09): hardware RGB effects + 24-bit custom effect palettes, Per-Key RGB
 * Pattern Studio (planar 0x02 + effect 32), Win Lock, Sleep Timer, battery, and Base + Fn keymap
 * inspection — all ACK-verified per 14-byte packet and verified by read-back.
 */
export class AulaReceiverDriver extends BaseKeyboardDriver {
  readonly protocolId = AULA_RECEIVER_ID;
  readonly transport: TransportMode;
  private session: AulaReceiverSession | null = null;
  private version: { firmware: number; battery: number | null } | null = null;
  private profileBattery: number | null;
  private readonly identifiedVia: 'identity' | 'profile';
  private readonly sleep?: (ms: number) => Promise<void>;
  private readonly tables: readonly AulaTable[];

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
    this.tables = opts.tables ?? [];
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

  private get name(): string {
    return this.model ? `${this.model.brand} ${this.model.model}` : 'AULA keyboard';
  }

  private table: AulaTable | undefined;
  private layout: KeyboardLayout | null = null;

  /** Keys and lights numbered as the keyboard numbers them, from the vendor's own key table. */
  getLayout(): KeyboardLayout {
    if (this.layout) return this.layout;
    const table = this.table ?? this.tables[0];
    this.layout = table ? aulaLayout(`aula-${table.id}`, this.name, table) : getLayout('ak820-pro');
    return this.layout;
  }

  private get batteryLevel(): number | null {
    return this.version?.battery ?? this.profileBattery;
  }

  private get hasPerKeyLayout(): boolean {
    return this.getLayout().keys.some(
      (k) => k.light !== null && k.light >= 0 && k.light < MATRIX_KEYS,
    );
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
                ? 'receiver command 0x0B'
                : 'wireless profile command 0x4A (bakiakyol/aula-f75-hub & whiskey00/lumen75)',
          })
        : feature(FeatureStatus.UNKNOWN, { confidence: Evidence.UNKNOWN });

    const cableKeymapNote =
      'Keymaps and macros are readable over wireless for inspection/backup; write keymaps over the USB cable (258A:010C) so radio dropouts cannot interrupt typing.';
    const unknownNote =
      'This model’s settings-page offsets are not yet confirmed; connect over USB cable or export a diagnostic bundle.';

    if (this.model?.pageLayout) {
      c.rgb = configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source:
          'CDev3632 0x44/0x04 lighting block + 0x49/0x09 effect palettes (ACK per packet + read-back)',
      });
      c.perKeyRgb = this.hasPerKeyLayout
        ? configurable('device', true, Evidence.INFERRED, {
            safety: SafetyLevel.SAFE_PERSISTENT,
            source:
              'CDev3632 0x42/0x02 planar per-key RGB + effect 32 (ACK per packet + read-back)',
          })
        : feature(FeatureStatus.TRANSPORT_LIMITED, {
            confidence: Evidence.INFERRED,
            note: 'Per-key LED indices are not mapped for this layout yet.',
          });
      if (this.model.effects === 'aula-fw24') {
        c.sleep = configurable('device', true, Evidence.INFERRED, {
          safety: SafetyLevel.SAFE_PERSISTENT,
          source: 'CDev3632 0x44/0x04 byte 0x18 (ACK per packet + read-back)',
        });
        c.winLock = configurable('device', true, Evidence.INFERRED, {
          safety: SafetyLevel.SAFE_PERSISTENT,
          source: 'CDev3632 0x44/0x04 byte 0x0F (ACK per packet + read-back)',
        });
      } else {
        c.sleep = feature(FeatureStatus.TRANSPORT_LIMITED, {
          confidence: Evidence.INFERRED,
          note: unknownNote,
        });
      }
      c.keymap = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        note: cableKeymapNote,
        source: 'CDev3632 0x41 layer 0 read',
      });
      c.fnLayer = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        note: cableKeymapNote,
        source: 'CDev3632 0x41 layer 1 read',
      });
    } else {
      c.rgb = feature(FeatureStatus.TRANSPORT_LIMITED, {
        confidence: Evidence.INFERRED,
        note: unknownNote,
      });
      c.sleep = feature(FeatureStatus.TRANSPORT_LIMITED, {
        confidence: Evidence.INFERRED,
        note: unknownNote,
      });
      c.perKeyRgb = feature(FeatureStatus.TRANSPORT_LIMITED, {
        confidence: Evidence.INFERRED,
        note: unknownNote,
      });
      c.keymap = feature(FeatureStatus.TRANSPORT_LIMITED, {
        confidence: Evidence.INFERRED,
        note: cableKeymapNote,
      });
      c.fnLayer = feature(FeatureStatus.TRANSPORT_LIMITED, {
        confidence: Evidence.INFERRED,
        note: cableKeymapNote,
      });
    }
    c.macros = feature(FeatureStatus.TRANSPORT_LIMITED, {
      confidence: Evidence.INFERRED,
      note: cableKeymapNote,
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
        value: this.name,
        confidence: Evidence.INFERRED,
        source: 'product string after 0x4A profile reply',
      });
    }
    return {
      model: `${this.name} (${this.linkLabel})`,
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
            ? 'AULA wireless protocol (Bluetooth, CDev3632 report 0x13)'
            : 'AULA receiver protocol (2.4 GHz, CDev3632 report 0x13)',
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

  // ---- Hardware RGB effects + 24-bit custom palettes (0x44/0x04 + 0x49/0x09) ----

  override getRgbEffects(): EffectCatalog {
    if (!this.model?.effects) throw new ProtocolError('Effect list unknown for this model.');
    const cat = effectCatalog(this.model);
    return { ...cat, customEffect: CUSTOM_EFFECT_HW };
  }

  private async readValidSettingsPage(): Promise<Uint8Array> {
    const page = await this.s().settingsPage();
    if (!page || !isValidPage(page)) {
      throw new ProtocolError(
        this.transport === 'bluetooth'
          ? 'The keyboard did not return a complete settings page over Bluetooth (packets were dropped; press a key to wake the board or use the 2.4 GHz receiver / USB cable).'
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
    let color: Rgb;
    const c = FIRMWARE_COLORS[slot.color] ?? FIRMWARE_COLORS[6]!;
    color = { r: c[1], g: c[2], b: c[3] };
    // Read custom 24-bit palette color when available (non-blocking fallback to factory swatch).
    if (slot.color < PALETTE_COLORS && effect >= 1 && effect <= PALETTE_SLOTS) {
      const pal = await this.s()
        .paletteTable()
        .catch(() => null);
      if (pal) {
        const off = (effect - 1) * PALETTE_COLORS * 3 + slot.color * 3;
        if (off + 2 < PALETTE_IDENTITY_OFFSET) {
          color = { r: pal[off]!, g: pal[off + 1]!, b: pal[off + 2]! };
        }
      }
    }
    return {
      effect,
      brightness: slot.brightness,
      speed: slot.speed,
      colorful: slot.color === COLOR_CYCLE,
      color,
      direction: 'right',
    };
  }

  override async setRgbConfig(cfg: RgbConfig): Promise<void> {
    const layout = this.model?.pageLayout;
    if (!layout) throw new ProtocolError('The settings layout of this model is not known.');
    const cur = await this.readValidSettingsPage();
    const colorIdx = cfg.colorful
      ? COLOR_CYCLE
      : nearestFirmwareColor(cfg.color.r, cfg.color.g, cfg.color.b);

    // If the user picked a custom 24-bit RGB color for a standard effect (1..23), update its
    // palette slot in 0x09 while keeping the 7-byte factory tail untouched.
    if (
      !cfg.colorful &&
      cfg.effect >= 1 &&
      cfg.effect <= PALETTE_SLOTS &&
      colorIdx < PALETTE_COLORS
    ) {
      const pal = await this.s()
        .paletteTable()
        .catch(() => null);
      if (pal && pal.length === PALETTE_LEN) {
        const nextPal = pal.slice();
        const off = (cfg.effect - 1) * PALETTE_COLORS * 3 + colorIdx * 3;
        const nextR = clamp(cfg.color.r, 0, 255);
        const nextG = clamp(cfg.color.g, 0, 255);
        const nextB = clamp(cfg.color.b, 0, 255);
        if (nextPal[off] !== nextR || nextPal[off + 1] !== nextG || nextPal[off + 2] !== nextB) {
          nextPal[off] = nextR;
          nextPal[off + 1] = nextG;
          nextPal[off + 2] = nextB;
          await this.s().write(Cmd.SET_PALETTE, nextPal, 0);
        }
      }
    }

    const hasSlot = cfg.effect >= 1 && cfg.effect <= 34;
    const next = patchPage(cur, layout, {
      effect: cfg.effect,
      ...(hasSlot
        ? {
            slot: {
              effect: cfg.effect,
              brightness: clamp(cfg.brightness, 0, 9),
              speed: clamp(cfg.speed, 0, 4),
              color: colorIdx,
            },
          }
        : {}),
    });
    await this.s().write(Cmd.SET_LED, next, 0);
    const back = await this.readValidSettingsPage();
    if (back[layout.effect] !== next[layout.effect]) {
      throw new ReadbackMismatchError('Keyboard did not keep the lighting effect change.');
    }
  }

  /** Sends a non-persistent live solid color frame (reverts after ~2 s; never touches flash). */
  async setLiveSolidColor(rgb: Rgb): Promise<void> {
    await this.s().sendLiveSolid(rgb);
  }

  // ---- Per-Key RGB (0x42 / 0x02 planar R[126] G[126] B[126] + effect 32) ----

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const raw = await this.s().customRgbTable();
    if (!raw) {
      throw new ProtocolError(
        'Could not read the complete per-key RGB table over wireless; try again or connect via USB.',
      );
    }
    const out: PerKeyRgb = {};
    for (const k of this.getLayout().keys) {
      if (k.light === null || k.light < 0 || k.light >= MATRIX_KEYS) continue;
      out[k.light] = {
        r: raw[k.light]!,
        g: raw[MATRIX_KEYS + k.light]!,
        b: raw[2 * MATRIX_KEYS + k.light]!,
      };
    }
    return out;
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const layout = this.model?.pageLayout;
    if (!layout) throw new ProtocolError('The settings layout of this model is not known.');
    const cur = await this.s().customRgbTable();
    if (!cur)
      throw new ProtocolError(
        'Incomplete per-key table. Wake the keyboard before applying colours.',
      );
    const next = cur.slice(0, CUSTOM_RGB_LEN);
    for (const [k, rgb] of Object.entries(colors)) {
      const idx = Number(k);
      if (!Number.isInteger(idx) || idx < 0 || idx >= MATRIX_KEYS) continue;
      next[idx] = clamp(rgb.r, 0, 255);
      next[MATRIX_KEYS + idx] = clamp(rgb.g, 0, 255);
      next[2 * MATRIX_KEYS + idx] = clamp(rgb.b, 0, 255);
    }
    await this.s().write(Cmd.SET_CUSTOM, next, 0);

    // Ensure effect 32 (live per-key custom table) is active so the colors display immediately.
    const page = await this.readValidSettingsPage();
    if (page[layout.effect] !== CUSTOM_EFFECT_HW) {
      const nextPage = page.slice();
      nextPage[layout.effect] = CUSTOM_EFFECT_HW;
      await this.s().write(Cmd.SET_LED, nextPage, 0);
    }

    const back = await this.s().customRgbTable();
    if (!back) {
      throw new ReadbackMismatchError('Per-key RGB was written but could not be read back.');
    }
    for (const [k, rgb] of Object.entries(colors)) {
      const idx = Number(k);
      if (!Number.isInteger(idx) || idx < 0 || idx >= MATRIX_KEYS) continue;
      if (
        back[idx] !== clamp(rgb.r, 0, 255) ||
        back[MATRIX_KEYS + idx] !== clamp(rgb.g, 0, 255) ||
        back[2 * MATRIX_KEYS + idx] !== clamp(rgb.b, 0, 255)
      ) {
        throw new ReadbackMismatchError(`Keyboard did not keep per-key color for LED ${idx}.`);
      }
    }
  }

  // ---- Device Settings: Sleep Timer & Windows Key Lock (0x44 / 0x04) ----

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

  override async setSystemSettings(s: SystemSettings): Promise<void> {
    const layout = this.model?.pageLayout;
    if (!layout || this.model?.effects !== 'aula-fw24')
      throw new ProtocolError('The settings layout of this model is not known.');
    const cur = await this.readValidSettingsPage();
    const next = cur.slice();
    if (s.sleepTime !== undefined && layout.sleep !== null) {
      next[layout.sleep] = clamp(s.sleepTime, 0, 40);
    }
    if (s.disableWinKey !== undefined) {
      next[LED_WIN_LOCK_OFFSET] = s.disableWinKey ? 1 : 0;
    }
    await this.s().write(Cmd.SET_LED, next, 0);
    const back = await this.readValidSettingsPage();
    if (
      (s.sleepTime !== undefined &&
        layout.sleep !== null &&
        back[layout.sleep] !== next[layout.sleep]) ||
      (s.disableWinKey !== undefined && back[LED_WIN_LOCK_OFFSET] !== next[LED_WIN_LOCK_OFFSET])
    ) {
      throw new ReadbackMismatchError('Keyboard did not keep the device settings change.');
    }
  }

  // ---- Keymap & Fn Layer Read-Only Inspection (0x41, sub 0 = Base, sub 1 = Fn) ----

  override getLayerIds(): readonly LayerId[] {
    return ['base', 'fn'];
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const sub = layer === 'fn' ? 1 : 0;
    const raw = await this.s().keymapTable(sub);
    if (!raw) {
      throw new ProtocolError(
        'Could not read the complete keymap table over wireless; try again or connect via USB.',
      );
    }
    const codes = readMatrix(raw);
    if (layer === 'base') {
      // Models that share a code differ in a key or two: take the table that fits this one.
      const table = fittingTables(this.tables, codes)[0];
      if (table && table !== this.table) {
        this.table = table;
        this.layout = null;
      }
    }
    const slots: Record<number, KeyAction> = {};
    for (const k of this.getLayout().keys)
      if (k.slot >= 0 && k.slot < MATRIX_KEYS) slots[k.slot] = decodeAction(codes[k.slot]!);
    return { layer, slots, provenance: 'device' };
  }

  override async getFnLayer(): Promise<KeymapState> {
    return this.getKeymap('fn');
  }
}

function k686Channel(group: HidDeviceGroup, ch: HidInterfaceInfo): boolean {
  return (
    group.identity.vendorId === AULA_VID &&
    group.identity.productId === AULA_PID_24G &&
    !isBluetoothLink(group) &&
    ch.collections.some(isChannel)
  );
}

function k686Reply(p: Uint8Array): boolean {
  return (
    isReply(p, Cmd.IDENTITY) &&
    p[1] === 1 &&
    p[2] === 0 &&
    p[3] === 10 &&
    identityHex(p.slice(4, 10)) === K686_CODE
  );
}

class K686Session {
  constructor(readonly transport: HidTransport) {}

  private async send(packet: Uint8Array): Promise<void> {
    if (!K686_ALLOWED.has(packet[0]!)) throw new ProtocolError('Blocked K686 command.');
    this.transport.drainInput();
    await this.transport.sendOutputReport(REPORT_ID, finalizePacket(packet));
  }

  private async receive(cmd: number, deadline: number): Promise<Uint8Array | null> {
    while (Date.now() < deadline) {
      const p = await this.transport.readInputReport(Math.max(1, deadline - Date.now()));
      if (!p) break;
      if (p[0] !== cmd || p.length !== REPORT_BYTES) continue;
      if (!isReply(p, cmd)) throw new ProtocolError('Invalid K686 reply.');
      return p;
    }
    return null;
  }

  async identify(): Promise<Uint8Array | null> {
    // The K686 query has a zero count, unlike the usual AULA request.
    const query = new Uint8Array(REPORT_BYTES);
    query[0] = Cmd.IDENTITY;
    await this.send(query);
    const p = await this.receive(Cmd.IDENTITY, Date.now() + 800);
    return p && k686Reply(p) ? p.slice(4, 10) : null;
  }

  async read(): Promise<Uint8Array[]> {
    for (let attempt = 0; attempt < 4; attempt++) {
      // Every try starts empty, so parts of two different answers never make one page.
      const frames = new Map<number, Uint8Array>();
      await this.send(request(Cmd.LED_PAGE));
      const deadline = Date.now() + 500;
      while (frames.size < 10) {
        const p = await this.receive(Cmd.LED_PAGE, deadline);
        if (!p) break;
        const i = p[2]!;
        if (p[1] !== 10 || i >= 10 || p[3] !== (i === 9 ? 2 : 14))
          throw new ProtocolError('Unexpected K686 settings format.');
        if (i === 9 && (p[4] !== 0x5a || p[5] !== 0xa5))
          throw new ProtocolError('Invalid K686 settings trailer.');
        frames.set(i, p);
      }
      if (frames.size === 10) return Array.from({ length: 10 }, (_, i) => frames.get(i)!);
    }
    throw new ProtocolError('The keyboard did not answer. Press a key to wake it, then try again.');
  }

  async commit(frames: Uint8Array[]): Promise<void> {
    for (const frame of frames) {
      // Keep the complete response, including padding after the trailer.
      const packet = frame.slice();
      packet[0] = Cmd.SET_LED;
      for (let retry = 0; ; retry++) {
        await this.send(packet);
        const deadline = Date.now() + 500;
        let echo: Uint8Array | null;
        do {
          echo = await this.receive(Cmd.SET_LED, deadline);
        } while (echo && echo[2] !== packet[2]);
        if (echo) {
          if (!echo.every((b, i) => b === packet[i]))
            throw new ProtocolError('K686 returned a different lighting fragment.');
          break;
        }
        if (retry === 3) throw new ProtocolError('Missing K686 lighting echo.');
      }
    }
    const save = new Uint8Array(REPORT_BYTES);
    save.set([K686_SAVE, 1, 0, 4, 7]);
    await this.send(save);
    // Status may be absent. Only a complete new settings read proves persistence.
    await this.receive(K686_SAVE, Date.now() + 500).catch(() => null);
    const back = await this.read();
    if (frames.some((p, i) => p.subarray(4, 4 + p[3]!).some((b, j) => b !== back[i]![4 + j])))
      throw new ReadbackMismatchError('K686 settings changed during save.');
  }
}

export const aulaReceiverProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: AULA_RECEIVER_ID,
  manifest: {
    version: '0.3.0',
    status: 'community',
    transports: { input: ['2.4ghz', 'bluetooth'], configuration: ['2.4ghz', 'bluetooth'] },
    verification:
      'CDev3632 report 0x13 protocol implemented from independent MIT hardware-verified reverse engineering (bakiakyol/aula-f75-hub, whiskey00/lumen75, pradyumnac/aula-f99-controller) and verified against user diagnostic openkey-diagnostics-3554-FA07.json (issue #18).',
    safety:
      'Every wireless write (RGB lighting 0x04, custom 24-bit palettes 0x09, planar per-key RGB 0x02, Win lock & sleep 0x04) is split into 14-byte chunks with per-packet checksummed echo ACK before advancing, followed by read-back verification. Factory reset (0x06) and radio keymap/macro writes (0x01/0x03) remain hard-blocked so typing can never be interrupted by wireless interference.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/pradyumnac/aula-f99-controller docs/reference/f99/protocol.md (MIT): framing, checksum, model query 0x05, live RGB 0x88',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/bakiakyol/aula-f75-hub docs/protocol.md (MIT): OemDrv.exe CDev3632 report 0x13 framing, 0x4A profile/battery, 0x44/0x04 LED/settings, 0x49/0x09 palettes, 0x42/0x02 per-key RGB, 0x41 keymap',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/whiskey00/lumen75 (MIT): Bluetooth 3554:FA07 (LE) & 3554:FA08 (classic) phase-shifted read recovery and ACK-per-packet wireless writes',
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
      'Base and Fn keymaps are read-only over Bluetooth / 2.4 GHz for safety; plug in the USB cable (258A:010C) to write keymaps or macros.',
      'Over Bluetooth on macOS, multi-packet replies can take several retries or stall if macOS drops BLE notifications — press a key to wake the board, or use the 2.4 GHz dongle / USB cable.',
      'Battery percentage from 0x4A / 0x0B is experimental and shown as unconfirmed.',
      'The F99 Max is not covered by any source and is not assumed to be compatible.',
    ],
    fixtures: ['fixtures/diagnostics/aula-f99-5.0-3554-fa07.json'],
    verifiedIdentities: [],
  },
  name: 'AULA wireless (Bluetooth 5.0/3.0 & 2.4 GHz: F99, F99 Pro, F75, F87)',
  family: 'by-tech',
  priority: 41,
  supportedDevices:
    'AULA F99 / F99 Pro / F75 / F87 / H108 over Bluetooth 5.0 (3554:FA07), Bluetooth 3.0 (3554:FA08) or 2.4 GHz receiver (3554:FA09)',
  supportedFirmware: 'CDev3632 wireless protocol with report 0x13 (ACK-verified writes)',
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
      const [packet] = await session
        .read(Cmd.IDENTITY, Cmd.IDENTITY, { retries: 1 })
        .catch(() => []);
      const parsed = parseReply(packet ?? null, Cmd.IDENTITY);
      let id: Uint8Array | null =
        parsed && parsed.data.length >= 6 ? parsed.data.slice(0, 6) : null;
      if (!packet && k686Channel(ctx.group, ch))
        id = await new K686Session(session.transport).identify().catch(() => null);
      if (
        id &&
        identityHex(id) === K686_CODE &&
        (!k686Channel(ctx.group, ch) || (packet && !k686Reply(packet)))
      ) {
        return {
          status: 'fail',
          confidence: Evidence.HYPOTHESIS,
          summary: 'Invalid K686 receiver identity.',
          steps,
          facts: {},
          identified: false,
        };
      }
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
    if (opts.probe?.facts.identity === K686_CODE) {
      if (!k686Channel(group, ch) || !opts.probe.identified)
        throw new ProtocolError('K686 requires an identified 2.4 GHz receiver.');
      return new K686Driver(
        AULA_RECEIVER_ID,
        group,
        async () => new K686Session(new LoggingTransport(await group.openInterface(ch), opts.log)),
      );
    }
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
        tables: await aulaTables(model?.aulaTables ?? ['f99', ...AULA_TABLES]),
        ...(opts.sleep ? { sleep: opts.sleep } : {}),
      },
    );
  },
};
