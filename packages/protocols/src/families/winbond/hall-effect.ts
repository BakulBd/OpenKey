/**
 * Magnetic-switch commands of the Winbond boards: AULA WIN60/68 HE (2E3C:C365) and the AJAZZ ×
 * NACODEX AK820 MAX (0416:7372). Both use command 21 on the FF1B:0091 channel.
 *
 * - write: `21 00 00 00 18 MODE`, then 22 bytes at 6, one for each column of the 6 × 22 key grid with
 *   bit `row` set for every key to change, the distances at 28–31 and their high bytes at 32–35:
 *   actuation, actuation, press, release. MODE is 00 without Rapid Trigger, 0C with one Rapid Trigger
 *   distance and 0D with two;
 * - read: `21 00 00 00 18 05 ROW COL` answers mode 6, actuation 7 (high 11), press 9 (13), release
 *   10 (14).
 *
 * Sources: the AULA web driver's own write for key A (sgtflixy/AulaControl capture
 * `aula_03_actuation_A_026`, Apache-2.0, facts only) and lawnninja/ajazz820ctl (MIT) for the AK820 MAX,
 * which agree on every byte. Resets (`18 06`), travel tests and calibration are never sent.
 */
import { ProtocolError, travelScale } from '@openkey/core';
import type { KeyTravel } from '@openkey/core';

export const ACTUATION_CMD = 0x21;
const PAYLOAD = 63;
export const GRID_COLUMNS = 22;
const GRID_ROWS = 6;

export const TriggerMode = { STANDARD: 0x00, RT: 0x0c, RT_SPLIT: 0x0d } as const;

/** Distances of one key, in the keyboard's own steps. */
export interface TriggerRaw {
  mode: number;
  travel: number;
  press: number;
  release: number;
}

/** What the keyboard can be set to. */
export interface TravelRange {
  /** Millimetres in one step. */
  unitMm: number;
  min: number;
  max: number;
}

/** AULA HE: hundredths of a millimetre; one byte is all the web driver was seen to write. */
export const AULA_HE_RANGE: TravelRange = { unitMm: 0.01, min: 10, max: 255 };

/** The editor's 0–255 scale stands for this travel. */
export const FULL_TRAVEL_MM = 4;

export const rawToScale = (raw: number, r: TravelRange) =>
  Math.max(0, Math.min(255, Math.round((raw * r.unitMm * 255) / FULL_TRAVEL_MM)));

/** The range for the editor. Its scale has room for steps of 0.02 mm, not for 0.01 mm. */
export function editorTravel(r: TravelRange): KeyTravel {
  const step = r.unitMm < 0.02 ? 0.02 : r.unitMm;
  return { full: FULL_TRAVEL_MM, min: r.min * r.unitMm, max: r.max * r.unitMm, step };
}

export function scaleToRaw(v: number, r: TravelRange, min = r.min): number {
  const { toStep, mm } = travelScale(editorTravel(r));
  return Math.max(min, Math.min(r.max, Math.round(mm(toStep(v)) / r.unitMm)));
}

const packet = (...head: number[]) => {
  const p = new Uint8Array(PAYLOAD);
  p.set(head);
  return p;
};

export const readTriggerPacket = (slot: number) =>
  packet(ACTUATION_CMD, 0, 0, 0, 0x18, 0x05, Math.floor(slot / GRID_COLUMNS), slot % GRID_COLUMNS);

export const isTriggerReply = (r: Uint8Array) => r[0] === ACTUATION_CMD && r[5] === 0x05;

export function decodeTrigger(r: Uint8Array): TriggerRaw {
  const word = (lo: number, hi: number) => (r[hi]! << 8) | r[lo]!;
  return { mode: r[6]!, travel: word(7, 11), press: word(9, 13), release: word(10, 14) };
}

