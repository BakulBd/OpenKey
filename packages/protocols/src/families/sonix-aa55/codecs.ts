import {
  ProtocolError,
  clamp,
  modifierBitForUsage,
  planeDirection,
  u16le,
  usageName,
} from '@openkey/core';
import type {
  Direction,
  PlaneDirection,
  KeyAction,
  Macro,
  MacroEvent,
  RgbConfig,
} from '@openkey/core';
import { Page, decodeCommonSlot, encodeCommonSlot } from '../common/key-slot.js';
import type { Slot } from '../common/key-slot.js';
import {
  AA55_POLLING_RATES,
  DEFAULT_MACRO_SPACE,
  LED_EFFECT_BYTES,
  MACRO_INDEX_BYTES,
  MACRO_SLOTS,
  MAGNETIC_RT_BYTES,
  MAGNETIC_RT_SLOTS,
} from './constants.js';

/** `_n`: GET_DEVICE_INFO, 48 bytes. */
export interface Aa55DeviceInfo {
  romSize: number;
  /** Bytes for macros. Some firmware fills this field with an unrelated number: see `macroSpaceValid`. */
  macroSpaceSize: number;
  /** Byte 1 = 1: the web driver trusts `macroSpaceSize`. */
  macroSpaceValid: boolean;
  vid: number;
  pid: number;
  version: string;
  sensor: number;
  manufacturer: number;
  product: number;
  workMode: number;
  batteryLevel: number;
  chargeStatus: number;
  currentProfile: number;
  axisInfo: number;
  tftMaxFrames: number;
  gifMaxFrames: number;
  ledMaxFrames: number;
  tftDirection: number;
  rtPrecision: number;
  frameVersion: number;
  lightingVersion: number;
  /** 1 while the keyboard waits for a firmware update: nothing else can be read then. */
  firmwareStatus: number;
  /** 1 = the screen wants the two bytes of each RGB565 pixel the other way round. */
  tftColorByteOrder: number;
}

/** `sensor` values of devices that are not keyboards (web driver: mouse, hub). */
export const SENSOR_MOUSE = 0xfffe;
export const SENSOR_HUB = 0xfffd;
/** `tftDirection`: no screen fitted, or one mounted on its side (width and height swap). */
export const TFT_NONE = 0xff;
export const TFT_PORTRAIT = 1;

export function decodeDeviceInfo(n: Uint8Array): Aa55DeviceInfo {
  const v = ((n[8]! & 15) + ((n[8]! & 240) >> 4) * 10 + n[9]! * 100) / 100;
  return {
    romSize: n[0]!,
    macroSpaceSize: u16le(n, 2),
    macroSpaceValid: n[1] === 1,
    vid: u16le(n, 4),
    pid: u16le(n, 6),
    version: v.toFixed(2),
    sensor: u16le(n, 10),
    manufacturer: u16le(n, 12),
    product: u16le(n, 14),
    workMode: n[16]!,
    batteryLevel: n[17]!,
    chargeStatus: n[18]!,
    currentProfile: n[19]!,
    axisInfo: u16le(n, 20),
    tftMaxFrames: u16le(n, 22),
    gifMaxFrames: u16le(n, 24),
    ledMaxFrames: u16le(n, 26),
    tftDirection: n[28]!,
    rtPrecision: n[29]!,
    frameVersion: n[30]!,
    lightingVersion: n[31]!,
    firmwareStatus: n[32]!,
    tftColorByteOrder: n[35]!,
  };
}

/** `wn`/`bd`: game-mode/settings struct, 56 bytes. */
export interface Aa55GameMode {
  gameMode: number;
  fnSwitch: number;
  sleepTime: number;
  keyDelay: number;
  reportRate: number;
  systemMode: number;
  tftDisplayTime: number;
  topDeadZone: number;
  bottomDeadZone: number;
  stabilityMode: number;
  autoCalibration: number;
  singleKeyWakeup: number;
  pushButtonMode: number;
  nkroSwitch: number;
  wirelessReportRate: number;
  /** Bytes OpenKey does not interpret, preserved on write. */
  raw: number[];
}

