import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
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
  PerKeyRgb,
  Rgb,
  RgbConfig,
  StateStore,
  TransportMode,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  ROCCAT_BRIGHTNESS_MAX,
  ROCCAT_BRIGHTNESS_MIN,
  ROCCAT_EFFECTS,
  ROCCAT_LAYOUT_NAMES,
  ROCCAT_SPEED_MAX,
  ROCCAT_SPEED_MIN,
  ROCCAT_VULCAN_PROTOCOL_ID,
  RoccatMode,
  VULCAN_II_MINI_SLOT_MAP,
} from './constants.js';
import type { RoccatVulcanModel } from './models.js';

const SOURCE = 'OpenRGB RoccatVulcanKeyboardController (GPL-2.0, facts only)';
const DEFAULT_RGB: RgbConfig = {
  effect: RoccatMode.STATIC,
  color: { r: 0, g: 180, b: 255 },
  colorful: false,
  brightness: ROCCAT_BRIGHTNESS_MAX,
  speed: 6,
  direction: 'right',
};

const VULCAN_II_MINI_PID = 0x2f09;
const TB_VULCAN_II_TKL_PRO_PID = 0x5001;

export class RoccatVulcanDriver extends BaseKeyboardDriver {
  readonly protocolId = ROCCAT_VULCAN_PROTOCOL_ID;
  readonly transport: TransportMode;
  private ctrl: HidTransport | null = null;
  private led: HidTransport | null = null;
  private readonly layout: KeyboardLayout;
  private fwVersion: string | null = null;
  private fwMajor = 1;
  private fwMinor = 0;
  private hwLayoutCode = 0;
  private directActive = false;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly ctrlIface: HidInterfaceInfo,
    private readonly ledIface: HidInterfaceInfo,
    readonly modelInfo: RoccatVulcanModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    let nextIdx = 0;
    this.layout = ansiLayout({
      id: `roccat-vulcan-${modelInfo.size}`,
      name: `${modelInfo.brand} ${modelInfo.model}`,
      size: modelInfo.size === 'full' ? 'full' : 'tkl',
      rightMods: 'fn',
      light: () => nextIdx++,
      slot: () => -1,
      source:
        'Roccat / Turtle Beach Vulcan LED layout (OpenRGB RoccatVulcanKeyboardController, facts only).',
    });
  }

  private get key(): string {
    return `roccat-vulcan/${this.modelInfo.vendorId.toString(16)}-${this.modelInfo.productId.toString(16)}`;
  }

  private async sleep(ms: number): Promise<void> {
    if (this.opts.sleep) return this.opts.sleep(ms);
    await new Promise((r) => setTimeout(r, ms));
  }

  private isBigEndianDirect(): boolean {
    if (this.modelInfo.productId === VULCAN_II_MINI_PID) return false;
    return this.fwMajor >= 1 && this.fwMinor >= 16;
  }

  private async waitUntilReady(): Promise<void> {
    if (!this.ctrl) return;
    const len = this.modelInfo.protocolVersion === 2 ? 3 : 2;
    for (let i = 0; i < 40; i++) {
      const r = await this.ctrl.receiveFeatureReport(0x04, len).catch(() => null);
      if (r && r[0] === 1) return;
      await this.sleep(10);
    }
  }

  private async enableDirect(on: boolean): Promise<void> {
    if (!this.ctrl) throw new ProtocolError('Not connected');
    if (this.modelInfo.protocolVersion === 2) {
      await this.ctrl.sendFeatureReport(0x0e, new Uint8Array([0x05, on ? 1 : 0, 0x00, 0x00]));
    } else {
      await this.ctrl.sendFeatureReport(0x15, new Uint8Array([0x00, on ? 1 : 0]));
    }
    this.directActive = on;
  }

  async connect(): Promise<void> {
    this.ctrl = await this.opts.open(this.ctrlIface);
    this.led = await this.opts.open(this.ledIface);
    const infoReportId = this.modelInfo.protocolVersion === 2 ? 0x09 : 0x0f;
    const infoLen = this.modelInfo.protocolVersion === 2 ? 8 : 7;
    const raw = await this.ctrl.receiveFeatureReport(infoReportId, infoLen).catch(() => null);
    if (raw && raw.length >= 2) {
      const v = raw[1]!;
      this.fwMajor = Math.floor(v / 100);
      this.fwMinor = v % 100;
      this.fwVersion = `${this.fwMajor}.${String(this.fwMinor).padStart(2, '0')}`;
      if (raw.length >= 6) this.hwLayoutCode = raw[5]!;
    }
  }

  async disconnect(): Promise<void> {
    if (this.ctrl && this.directActive) {
      await this.enableDirect(false).catch(() => undefined);
    }
    const c = this.ctrl;
    const l = this.led;
    this.ctrl = null;
    this.led = null;
    await c?.close().catch(() => undefined);
    await l?.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const region = ROCCAT_LAYOUT_NAMES[this.hwLayoutCode] ?? `0x${this.hwLayoutCode.toString(16)}`;
    return {
      model: `${this.modelInfo.brand} ${this.modelInfo.model}`,
      profileId: this.key.replace('/', '-'),
      identity: this.group.identity,
      firmware: {
        version: this.fwVersion,
        source: `feature report 0x${this.modelInfo.protocolVersion === 2 ? '09' : '0F'}`,
        confidence: this.fwVersion ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: {
        id: ROCCAT_VULCAN_PROTOCOL_ID,
        name: `Roccat / Turtle Beach Vulcan (v${this.modelInfo.protocolVersion})`,
      },
      battery: null,
      fields: [
        {
          key: 'regionLayout',
          label: 'Hardware layout',
          value: region,
          confidence: Evidence.OBSERVED,
          source: 'Firmware info report byte 6',
        },
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: SOURCE,
    });
    c.rgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      value: 'Static, Wave, Default onboard lighting + Direct mode',
      note: 'Hardware lighting is written via feature report 0x0D (v1) or 0x11 (v2) with 16-bit LE checksum.',
    });
    if (this.modelInfo.perKey) {
      c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_VOLATILE,
        source: SOURCE,
        value: `${this.layout.keys.length} keys (direct streaming, hardware mode restored on disconnect)`,
        note: 'Direct per-key colours stream over the LED endpoint (0xA1); hardware lighting returns automatically on disconnect.',
      });
    }
    return c;
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: [...ROCCAT_EFFECTS],
      brightness: { min: ROCCAT_BRIGHTNESS_MIN, max: ROCCAT_BRIGHTNESS_MAX },
      speed: { min: ROCCAT_SPEED_MIN, max: ROCCAT_SPEED_MAX },
      customEffect: RoccatMode.DIRECT,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (await this.opts.store.get<RgbConfig>(this.key)) ?? DEFAULT_RGB;
  }

  private packModeColors(buf: Uint8Array, colors: { index: number; rgb: Rgb }[]): void {
    const m = this.modelInfo;
    const pktLen = m.modePacketLength;
    if (m.productId === TB_VULCAN_II_TKL_PRO_PID) {
      const hwLeds = Math.max(1, colors.reduce((mx, c) => Math.max(mx, c.index), 0) + 1);
      for (const c of colors) {
        const pr = 9 + c.index;
        const pg = 9 + c.index + hwLeds;
        const pb = 9 + c.index + 2 * hwLeds;
        if (pb < pktLen - 2) {
          buf[pr] = c.rgb.r;
          buf[pg] = c.rgb.g;
          buf[pb] = c.rgb.b;
        }
      }
      return;
    }
    for (const c of colors) {
      let idx = c.index;
      if (m.productId === VULCAN_II_MINI_PID) {
        if (idx >= VULCAN_II_MINI_SLOT_MAP.length) continue;
        idx = VULCAN_II_MINI_SLOT_MAP[idx]!;
      }
      const col = Math.floor(idx / m.columnLength);
      const row = idx % m.columnLength;
      const pos = col * 3 * m.columnLength + row + 9;
      if (pos + 2 * m.columnLength < pktLen - 2) {
        buf[pos] = c.rgb.r;
        buf[pos + m.columnLength] = c.rgb.g;
        buf[pos + 2 * m.columnLength] = c.rgb.b;
      }
    }
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    if (!this.ctrl) throw new ProtocolError('Not connected');
    if (config.effect === RoccatMode.DIRECT) {
      const solid: PerKeyRgb = {};
      for (const k of this.layout.keys) if (k.light !== null) solid[k.light] = config.color;
      await this.setPerKeyRgb(solid);
      await this.opts.store.set(this.key, config);
      return;
    }
    if (this.directActive) await this.enableDirect(false);

    const m = this.modelInfo;
    const pktLen = m.modePacketLength;
    const reportId = m.protocolVersion === 1 ? 0x0d : 0x11;
    const full = new Uint8Array(pktLen);
    full[0] = reportId;

    const headerLen = pktLen > 255 ? 2 : 1;
    if (headerLen === 1) {
      full[1] = pktLen & 0xff;
    } else {
      full[1] = pktLen & 0xff;
      full[2] = (pktLen >> 8) & 0xff;
    }
    const off = headerLen + 1;
    const speed = clamp(Math.round(config.speed), ROCCAT_SPEED_MIN, ROCCAT_SPEED_MAX);
    const brightness = clamp(
      Math.round(config.brightness),
      ROCCAT_BRIGHTNESS_MIN,
      ROCCAT_BRIGHTNESS_MAX,
    );

    full[off + 0] = 0x00;
    full[off + 1] = config.effect;
    full[off + 2] = speed;
    if (m.protocolVersion === 1) {
      full[off + 3] = 0x00;
      full[off + 4] = brightness;
      full[off + 5] = 0x00;
    } else {
      full[off + 3] = brightness;
      full[off + 4] = 0x00;
      full[off + 5] = 0x00;
    }
    if (m.productId === VULCAN_II_MINI_PID) {
      full[off + 0] = 0x02;
      full[off + 4] = 0xfb;
    } else if (m.productId === TB_VULCAN_II_TKL_PRO_PID) {
      full[off + 0] = 0x03;
      full[off + 4] = 0x0b;
      full[off + 5] = 0x01;
    }

    const rgb: Rgb = {
      r: clamp(Math.round(config.color.r), 0, 255),
      g: clamp(Math.round(config.color.g), 0, 255),
      b: clamp(Math.round(config.color.b), 0, 255),
    };
    const all = this.layout.keys
      .filter((k) => k.light !== null)
      .map((k) => ({ index: k.light!, rgb }));
    this.packModeColors(full, all);

    let total = 0;
    for (let i = 0; i < pktLen - 2; i++) total = (total + full[i]!) & 0xffff;
    full[pktLen - 2] = total & 0xff;
    full[pktLen - 1] = (total >> 8) & 0xff;

    await this.waitUntilReady();
    await this.ctrl.sendFeatureReport(reportId, full.subarray(1));

    if (m.productId === VULCAN_II_MINI_PID && config.effect === RoccatMode.STATIC) {
      const ka = new Uint8Array(122);
      ka[0] = 0x7b;
      ka[1] = 0x1e;
      ka[2 + 4 * 4] = 0xa4;
      ka[2 + 4 * 5] = 0xa5;
      ka[2 + 4 * 16] = 0xb0;
      ka[2 + 4 * 22] = 0xb6;
      await this.waitUntilReady();
      for (let i = 0; i < 3; i++) {
        await this.ctrl.sendFeatureReport(0x13, ka);
        await this.sleep(25);
      }
    }

    await this.opts.store.set(this.key, { ...config, brightness, speed, color: rgb });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return (await this.opts.store.get<PerKeyRgb>(`${this.key}/per-key`)) ?? {};
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.ctrl || !this.led) throw new ProtocolError('Not connected');
    if (!this.directActive) {
      await this.waitUntilReady();
      await this.enableDirect(true);
    }

    const m = this.modelInfo;
    const pktLen = m.directPacketLength;
    const pktCount = Math.ceil(pktLen / 64);
    const packets: Uint8Array[] = Array.from({ length: pktCount }, () => new Uint8Array(64));

    if (m.protocolVersion > 1) {
      for (let i = 0; i < pktCount; i++) {
        packets[i]![0] = 0xa1;
        packets[i]![1] = i + 1;
      }
    } else {
      packets[0]![0] = 0xa1;
      packets[0]![1] = 0x01;
    }

    const headerFirst = pktLen > 255 ? 4 : 3;
    if (headerFirst === 3) {
      packets[0]![2] = pktLen & 0xff;
    } else if (this.isBigEndianDirect()) {
      packets[0]![2] = (pktLen >> 8) & 0xff;
      packets[0]![3] = pktLen & 0xff;
    } else {
      packets[0]![2] = pktLen & 0xff;
      packets[0]![3] = (pktLen >> 8) & 0xff;
    }

    const dataPerPacket = 64 - headerFirst;
    const entries = Object.entries(colors).map(([idx, rgb]) => ({
      index: Number(idx),
      rgb: {
        r: clamp(Math.round(rgb.r), 0, 255),
        g: clamp(Math.round(rgb.g), 0, 255),
        b: clamp(Math.round(rgb.b), 0, 255),
      },
    }));

    const put = (offset: number, val: number) => {
      if (m.protocolVersion === 1) {
        const p = Math.floor(offset / 64);
        const b = offset % 64;
        if (p < pktCount) packets[p]![b] = val;
      } else {
        const p = Math.floor(offset / dataPerPacket);
        const b = (offset % dataPerPacket) + headerFirst;
        if (p < pktCount && b < 64) packets[p]![b] = val;
      }
    };

    if (m.productId === TB_VULCAN_II_TKL_PRO_PID) {
      const hwLeds = Math.max(1, entries.reduce((mx, c) => Math.max(mx, c.index), 0) + 1);
      for (const c of entries) {
        put(c.index, c.rgb.r);
        put(c.index + hwLeds, c.rgb.g);
        put(c.index + 2 * hwLeds, c.rgb.b);
      }
    } else {
      for (const c of entries) {
        let idx = c.index;
        if (m.productId === VULCAN_II_MINI_PID) {
          if (idx >= VULCAN_II_MINI_SLOT_MAP.length) continue;
          idx = VULCAN_II_MINI_SLOT_MAP[idx]!;
        }
        const col = Math.floor(idx / m.columnLength);
        const row = idx % m.columnLength;
        const base =
          m.protocolVersion === 1
            ? col * 3 * m.columnLength + row + headerFirst
            : col * 3 * m.columnLength + row;
        put(base, c.rgb.r);
        put(base + m.columnLength, c.rgb.g);
        put(base + 2 * m.columnLength, c.rgb.b);
      }
    }

    for (const pkt of packets) {
      await this.led.sendOutputReport(0, pkt);
    }
    this.led.drainInput();
    await this.opts.store.set(`${this.key}/per-key`, colors);
  }
}