/** One packet that gives every key of `slots` the same distances. */
export function writeTriggerPacket(slots: readonly number[], t: TriggerRaw): Uint8Array {
  const p = packet(ACTUATION_CMD, 0, 0, 0, 0x18, t.mode);
  for (const slot of slots) {
    const row = Math.floor(slot / GRID_COLUMNS);
    if (!Number.isInteger(slot) || slot < 0 || row >= GRID_ROWS)
      throw new ProtocolError(`Key ${slot} is outside the keyboard’s grid.`);
    p[6 + (slot % GRID_COLUMNS)]! |= 1 << row;
  }
  const values = [t.travel, t.travel, t.press, t.release];
  p.set(
    values.map((v) => v & 0xff),
    28,
  );
  p.set(
    values.map((v) => v >> 8),
    32,
  );
  return p;
}

/** Rapid Trigger distances to the mode the web drivers write for them. */
export const triggerMode = (press: number, release: number) =>
  !press ? TriggerMode.STANDARD : press === release ? TriggerMode.RT : TriggerMode.RT_SPLIT;

// ── AK820 MAX (NACODEX): status, range, polling rate and key locks ───────────────────────────────

export const STATUS_CMD = 0x01;
export const LOCKS_CMD = 0x14;
export const MODES_CMD = 0x0a;

export interface NacodexStatus {
  /** Distances are thousandths, not hundredths, of the unit. */
  fine: boolean;
  /** Per-key colours exist. */
  customLight: boolean;
  /** The polling rate can be set. */
  pollingRate: boolean;
  /** The keyboard is still saving the last change. */
  storing: boolean;
  /** Bytes 12–18 of the locks packet: Win, Shift+Tab, Alt+F4, Alt+Tab, (unused), boost, six keys. */
  locks: [number, number, number, number, number, number, number];
}

export function decodeStatus(r: Uint8Array): NacodexStatus {
  const bit = (at: number, n: number) => (r[at]! >> n) & 1;
  return {
    fine: !!bit(18, 0),
    customLight: !!bit(17, 1),
    pollingRate: !!bit(17, 3),
    storing: !!bit(22, 1),
    locks: [bit(20, 0), bit(20, 1), bit(20, 2), bit(20, 3), 0, r[16] === 1 ? 1 : 0, bit(22, 0)],
  };
}

/**
 * The locks packet. Byte 1 stays 0 and byte 5 stays 0: `14 02` and `14 00 00 00 01 01` reset the
 * keyboard.
 */
export function locksPacket(locks: NacodexStatus['locks']): Uint8Array {
  const p = packet(LOCKS_CMD, 0, 0, 0, 0x01, 0);
  p.set(locks, 12);
  return p;
}

export const readRangePacket = () => packet(ACTUATION_CMD, 0, 0, 0, 0x18, 0x04);
export const isRangeReply = (r: Uint8Array) => r[0] === ACTUATION_CMD && r[5] === 0x04;

export function decodeRange(r: Uint8Array, fine: boolean): TravelRange {
  const unitMm = (r[7] || 10) / (fine ? 1000 : 100);
  return {
    unitMm,
    min: r[10] || (Math.abs(unitMm - 0.04) < 0.005 ? 3 : 1),
    max: (r[9]! << 8) | r[6]!,
  };
}

/** Polling-rate codes are the rate in kHz. */
export const POLLING_RATES = [1, 2, 4, 8] as const;
export const readRatePacket = () => packet(ACTUATION_CMD, 0, 0, 0, 0x01, 0x09);
export const isRateReply = (r: Uint8Array) => r[0] === ACTUATION_CMD && r[5] === 0x09;
export const writeRatePacket = (code: number) =>
  packet(ACTUATION_CMD, 0, 0, 0, 0, 0x09, 0x01, code);

/** `0A` answers the effects the keyboard has, then two bytes, the highest speed and brightness. */
export function decodeModes(r: Uint8Array): number[] | undefined {
  const len = r[4]!;
  return len > 4 && 5 + len <= PAYLOAD ? [...r.subarray(5, 5 + len - 4)] : undefined;
}
