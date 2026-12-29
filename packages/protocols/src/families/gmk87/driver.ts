import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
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
  KeyboardLayout,
  RgbConfig,
  StateStore,
  SystemSettings,
  TftFrame,
  TftInfo,
  TransportMode,
  UploadProgress,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  GMK87_CHUNK_BYTES,
  GMK87_CONFIG_BYTES,
  GMK87_MAX_FRAMES,
  GMK87_MIN_DELAY_MS,
  GMK87_PID_WIRELESS,
  GMK87_PROTOCOL_ID,
  GMK87_REPORT_ID,
  GMK87_TFT_HEIGHT,
  GMK87_TFT_WIDTH,
  GmkCmd,
  buildGmk87Packet,
  defaultGmk87Config,
  encodeGmk87Frame,
  patchGmk87Clock,
  patchGmk87Light,
} from './codec.js';

const SRC =
  'Zuoya GMK87 protocol (gmk87-tauri-app, MIT): 0xFF1C report ID 0x04 — 240×135 RGB565BE LCD, BCD clock, 19 underglow RGB modes, Win lock';

const SNAPSHOT_KEY = 'gmk87/config-snapshot';

export class Gmk87Driver extends BaseKeyboardDriver {
  readonly protocolId = GMK87_PROTOCOL_ID;
  readonly transport: TransportMode;
  private tr: HidTransport | null = null;
  private snapshot: Uint8Array = defaultGmk87Config();
  private readonly layout: KeyboardLayout;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly store: StateStore,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
    private readonly sleepFn: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {
    super();
    this.transport = group.identity.productId === GMK87_PID_WIRELESS ? '2.4ghz' : 'usb';
    this.layout = ansiLayout({
      id: 'zuoya-gmk87',
      name: 'Zuoya GMK87 (ANSI TKL + LCD)',
      size: 'tkl',
      rightMods: 'fn',
      light: () => null,
      source: SRC,
    });
  }

  async connect(): Promise<void> {
    this.tr = await this.open(this.iface);
    const saved = await this.store.get<number[]>(SNAPSHOT_KEY);
    if (Array.isArray(saved) && saved.length === GMK87_CONFIG_BYTES) {
      this.snapshot = Uint8Array.from(saved);
    }
  }

  async disconnect(): Promise<void> {
    const t = this.tr;
    this.tr = null;
    await t?.close().catch(() => undefined);
  }

  private t(): HidTransport {
    if (!this.tr) throw new ProtocolError('Not connected');
    return this.tr;
  }

  private async sendCmd(
    cmd: number,
    payload: ArrayLike<number> = [],
    position = 0,
    expectAck = true,
  ): Promise<void> {
    const pkt = buildGmk87Packet(cmd, payload, position);
    this.t().drainInput();
    await this.t().sendOutputReport(GMK87_REPORT_ID, pkt);
    if (!expectAck) return;
    const deadline = Date.now() + 1500;
    for (;;) {
      const r = await this.t().readInputReport(Math.max(1, deadline - Date.now()));
      if (!r) throw new TimeoutError(`GMK87 did not acknowledge command 0x${cmd.toString(16)}.`);
      // WebHID strips report ID on input events (so cmd is at offset 2), while raw hidraw keeps it at offset 3.
      if (r.length >= 7 && (r[2] === cmd || r[3] === cmd || r[1] === cmd)) return;
      if (Date.now() >= deadline) {
        throw new TimeoutError(`GMK87 timed out waiting for command 0x${cmd.toString(16)}.`);
      }
    }
  }

