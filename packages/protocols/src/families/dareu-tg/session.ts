import { ProtocolError, TimeoutError } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  CmdClass,
  DeviceCmd,
  FORBIDDEN_CLASSES,
  GET_CMD,
  Hdr,
  LightingCmd,
  PowerCmd,
  ProfileCmd,
  REPORT_BYTES,
  SET_CMD,
  STATUS_OK_NIBBLE,
  TG_REPORT_ID,
} from './constants.js';

export interface DareuTgSessionOptions {
  reportId?: number;
  targetId?: number;
  pollAttempts?: number;
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface TgRegionAttr {
  regionId: number;
  type: number;
  fps: number;
  matrix: [number, number];
  effectIds: number[];
}

export interface TgLightingEffect {
  effect: number;
  flag: number;
  speed: number;
  colors: Rgb[];
}

export interface TgPollingState {
  usbType: number;
  rateId: number;
}

export interface TgBatteryState {
  status: number;
  level: number;
  maxLevel: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const MULTI_BLOCK = 48;

/**
 * Serialized 64-byte Feature Report command session for Dareu TG / HS keyboards (`VID 0x260D`).
 * Sends a feature report and polls `receiveFeatureReport` until the status nibble reports `2` (OK).
 */
export class DareuTgSession {
  private queue: Promise<unknown> = Promise.resolve();
  readonly reportId: number;
  private readonly targetId: number;
  private readonly pollAttempts: number;
  private readonly delayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly transport: HidTransport,
    opts: DareuTgSessionOptions = {},
  ) {
    this.reportId = opts.reportId ?? TG_REPORT_ID;
    this.targetId = opts.targetId ?? 0;
    this.pollAttempts = opts.pollAttempts ?? 20;
    this.delayMs = opts.delayMs ?? 10;
    this.sleep = opts.sleep ?? defaultSleep;
  }

  /** Builds a 64-byte Dareu TG command buffer. */
  buildPacket(
    cmdClass: number,
    command: number,
    payload: readonly number[] = [],
    profileId = 0,
    sizeField = payload.length,
  ): Uint8Array {
    if (FORBIDDEN_CLASSES.has(cmdClass))
      throw new ProtocolError(
        `Dareu TG class ${cmdClass} (DFU/test/flash) is never sent by OpenKey.`,
      );
    if (cmdClass === CmdClass.DEVICE && (command & 0x7f) === DeviceCmd.RESET)
      throw new ProtocolError('Dareu TG factory reset is never sent by OpenKey.');
    if (cmdClass === CmdClass.PROFILE && (command & 0x7f) === ProfileCmd.RESET)
      throw new ProtocolError('Dareu TG profile reset is never sent by OpenKey.');

    const buf = new Uint8Array(REPORT_BYTES);
    buf[Hdr.STATUS] = this.targetId & 0xff;
    buf[Hdr.SIZE] = sizeField & 0xff;
    buf[Hdr.CLASS] = cmdClass & 0xff;
    buf[Hdr.COMMAND] = command & 0xff;
    buf[Hdr.PROFILE] = profileId & 0xff;
    for (let i = 0; i < Math.min(payload.length, REPORT_BYTES - Hdr.PAYLOAD); i++)
      buf[Hdr.PAYLOAD + i] = payload[i]! & 0xff;
    return buf;
  }