export function decodeGameMode(m: Uint8Array): Aa55GameMode {
  return {
    gameMode: m[1]!,
    fnSwitch: m[2]!,
    sleepTime: m[3]!,
    keyDelay: m[4]!,
    reportRate: m[5]!,
    systemMode: m[6]!,
    tftDisplayTime: m[7]!,
    topDeadZone: m[8]! / 100,
    bottomDeadZone: m[9]! / 100,
    stabilityMode: m[11]!,
    autoCalibration: m[14]!,
    singleKeyWakeup: m[15]!,
    pushButtonMode: m[16]!,
    nkroSwitch: m[17]!,
    wirelessReportRate: u16le(m, 18),
    raw: Array.from(m),
  };
}

export function encodeGameMode(g: Aa55GameMode): Uint8Array {
  // Start from the bytes read from the device so unknown fields survive.
  const n = Uint8Array.from(g.raw.length === 56 ? g.raw : new Array(56).fill(0));
  n[1] = g.gameMode;
  n[2] = g.fnSwitch;
  n[3] = g.sleepTime;
  n[4] = g.keyDelay;
  n[5] = g.reportRate;
  n[6] = g.systemMode;
  n[7] = g.tftDisplayTime;
  n[8] = Math.round(g.topDeadZone * 100);
  n[9] = Math.round(g.bottomDeadZone * 100);
  n[11] = g.stabilityMode;
  n[14] = g.autoCalibration;
  n[15] = g.singleKeyWakeup;
  n[16] = g.pushButtonMode;
  n[17] = g.nkroSwitch;
  n[18] = g.wirelessReportRate & 0xff;
  n[19] = (g.wirelessReportRate >> 8) & 0xff;
  return n;
}

export function aa55CodeToHz(code: number): number | undefined {
  return AA55_POLLING_RATES.find((p) => p.code === code)?.hz;
}

export function aa55HzToCode(hz: number): number | undefined {
  return AA55_POLLING_RATES.find((p) => p.hz === hz)?.code;
}

/** One key slot in AJAZZ's 1024-byte Hall-effect actuation/RT block (cmd 23 / 39). */
export interface Aa55MagneticEntry {
  axisType: number;
  /** Rapid Trigger works over the whole travel instead of only below the actuation point. */
  isWholeFast: boolean;
  isRampageMode: boolean;
  /** The flag bits OpenKey does not name, kept as they are. */
  otherFlags?: number;
  /** Actuation point in millimetres (e.g. 1.80). */
  triggerKeyStroke: number;
  /** Rapid Trigger press sensitivity in millimetres (e.g. 0.20). */
  pressRT: number;
  /** Rapid Trigger release sensitivity in millimetres (e.g. 0.20). */
  releaseRT: number;
}

/** Rapid Trigger is on when either sensitivity is set; the flags only change how it behaves. */
export const rtOn = (e: Aa55MagneticEntry) => e.pressRT > 0 || e.releaseRT > 0;

export interface Aa55Actuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}

const MAX_TRAVEL_MM = 4.0;

/** Converts millimetres (0..4.0 mm) to the 0..255 ActuationStudio scale. */
export function aa55MmToScale255(mm: number): number {
  if (mm <= 0) return 0;
  const bounded = Math.max(0, Math.min(MAX_TRAVEL_MM, mm));
  return clamp(Math.round((bounded * 255) / MAX_TRAVEL_MM), 1, 255);
}

/** Converts 0..255 ActuationStudio scale to millimetres (rounded to 0.01 mm). */
export function scale255ToAa55Mm(v: number): number {
  if (v <= 0) return 0;
  const bounded = Math.max(0, Math.min(255, v));
  return Math.round(((bounded * MAX_TRAVEL_MM) / 255) * 100) / 100;
}

export function decodeMagneticAxisRt(raw: Uint8Array, rtPrecision = 0): Aa55MagneticEntry[] {
  const rtDiv = rtPrecision > 0 ? 1000 : 100;
  const strokeDiv = rtPrecision === 2 ? 1000 : 100;
  const out: Aa55MagneticEntry[] = [];
  for (let i = 0; i < MAGNETIC_RT_SLOTS; i++) {
    const t = i * 8;
    const flags = raw[t + 1] ?? 0;
    const stroke = u16le(raw, t + 2);
    const press = u16le(raw, t + 4);
    const release = u16le(raw, t + 6);
    out.push({
      axisType: raw[t] ?? 0,
      isWholeFast: (flags & 1) !== 0,
      isRampageMode: (flags & 2) !== 0,
      ...(flags & ~3 ? { otherFlags: flags & ~3 } : {}),
      triggerKeyStroke: stroke / strokeDiv,
      pressRT: press / rtDiv,
      releaseRT: release / rtDiv,
    });
  }
  return out;
}

