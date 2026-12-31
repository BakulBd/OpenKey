import type { DeviceIdentity, Rgb } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  BRIGHTNESS_MAX,
  Cmd,
  DAREU_COOL68_VID,
  DEFAULT_PRECISION_UM,
  HEADER_BYTES,
  InfoSub,
  ParamSub,
  REPORT_BYTES,
  REPORT_ID,
} from './constants.js';
import {
  buildFrame,
  decodeLightingPayload,
  encodeLightingPayload,
  verifyFrameChecksum,
} from './codec.js';
import type { LightingState } from './codec.js';
import { factoryCodesForLayout, layoutForModel, layoutPositionMaps, modelFor } from './models.js';

export interface ByTechV3SimulatorOptions {
  identity?: DeviceIdentity;
  /** Six-byte UUID returned by `GET_INFO (82 01)`. Defaults to Dareu COOL 68 (`11 00 00 00 00 1D`). */
  uuid?: Uint8Array;
  firmwareVersion?: number;
  reportId?: number;
  usagePage?: number;
  usage?: number;
}

const DEFAULT_UUID = Uint8Array.from([0x11, 0x00, 0x00, 0x00, 0x00, 0x1d]);

/** The AULA HERO 68 HE as its owners' captures describe it. */
export const HERO_68: ByTechV3SimulatorOptions = {
  identity: { vendorId: DAREU_COOL68_VID, productId: 0x103e, productName: 'AULA HERO 68 HE' },
  uuid: Uint8Array.from([0x12, 0, 0, 0, 0, 0x10]),
  firmwareVersion: 0x0117,
  usagePage: 0xff60,
  usage: 0x61,
};

/**
 * Simulated Dareu COOL 68 (`372E:1083`) running BY Tech v3 wired firmware over Report ID 9
 * (63-byte Interrupt OUT/IN reports with one's-complement checksums).
 */
export class ByTechV3Simulator {
  readonly device: MockHidDevice;
  readonly uuid: Uint8Array;
  readonly reportId: number;
  readonly firmwareVersion: number;
  readonly commands: number[] = [];
  private readonly rateRestarts: boolean;
  private readonly simIdentity: DeviceIdentity;

  lighting: LightingState = {
    mode: 3, // Neon
    colorful: true,
    color: { r: 255, g: 0, b: 0 },
    brightness: BRIGHTNESS_MAX,
    speed: 2,
  };
  sideLight: LightingState = {
    mode: 2,
    colorful: true,
    color: { r: 0, g: 0, b: 0 },
    brightness: 4,
    speed: 2,
  };
  winLock = false;
  osModeMac = false;
  pollingLevel = 0; // 1000 Hz
  debounceEnabled = false;
  precisionDistance = DEFAULT_PRECISION_UM;
  precisionRt = DEFAULT_PRECISION_UM;
  /** Per-key RGB indexed by firmware `pos`. */
  readonly customLight = new Map<number, Rgb>();
  /** 3 layers × (pos -> 32-bit keycode). */
  readonly keymaps: Map<number, number>[] = [new Map(), new Map(), new Map()];
  /** Actuation distance (raw units) indexed by firmware `pos`. */
  readonly distance = new Map<number, { raw: number; global: number }>();
  /** Rapid Trigger indexed by firmware `pos`. */
  readonly rt = new Map<
    number,
    { enable: boolean; upRaw: number; downRaw: number; global: number }
  >();
  /** Raw macro packets received via cmd 0x05. */
  macroBlob: Uint8Array = new Uint8Array(0);
  private macroChunks: Map<number, Uint8Array> = new Map();