  private async writeConfigBlock(next: Uint8Array, settleBeforeCommitMs = 0): Promise<void> {
    await this.sendCmd(GmkCmd.INIT);
    await this.sendCmd(GmkCmd.CONFIG, next);
    if (settleBeforeCommitMs > 0) await this.sleepFn(settleBeforeCommitMs);
    await this.sendCmd(GmkCmd.COMMIT);
    this.snapshot = next.slice(0, GMK87_CONFIG_BYTES);
    await this.store.set(SNAPSHOT_KEY, Array.from(this.snapshot));
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const ev = Evidence.OBSERVED;
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: ev,
      source: SRC,
    });
    c.rgb = configurable('mirror', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SRC,
      value: '19 underglow effects, brightness 0–9, speed 0–9, rainbow & RGB',
      note: 'GMK87 configuration is write-only; OpenKey keeps a local snapshot so lighting, Win lock and clock changes preserve each other.',
    });
    c.winLock = configurable('mirror', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SRC,
    });
    c.tft = configurable('none', true, ev, {
      safety: SafetyLevel.HIGH_RISK,
      source: SRC,
      value: '240×135 RGB565BE LCD',
    });
    c.tftGif = configurable('none', true, Evidence.INFERRED, {
      safety: SafetyLevel.HIGH_RISK,
      source: SRC,
      value: `up to ${GMK87_MAX_FRAMES} frames (≥${GMK87_MIN_DELAY_MS} ms delay)`,
    });
    c.tftClock = configurable('none', true, ev, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SRC,
      value: 'BCD date & 24-hour clock sync',
    });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.group.identity,
      profileId: 'zuoya-gmk87',
      model: this.transport === '2.4ghz' ? 'Zuoya GMK87 (2.4 GHz LCD)' : 'Zuoya GMK87 (Wired LCD)',
      firmware: {
        version: null,
        source: 'GMK87 write-only LCD channel',
        confidence: Evidence.OBSERVED,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'Zuoya GMK87 LCD & RGB (0xFF1C)' },
      fields: [],
    };
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: Array.from({ length: 19 }, (_, id) => ({
        id,
        name: id === 0 ? 'Static / Solid' : `Underglow effect ${id}`,
        controls: {
          color: true,
          colorful: true,
          brightness: true,
          speed: id > 0,
          direction: [],
        },
      })),
      brightness: { min: 0, max: 9 },
      speed: { min: 0, max: 9 },
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return {
      effect: clamp(this.snapshot[1] ?? 0, 0, 18),
      brightness: clamp(this.snapshot[2] ?? 9, 0, 9),
      speed: clamp(this.snapshot[3] ?? 0, 0, 9),
      colorful: (this.snapshot[5] ?? 0) !== 0,
      color: {
        r: this.snapshot[6] ?? 0xf8,
        g: this.snapshot[7] ?? 0xff,
        b: this.snapshot[8] ?? 0x00,
      },
      direction: 'right',
    };
  }

  override async setRgbConfig(cfg: RgbConfig): Promise<void> {
    const next = patchGmk87Light(this.snapshot, {
      effect: cfg.effect,
      brightness: cfg.brightness,
      speed: cfg.speed,
      rainbow: cfg.colorful,
      color: cfg.color,
    });
    await this.writeConfigBlock(next);
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    return { disableWinKey: (this.snapshot[21] ?? 0) !== 0 };
  }

  override async setSystemSettings(s: SystemSettings): Promise<void> {
    const next = this.snapshot.slice();
    if (s.disableWinKey !== undefined) next[21] = s.disableWinKey ? 1 : 0;
    await this.writeConfigBlock(next);
  }

  override async syncClock(date: Date): Promise<void> {
    const next = patchGmk87Clock(this.snapshot, date);
    next[33] = 0; // Show clock view
    await this.writeConfigBlock(next);
  }

  override async getTftInfo(): Promise<TftInfo> {
    return {
      width: GMK87_TFT_WIDTH,
      height: GMK87_TFT_HEIGHT,
      pixelFormat: 'rgb565le',
      maxFrames: GMK87_MAX_FRAMES,
      slots: 2,
      minDelayMs: GMK87_MIN_DELAY_MS,
      maxDelayMs: 65535,
      delayUnitMs: 1,
      chunkBytes: GMK87_CHUNK_BYTES,
    };
  }

  override async uploadTftImage(
    frame: TftFrame,
    onProgress?: (p: UploadProgress) => void,
    opts?: { signal?: AbortSignal },
  ): Promise<void> {
    await this.uploadTftGif([frame], onProgress, opts);
  }

  override async uploadTftGif(
    frames: readonly TftFrame[],
    onProgress?: (p: UploadProgress) => void,
    opts?: { signal?: AbortSignal },
  ): Promise<void> {
    if (!frames.length || frames.length > GMK87_MAX_FRAMES) {
      throw new ProtocolError(`GMK87 accepts 1–${GMK87_MAX_FRAMES} frames (got ${frames.length}).`);
    }
    const delayMs = Math.max(GMK87_MIN_DELAY_MS, Math.round(frames[0]!.delayMs || 100));
    const encoded = frames.map((f) => encodeGmk87Frame(f.pixels));
    const totalBytes = encoded.reduce((a, b) => a + b.length, 0);
    const totalPackets = encoded.reduce((a, b) => a + Math.ceil(b.length / GMK87_CHUNK_BYTES), 0);

    const cfg = this.snapshot.slice();
    cfg[33] = 1; // show slot 0
    cfg[34] = frames.length & 0xff;
    cfg[43] = delayMs & 0xff;
    cfg[44] = (delayMs >> 8) & 0xff;
    cfg[46] = 0xff;

    // Upload handshake per gmk87-tauri-app §11: INIT → INIT → CONFIG → 100ms → COMMIT → UPLOAD_START (0x23)
    await this.sendCmd(GmkCmd.INIT);
    await this.writeConfigBlock(cfg, 100);
    await this.sendCmd(GmkCmd.UPLOAD_START, [], 0, false);

    const stopIfCancelled = () => {
      if (opts?.signal?.aborted) throw new ProtocolError('GMK87 upload cancelled.');
    };
    let sentPackets = 0;
    let offset = 0;
    for (const buf of encoded) {
      for (let pos = 0; pos < buf.length; pos += GMK87_CHUNK_BYTES) {
        stopIfCancelled();
        const chunk = buf.subarray(pos, Math.min(buf.length, pos + GMK87_CHUNK_BYTES));
        await this.sendCmd(GmkCmd.FRAME_DATA, chunk, offset, true);
        offset += chunk.length;
        sentPackets++;
        if (sentPackets % 32 === 0 || sentPackets === totalPackets) {
          onProgress?.({
            phase: sentPackets === totalPackets ? 'done' : 'transfer',
            sent: Math.min(offset, totalBytes),
            total: totalBytes,
          });
        }
      }
    }
    stopIfCancelled();
    await this.sendCmd(GmkCmd.COMMIT);
    onProgress?.({ phase: 'done', sent: totalBytes, total: totalBytes });
  }
}