export function encodeMagneticAxisRt(
  entries: readonly Aa55MagneticEntry[],
  rtPrecision = 0,
): Uint8Array {
  const rtDiv = rtPrecision > 0 ? 1000 : 100;
  const strokeDiv = rtPrecision === 2 ? 1000 : 100;
  const out = new Uint8Array(MAGNETIC_RT_BYTES);
  for (let i = 0; i < MAGNETIC_RT_SLOTS && i < entries.length; i++) {
    const e = entries[i]!;
    const t = i * 8;
    let flags = e.otherFlags ?? 0;
    if (e.isWholeFast) flags |= 1;
    if (e.isRampageMode) flags |= 2;
    const stroke = clamp(Math.round(e.triggerKeyStroke * strokeDiv), 0, 0xffff);
    const press = clamp(Math.round(e.pressRT * rtDiv), 0, 0xffff);
    const release = clamp(Math.round(e.releaseRT * rtDiv), 0, 0xffff);
    out[t] = e.axisType & 0xff;
    out[t + 1] = flags;
    out[t + 2] = stroke & 0xff;
    out[t + 3] = (stroke >> 8) & 0xff;
    out[t + 4] = press & 0xff;
    out[t + 5] = (press >> 8) & 0xff;
    out[t + 6] = release & 0xff;
    out[t + 7] = (release >> 8) & 0xff;
  }
  return out;
}

/** True when a 1024-byte `GET_MAGNETIC_AXIS_RT` reply contains at least 8 plausible key actuation points. */
export function hasValidMagneticRt(raw: Uint8Array | null, rtPrecision = 0): boolean {
  if (!raw || raw.length < MAGNETIC_RT_BYTES) return false;
  const entries = decodeMagneticAxisRt(raw, rtPrecision);
  let plausible = 0;
  for (const e of entries) {
    if (e.triggerKeyStroke >= 0.05 && e.triggerKeyStroke <= 4.5) plausible++;
  }
  return plausible >= 8;
}

/** `Fn`/`zd`: LED effect, 16 bytes. Byte 4 (driverSetting) is always written as 0xFF. */
export const LED_OFFSETS = {
  mode: 0,
  r: 1,
  g: 2,
  b: 3,
  driverSetting: 4,
  r2: 5,
  g2: 6,
  b2: 7,
  colorMode: 8,
  brightness: 9,
  speed: 10,
  direction: 11,
  effectModeType: 12,
} as const;
/** Direction values of the online driver's lighting page (also in two hardware-tested projects). */
export const AA55_DIRECTIONS: Record<PlaneDirection, number> = {
  right: 0,
  left: 1,
  up: 2,
  down: 3,
};

export function encodeLedEffect(
  c: RgbConfig,
  /** The block read before: the fields OpenKey does not edit are written back from it. */
  base?: Uint8Array,
): Uint8Array {
  const n = new Uint8Array(LED_EFFECT_BYTES);
  if (base) n.set(base.subarray(0, LED_EFFECT_BYTES));
  n[0] = c.effect;
  n[1] = clamp(c.color.r, 0, 255);
  n[2] = clamp(c.color.g, 0, 255);
  n[3] = clamp(c.color.b, 0, 255);
  n[4] = 0xff;
  n[8] = c.colorful ? 1 : 0;
  n[9] = c.brightness;
  n[10] = c.speed;
  n[11] = AA55_DIRECTIONS[planeDirection(c.direction)];
  n[14] = 0xaa;
  n[15] = 0x55;
  return n;
}

export function decodeLedEffect(m: Uint8Array): RgbConfig {
  const direction =
    (Object.entries(AA55_DIRECTIONS) as [Direction, number][]).find(([, v]) => v === m[11])?.[0] ??
    'right';
  return {
    effect: m[0]!,
    color: { r: m[1]!, g: m[2]!, b: m[3]! },
    colorful: m[8]! !== 0,
    brightness: m[9]!,
    speed: m[10]!,
    direction,
  };
}

/** Function pages: `FUNC` (13) with a 24-bit number, and page ≥ 0x80 on newer firmware. */
export const isFunctionSlot = (b: ArrayLike<number>) => b[0] === Page.FUNC || (b[0] ?? 0) >= 0x80;