  constructor(opts: ByTechV3SimulatorOptions = {}) {
    this.uuid = opts.uuid ? Uint8Array.from(opts.uuid) : DEFAULT_UUID.slice();
    this.reportId = opts.reportId ?? REPORT_ID;
    this.firmwareVersion = opts.firmwareVersion ?? 0x0104; // 1.04
    this.simIdentity = opts.identity ?? {
      vendorId: DAREU_COOL68_VID,
      productId: 0x1083,
      productName: 'DAREU COOL 68',
    };
    this.resetDefaults();
    const model = modelFor(this.uuid, this.simIdentity.vendorId, this.simIdentity.productId);
    this.rateRestarts = !!model?.rateRestarts;

    this.device = new MockHidDevice(
      this.simIdentity,
      [
        {
          info: {
            collections: [
              {
                usagePage: opts.usagePage ?? 0xff00,
                usage: opts.usage ?? 0x0001,
                inputReports: [{ reportId: this.reportId, size: REPORT_BYTES }],
                outputReports: [{ reportId: this.reportId, size: REPORT_BYTES }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (id, data, ctx) => {
              if (id !== this.reportId) return;
              const reply = this.handleFrame(data);
              if (reply) ctx.emitInput(reply);
            },
          },
        },
      ],
      'usb',
      { onReset: () => this.resetDefaults() },
    );
  }

  private layout() {
    return layoutForModel(
      modelFor(this.uuid, this.simIdentity.vendorId, this.simIdentity.productId) ?? null,
    );
  }

  private resetDefaults(): void {
    const layout = this.layout();
    const factory = factoryCodesForLayout(layout);
    const { slotToPos } = layoutPositionMaps(layout);
    for (let l = 0; l < 3; l++) this.keymaps[l]!.clear();
    this.customLight.clear();
    this.distance.clear();
    this.rt.clear();
    for (const [slot, pos] of slotToPos) {
      const code = factory.get(slot) ?? 0;
      for (let l = 0; l < 3; l++) this.keymaps[l]!.set(pos, code);
      this.customLight.set(pos, { r: 255, g: 255, b: 255 });
      this.distance.set(pos, { raw: 200, global: 1 }); // 2.00 mm
      this.rt.set(pos, { enable: false, upRaw: 10, downRaw: 10, global: 1 });
    }
  }

  private resetLayer(layer: number): void {
    const layout = this.layout();
    const factory = factoryCodesForLayout(layout);
    const { slotToPos } = layoutPositionMaps(layout);
    const map = this.keymaps[layer];
    if (!map) return;
    for (const [slot, pos] of slotToPos) map.set(pos, factory.get(slot) ?? 0);
  }

  private handleFrame(frame: Uint8Array): Uint8Array | null {
    if (frame.length < REPORT_BYTES || !verifyFrameChecksum(frame, this.reportId)) return null;
    const cmd = frame[0]!;
    const sub = frame[1]!;
    const total = frame[3]!;
    const index = frame[4]!;
    const len = frame[5]!;
    const data = frame.subarray(HEADER_BYTES, HEADER_BYTES + Math.min(len, 56));
    this.commands.push(cmd);

    const reply = (payload: readonly number[] | Uint8Array = [], rTotal = 1, rIdx = 0) =>
      buildFrame({
        cmd,
        sub,
        total: rTotal,
        index: rIdx,
        data: payload,
        reportId: this.reportId,
      });

    switch (cmd) {
      case Cmd.GET_INFO:
        switch (sub) {
          case InfoSub.UUID:
            return reply(this.uuid);
          case InfoSub.FIRMWARE_VERSION:
            return reply([this.firmwareVersion & 0xff, (this.firmwareVersion >> 8) & 0xff]);
          case InfoSub.PRECISION_RT:
            return reply([this.precisionRt]);
          case InfoSub.PRECISION_DISTANCE:
            return reply([this.precisionDistance]);
          default:
            return reply([]);
        }

      case Cmd.GET_PARAM:
        switch (sub) {
          case ParamSub.LIGHTING:
            return reply(encodeLightingPayload(this.lighting));
          case ParamSub.LIGHT_EDGE:
            return reply(encodeLightingPayload(this.sideLight));
          case ParamSub.WIN_LOCK:
            return reply([this.winLock ? 1 : 0]);
          case ParamSub.OS_MODE:
            return reply([this.osModeMac ? 1 : 0]);
          case ParamSub.POLLING_LEVEL:
            return reply([this.pollingLevel]);
          case ParamSub.DEBOUNCE:
            return reply([this.debounceEnabled ? 1 : 0]);
          default:
            return reply([0]);
        }

      case Cmd.SET_PARAM:
        switch (sub) {
          case ParamSub.LIGHTING:
            this.lighting = decodeLightingPayload(data);
            return reply(encodeLightingPayload(this.lighting));
          case ParamSub.LIGHT_EDGE:
            this.sideLight = decodeLightingPayload(data);
            return reply(data);
          case ParamSub.WIN_LOCK:
            this.winLock = data[0] === 1;
            return reply([this.winLock ? 1 : 0]);
          case ParamSub.OS_MODE:
            this.osModeMac = data[0] === 1;
            return reply([this.osModeMac ? 1 : 0]);
          case ParamSub.POLLING_LEVEL:
            this.pollingLevel = data[0] ?? 0;
            if (this.rateRestarts) return null;
            return reply([this.pollingLevel]);
          case ParamSub.DEBOUNCE:
            this.debounceEnabled = data[0] === 1;
            return reply([this.debounceEnabled ? 1 : 0]);
          default:
            return reply(data);
        }

      case Cmd.GET_CUSTOM_LIGHT: {
        const out: number[] = [];
        for (let i = 0; i + 1 < data.length; i += 2) {
          const pos = (data[i]! << 8) | data[i + 1]!;
          const c = this.customLight.get(pos) ?? { r: 0, g: 0, b: 0 };
          out.push((pos >> 8) & 0xff, pos & 0xff, c.r, c.g, c.b);
        }
        return reply(out);
      }

      case Cmd.SET_CUSTOM_LIGHT: {
        for (let i = 0; i + 4 < data.length; i += 5) {
          const pos = (data[i]! << 8) | data[i + 1]!;
          this.customLight.set(pos, { r: data[i + 2]!, g: data[i + 3]!, b: data[i + 4]! });
        }
        return reply(data, total, index);
      }

      case Cmd.GET_KEYS: {
        const layerMap = this.keymaps[sub] ?? this.keymaps[0]!;
        const out: number[] = [];
        for (let i = 0; i + 1 < data.length; i += 2) {
          const pos = (data[i]! << 8) | data[i + 1]!;
          const code = (layerMap.get(pos) ?? 0) >>> 0;
          out.push(
            (pos >> 8) & 0xff,
            pos & 0xff,
            (code >>> 24) & 0xff,
            (code >>> 16) & 0xff,
            (code >>> 8) & 0xff,
            code & 0xff,
          );
        }
        return reply(out);
      }

      case Cmd.SET_KEYS: {
        const layerMap = this.keymaps[sub];
        if (layerMap) {
          for (let i = 0; i + 5 < data.length; i += 6) {
            const pos = (data[i]! << 8) | data[i + 1]!;
            const code =
              ((data[i + 2]! << 24) | (data[i + 3]! << 16) | (data[i + 4]! << 8) | data[i + 5]!) >>>
              0;
            layerMap.set(pos, code);
          }
        }
        return reply(data);
      }

      case Cmd.SET_MACRO: {
        if (index === 0) this.macroChunks.clear();
        this.macroChunks.set(index, data.slice());
        if (this.macroChunks.size === total) {
          const parts: number[] = [];
          for (let i = 0; i < total; i++) parts.push(...(this.macroChunks.get(i) ?? []));
          this.macroBlob = Uint8Array.from(parts);
        }
        return reply(data, total, index);
      }

      case Cmd.GET_DISTANCE: {
        const out: number[] = [];
        for (let i = 0; i + 1 < data.length; i += 2) {
          const pos = (data[i]! << 8) | data[i + 1]!;
          const d = this.distance.get(pos) ?? { raw: 200, global: 1 };
          out.push(
            (pos >> 8) & 0xff,
            pos & 0xff,
            (d.raw >> 8) & 0xff,
            d.raw & 0xff,
            d.global & 0xff,
          );
        }
        return reply(out);
      }

      case Cmd.SET_DISTANCE: {
        for (let i = 0; i + 4 < data.length; i += 5) {
          const pos = (data[i]! << 8) | data[i + 1]!;
          const raw = (data[i + 2]! << 8) | data[i + 3]!;
          const global = data[i + 4]!;
          this.distance.set(pos, { raw, global });
        }
        return reply(data);
      }

      case Cmd.GET_RT: {
        const out: number[] = [];
        for (let i = 0; i + 1 < data.length; i += 2) {
          const pos = (data[i]! << 8) | data[i + 1]!;
          const r = this.rt.get(pos) ?? { enable: false, upRaw: 10, downRaw: 10, global: 1 };
          out.push(
            (pos >> 8) & 0xff,
            pos & 0xff,
            r.enable ? 1 : 0,
            (r.upRaw >> 8) & 0xff,
            r.upRaw & 0xff,
            (r.downRaw >> 8) & 0xff,
            r.downRaw & 0xff,
            r.global & 0xff,
          );
        }
        return reply(out);
      }

      case Cmd.SET_RT: {
        for (let i = 0; i + 7 < data.length; i += 8) {
          const pos = (data[i]! << 8) | data[i + 1]!;
          const enable = data[i + 2]! !== 0;
          const upRaw = (data[i + 3]! << 8) | data[i + 4]!;
          const downRaw = (data[i + 5]! << 8) | data[i + 6]!;
          const global = data[i + 7]!;
          this.rt.set(pos, { enable, upRaw, downRaw, global });
        }
        return reply(data);
      }

      case Cmd.RESET_LAYER:
        if (len >= 1 && data[0] === 1) this.resetLayer(sub);
        return reply([1]);

      default:
        return null;
    }
  }
}