  /** Sends one command feature report and polls for a status-OK (low nibble 2) reply. */
  command(
    cmdClass: number,
    command: number,
    payload: readonly number[] = [],
    profileId = 0,
    sizeField = payload.length,
  ): Promise<Uint8Array> {
    const run = async (): Promise<Uint8Array> => {
      const req = this.buildPacket(cmdClass, command, payload, profileId, sizeField);
      await this.transport.sendFeatureReport(this.reportId, req);
      for (let i = 0; i < this.pollAttempts; i++) {
        const reply = await this.transport.receiveFeatureReport(this.reportId, REPORT_BYTES);
        if (reply.length >= REPORT_BYTES && (reply[Hdr.STATUS]! & 0x0f) === STATUS_OK_NIBBLE)
          return reply;
        if (this.delayMs > 0) await this.sleep(this.delayMs);
      }
      throw new TimeoutError(
        `Dareu TG command class=${cmdClass} cmd=0x${command.toString(16)} did not complete.`,
      );
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** `CLASS_DEVICE | DEV_CMD_FW_VER | GET_CMD`: 24-bit big-endian firmware version. */
  async getFirmwareVersion(): Promise<number> {
    const r = await this.command(CmdClass.DEVICE, DeviceCmd.FW_VER | GET_CMD, [], 0, 3);
    return ((r[Hdr.PAYLOAD]! << 16) | (r[Hdr.PAYLOAD + 1]! << 8) | r[Hdr.PAYLOAD + 2]!) >>> 0;
  }

  /** `CLASS_PROFILE | PFL_CMD_ACTIVE | GET_CMD`: active 1-based profile ID. */
  async getActiveProfileId(): Promise<number> {
    const r = await this.command(CmdClass.PROFILE, ProfileCmd.ACTIVE | GET_CMD, [], 0, 0);
    return r[Hdr.PROFILE] || 1;
  }

  /** `CLASS_LIGHTING | LED_CMD_ID_LIST | GET_CMD`: multi-packet list of LED region IDs. */
  async getLedRegionIds(): Promise<number[]> {
    const head = await this.command(CmdClass.LIGHTING, LightingCmd.ID_LIST | GET_CMD, [], 0, 1);
    const total = head[Hdr.PAYLOAD] ?? 0;
    if (total === 0) return [];
    const out: number[] = [];
    let offset = 0;
    while (offset < total) {
      const len = Math.min(MULTI_BLOCK, total - offset);
      const r = await this.command(
        CmdClass.LIGHTING,
        LightingCmd.ID_LIST | GET_CMD,
        [total, offset],
        0,
        len + 2,
      );
      for (let i = 0; i < len; i++) out.push(r[Hdr.PAYLOAD + 2 + i]!);
      offset += len;
    }
    return out;
  }

  /** `CLASS_LIGHTING | LED_CMD_ATTRIBUTE | GET_CMD`: region type, FPS, matrix, supported effects. */
  async getLedRegionAttribute(regionId: number): Promise<TgRegionAttr> {
    const r = await this.command(
      CmdClass.LIGHTING,
      LightingCmd.ATTRIBUTE | GET_CMD,
      [regionId],
      0,
      1,
    );
    const count = Math.min(r[Hdr.PAYLOAD + 5] ?? 0, REPORT_BYTES - (Hdr.PAYLOAD + 6));
    const effectIds: number[] = [];
    for (let i = 0; i < count; i++) {
      const id = r[Hdr.PAYLOAD + 6 + i]!;
      // CustomFrame1..5 (13..17) and StreamingFrame (18) are excluded from the effect selector.
      if (id < 13 || id > 18) effectIds.push(id);
    }
    return {
      regionId,
      type: r[Hdr.PAYLOAD + 1]!,
      fps: r[Hdr.PAYLOAD + 2]!,
      matrix: [r[Hdr.PAYLOAD + 3]!, r[Hdr.PAYLOAD + 4]!],
      effectIds,
    };
  }

  /** `CLASS_LIGHTING | LED_CMD_EFFECT | GET_CMD`: active effect, flag, speed, and color list. */
  async getLightingEffect(profileId: number, regionId: number): Promise<TgLightingEffect> {
    const r = await this.command(
      CmdClass.LIGHTING,
      LightingCmd.EFFECT | GET_CMD,
      [regionId],
      profileId,
      1,
    );
    const effect = r[Hdr.PAYLOAD + 1]!;
    const flag = r[Hdr.PAYLOAD + 2]!;
    const speed = r[Hdr.PAYLOAD + 3]!;
    const count = Math.min(r[Hdr.PAYLOAD + 4] ?? 0, 16);
    const colors: Rgb[] = [];
    for (let i = 0; i < count; i++) {
      const base = Hdr.PAYLOAD + 5 + i * 3;
      colors.push({ r: r[base]!, g: r[base + 1]!, b: r[base + 2]! });
    }
    return { effect, flag, speed, colors };
  }

  /** `CLASS_LIGHTING | LED_CMD_EFFECT | SET_CMD`: writes effect, flag, speed, and color list. */
  async setLightingEffect(
    profileId: number,
    regionId: number,
    cfg: TgLightingEffect,
  ): Promise<void> {
    const payload = [regionId, cfg.effect, cfg.flag, cfg.speed, cfg.colors.length];
    for (const c of cfg.colors) payload.push(c.r & 0xff, c.g & 0xff, c.b & 0xff);
    await this.command(
      CmdClass.LIGHTING,
      LightingCmd.EFFECT | SET_CMD,
      payload,
      profileId,
      payload.length,
    );
  }

  /** `CLASS_LIGHTING | LED_CMD_BRIGHTNESS | GET_CMD / SET_CMD`: raw 0..255 brightness. */
  async getLightingBrightness(profileId: number, regionId: number): Promise<number> {
    const r = await this.command(
      CmdClass.LIGHTING,
      LightingCmd.BRIGHTNESS | GET_CMD,
      [regionId],
      profileId,
      2,
    );
    return r[Hdr.PAYLOAD + 1]!;
  }

  async setLightingBrightness(
    profileId: number,
    regionId: number,
    brightness: number,
  ): Promise<void> {
    await this.command(
      CmdClass.LIGHTING,
      LightingCmd.BRIGHTNESS | SET_CMD,
      [regionId, brightness & 0xff],
      profileId,
      2,
    );
  }

  /** `CLASS_DEVICE | DEV_CMD_POLLING_PERIOD | GET_CMD / SET_CMD`. */
  async getPollingRate(profileId: number): Promise<TgPollingState> {
    const r = await this.command(
      CmdClass.DEVICE,
      DeviceCmd.POLLING_PERIOD | GET_CMD,
      [],
      profileId,
      2,
    );
    return { usbType: r[Hdr.PAYLOAD]!, rateId: r[Hdr.PAYLOAD + 1]! };
  }

  async setPollingRate(profileId: number, usbType: number, rateId: number): Promise<void> {
    await this.command(
      CmdClass.DEVICE,
      DeviceCmd.POLLING_PERIOD | SET_CMD,
      [usbType & 0xff, rateId & 0xff],
      profileId,
      2,
    );
  }

  /** `CLASS_POWER | PWR_CMD_BAT_STATUS | GET_CMD`. */
  async getBatteryStatus(): Promise<TgBatteryState> {
    const r = await this.command(CmdClass.POWER, PowerCmd.BAT_STATUS | GET_CMD, [], 0, 3);
    return {
      status: r[Hdr.PAYLOAD]!,
      level: r[Hdr.PAYLOAD + 1]!,
      maxLevel: r[Hdr.PAYLOAD + 2] || 100,
    };
  }

  /** `CLASS_POWER | PWR_CMD_TIME_2_SLEEP | GET_CMD / SET_CMD`. */
  async getTimeToSleep(profileId: number): Promise<number> {
    const r = await this.command(CmdClass.POWER, PowerCmd.TIME_2_SLEEP | GET_CMD, [], profileId, 3);
    if (r[Hdr.PAYLOAD] === 0) return 0;
    return ((r[Hdr.PAYLOAD + 1]! << 8) | r[Hdr.PAYLOAD + 2]!) & 0xffff;
  }

  async setTimeToSleep(profileId: number, seconds: number): Promise<void> {
    const sec = Math.max(0, Math.min(0xffff, Math.round(seconds)));
    const control = sec > 0 ? 1 : 0;
    await this.command(
      CmdClass.POWER,
      PowerCmd.TIME_2_SLEEP | SET_CMD,
      [control, (sec >> 8) & 0xff, sec & 0xff],
      profileId,
      3,
    );
  }
}