/** A function slot as one number, the way `special` actions carry it. */
export const slotCode = (b: ArrayLike<number>) =>
  (((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0) as number;

export const codeSlot = (code: number): Slot => [
  (code >>> 24) & 0xff,
  (code >>> 16) & 0xff,
  (code >>> 8) & 0xff,
  code & 0xff,
];

export const SOCD_MODES = { 'key-a': 1, 'key-b': 2, 'last-input': 3, neutral: 4 } as const;
export type SocdMode = keyof typeof SOCD_MODES;
const SOCD_TEXT = ['', 'first key wins', 'second key wins', 'last key wins', 'both cancel'];

/** What a page OpenKey shows but does not edit does. */
function pageLabel(b: readonly number[]): string | undefined {
  const [page, p1 = 0, p2 = 0, p3 = 0] = b;
  const pair = `${usageName(0x07, p2)} + ${usageName(0x07, p3)}`;
  if (page === Page.SOCD) return `SOCD ${pair} (${SOCD_TEXT[p1] ?? `mode ${p1}`})`;
  if (page === Page.RS) return `SOCD ${pair} (deeper key wins)`;
  if (page === Page.DKS) return `Dynamic keystroke ${p1 + 1}`;
  if (page === Page.MPT) return 'Multi-point trigger';
  return undefined;
}

/**
 * Online-family slot codec. `advanced` lists the advanced pages the board's web driver offers: a
 * tap/hold (MT), toggle (TGL) or combination (CB) key is encoded only where the firmware has it.
 */
export function encodeSlotAa55(a: KeyAction, advanced: readonly string[] = []): Slot {
  switch (a.kind) {
    case 'disabled':
      // The keyboard page without a key: the only "nothing" the format can express.
      return [Page.KEYBOARD, 0, 0, 0];
    case 'keyboard': {
      if (a.modifiers === 0) return [Page.KEYBOARD, 0, a.usage, 0];
      const held = Array.from({ length: 8 }, (_, i) => i).filter((i) => a.modifiers & (1 << i));
      if (advanced.includes('CB') && a.usage && held.length <= 2)
        return [Page.CB, 0xe0 + held[0]!, held[1] === undefined ? 0 : 0xe0 + held[1], a.usage];
      return [Page.KEYBOARD, a.modifiers & 0xff, a.usage & 0xff, 0];
    }
    case 'tap-hold':
      if (advanced.includes('MT'))
        return [Page.MT, a.hold & 0xff, a.tap & 0xff, clamp(Math.round(a.ms / 10), 1, 100)];
      break;
    case 'key-toggle':
      if (advanced.includes('TGL')) return [Page.TGL, a.usage & 0xff, 0, 0];
      break;
    case 'special': {
      const s = codeSlot(a.code);
      if (isFunctionSlot(s)) return s;
      break;
    }
    default: {
      const s = encodeCommonSlot(a);
      if (s) return s;
    }
  }
  throw new ProtocolError(`Key action "${a.kind}" is not available on this keyboard`);
}

/** `functionName` names a function code for display, or returns undefined for an unknown one. */
export function decodeSlotAa55(
  bytes: ArrayLike<number>,
  functionName: (code: number) => string | undefined = () => undefined,
): KeyAction {
  const b = Array.from(bytes).slice(0, 4);
  const [page = 0, p1 = 0, p2 = 0, p3 = 0] = b;
  if (page === Page.KEYBOARD && !p1 && !p2 && !p3) return { kind: 'disabled' };
  if (page === Page.MT) return { kind: 'tap-hold', hold: p1, tap: p2, ms: p3 * 10 };
  if (page === Page.TGL && !p2 && !p3) return { kind: 'key-toggle', usage: p1 };
  if (page === Page.CB) {
    const bits = [p1, p2].filter(Boolean).map(modifierBitForUsage);
    if (bits.length && bits.every((x) => x !== undefined))
      return { kind: 'keyboard', usage: p3, modifiers: bits.reduce<number>((m, x) => m | x!, 0) };
  }
  if (isFunctionSlot(b)) {
    const code = slotCode(b);
    return { kind: 'special', code, label: functionName(code) ?? 'Keyboard function' };
  }
  const label = pageLabel(b);
  return decodeCommonSlot(b) ?? { kind: 'raw', bytes: b, ...(label ? { label } : {}) };
}

/** The macro space to respect: the web driver's 512 bytes unless the keyboard's own number is valid. */
export const macroSpace = (info: Aa55DeviceInfo, boardTrusts: boolean): number =>
  boardTrusts || info.macroSpaceValid ? info.macroSpaceSize : DEFAULT_MACRO_SPACE;

/**
 * Macro storage (`Rn`/`ek`): 400-byte index of u32 offsets (0 = empty), blocks at offset ≥400:
 * header [u16 count×2, 0, 0], then 4-byte actions [delay lo, delay hi, keyCode, flags]
 * flags: keyboard B0/30, mouse 90/10 (bit 7 = press).
 */
export function encodeMacrosAa55(macros: Macro[]): { index: Uint8Array; data: Uint8Array } {
  const index = new Uint8Array(MACRO_INDEX_BYTES);
  const blocks: Uint8Array[] = [];
  let offset = MACRO_INDEX_BYTES;
  for (const m of [...macros].sort((a, b) => a.index - b.index)) {
    if (m.index < 0 || m.index >= MACRO_SLOTS)
      throw new ProtocolError(`Macro slot ${m.index} out of range`);
    const actions = toActions(m.events);
    if (!actions.length) continue;
    const block = new Uint8Array(4 + actions.length * 4);
    const count = actions.length * 2;
    block[0] = count & 0xff;
    block[1] = (count >> 8) & 0xff;
    actions.forEach((a, i) => block.set(a, 4 + i * 4));
    new DataView(index.buffer).setUint32(m.index * 4, offset, true);
    blocks.push(block);
    offset += block.length;
  }
  const data = new Uint8Array(offset - MACRO_INDEX_BYTES);
  let o = 0;
  for (const b of blocks) {
    data.set(b, o);
    o += b.length;
  }
  return { index, data };
}

function toActions(events: MacroEvent[]): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.type === 'delay') continue;
    const next = events[i + 1];
    const delay = next?.type === 'delay' ? Math.min(0xffff, next.ms) : 0;
    if (e.type === 'key')
      out.push(Uint8Array.of(delay & 0xff, delay >> 8, e.usage & 0xff, e.down ? 0xb0 : 0x30));
    else
      out.push(
        Uint8Array.of(
          delay & 0xff,
          delay >> 8,
          e.button === 'left' ? 1 : e.button === 'right' ? 2 : 4,
          e.down ? 0x90 : 0x10,
        ),
      );
  }
  return out;
}

export function decodeMacroBlock(actions: Uint8Array, count: number): MacroEvent[] {
  const events: MacroEvent[] = [];
  for (let i = 0; i < count; i++) {
    const a = actions.subarray(i * 4, i * 4 + 4);
    const flags = a[3]!;
    const press = (flags & 0x80) !== 0;
    const type = (flags >> 4) & 7;
    if (type === 1 || type === 2)
      events.push({
        type: 'mouse',
        button: a[2] === 1 ? 'left' : a[2] === 2 ? 'right' : 'middle',
        down: press,
      });
    else events.push({ type: 'key', usage: a[2]!, down: press });
    const delay = a[0]! | (a[1]! << 8);
    if (delay) events.push({ type: 'delay', ms: delay });
  }
  return events;
}

/**
 * TFT animation (`ik`): 256-byte header 0xFF-filled, [0]=frames, [1+i]=delay_i×5 for i<N−1,
 * [N]=0, then RGB565 LE frames. The UI's delay field defaults to 10 (≈100 ms), so one header
 * unit ≈ 2 ms like the Windows-protocol firmware (INFERRED).
 */
export function buildAa55TftPayload(delaysMs: number[], pixels: Uint8Array): Uint8Array {
  const header = new Uint8Array(256).fill(0xff);
  const n = delaysMs.length;
  header[0] = n;
  for (let i = 0; i < n - 1; i++)
    header[i + 1] = Math.max(1, Math.min(255, Math.round(delaysMs[i]! / 2)));
  if (n > 0) header[n] = 0;
  const out = new Uint8Array(256 + pixels.length);
  out.set(header);
  out.set(pixels, 256);
  return out;
}

export function tftChunkHeader(index: number, total: number): Uint8Array {
  return Uint8Array.of(
    0xaa,
    80,
    index & 0xff,
    (index >> 8) & 0xff,
    total & 0xff,
    (total >> 8) & 0xff,
    0x50,
    0x06,
  );
}
