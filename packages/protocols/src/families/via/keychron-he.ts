import { ProtocolError, ReadbackMismatchError } from '@openkey/core';
import { viaProfileFor } from '@openkey/devices/catalog';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import type { HmkActuation } from '../hmk/session.js';
import type { ViaSession } from './session.js';
import { VIAL_SERIAL_MAGIC } from './vial.js';

// Keychron common/analog_matrix, format 4. One global record, one record per matrix position,
// 20 advanced bindings, 20 SOCD pairs, a 30-byte name and two CRC bytes. Every HE board shares
// this code. Only the matrix size differs, and the keyboard reports the resulting profile size.
const ANALOG = 0xa9,
  VERSION = 1,
  INFO = 0x10,
  RAW = 0x12,
  TRAVEL = 0x14,
  SAVE = 0x1f;
const PROFILES = 3;
const recordsSize = (b: HeBoard) => 4 * (1 + b.rows * b.cols);
const profileSize = (b: HeBoard) => recordsSize(b) + 20 * 19 + 20 * 3 + 30 + 2;

export interface HeBoard {
  name: string;
  /** At most 24 columns: a travel packet carries three mask bytes per row. */
  rows: number;
  cols: number;
  /** Base layers the operating-system switch can select. */
  bases: readonly number[];
}

/** The board's analog matrix, for a USB connection to stock Keychron or Lemokey HE firmware. */
export function heBoard(group: HidDeviceGroupInfo): HeBoard | null {
  const p = viaProfileFor(group.identity);
  if (
    group.transportHint !== 'usb' ||
    group.identity.serialNumber?.includes(VIAL_SERIAL_MAGIC) ||
    !p?.magnetic
  )
    return null;
  const { name, rows, cols } = p;
  return { name, rows, cols, bases: [0, Math.max(0, p.layers.indexOf('Windows'))] };
}

/** No calibration, reset, mode switching, name, advanced binding or global writes. */
export function allowedAnalogCommand(b: readonly number[], board: HeBoard): boolean {
  if (b[0] !== ANALOG || b.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  if (b.length === 2) return b[1] === VERSION || b[1] === INFO;
  if (b.length < 3 || b[2]! >= PROFILES) return false;
  if (b[1] === RAW)
    return (
      b.length === 6 &&
      b[5]! > 0 &&
      b[5]! <= 26 &&
      b[3]! + b[4]! * 256 + b[5]! <= recordsSize(board)
    );
  if (b[1] === SAVE) return b.length === 3;
  if (b[1] !== TRAVEL || b.length !== 8 + 3 * board.rows || b[7] !== 0) return false;
  return (
    (b[3] === 1 || b[3] === 2) &&
    b[4]! >= 2 &&
    b[4]! <= 38 &&
    b.slice(4, 7).every((n) => n <= 39) &&
    b.slice(8).some(Boolean) &&
    // No bits past the last column.
    b.slice(8).every((n, i) => (n << (8 * (i % 3))) >>> board.cols === 0)
  );
}

async function analog(s: ViaSession, sub: number, ...args: number[]) {
  const r = await s.command([ANALOG, sub, ...args]);
  if (!r || r[1] !== sub)
    throw new ProtocolError(`Unexpected Keychron A9 ${sub.toString(16)} reply.`);
  return r;
}

function board(s: ViaSession): HeBoard {
  if (!s.he) throw new ProtocolError('Magnetic settings need a supported HE keyboard over USB.');
  return s.he;
}

async function activeProfile(s: ViaSession) {
  const info = await analog(s, INFO);
  if (
    info[2]! >= PROFILES ||
    info[3] !== PROFILES ||
    info[4]! + 256 * info[5]! !== profileSize(board(s)) ||
    info[6] !== 20 ||
    info[7] !== 20
  )
    throw new ProtocolError(`Unrecognized ${board(s).name} profile dimensions.`);
  return info[2]!;
}

export async function inspectHe(s: ViaSession) {
  const { name, bases } = board(s);
  const protocol = await s.command([0xa0]);
  if (!protocol || protocol[1] !== 2 || protocol[2] !== 0 || ![0, 2].includes(protocol[3]!))
    throw new ProtocolError(`${name} did not confirm Launcher v2.`);
  const flags = await s.command([0xa2]);
  if (!flags || flags[1] !== 0 || (flags[2]! & 15) !== 15)
    throw new ProtocolError('Missing Keychron analog matrix feature.');
  const base = await s.command([0xa3]);
  if (!base || !bases.includes(base[1]!)) throw new ProtocolError(`Invalid ${name} base layer.`);
  if ((await analog(s, VERSION))[2] !== 4)
    throw new ProtocolError('Unsupported Keychron analog matrix version.');
  return {
    defaultLayer: base[1]!,
    extendedRgb: !!(flags[2]! & 0x80),
    profile: await activeProfile(s),
  };
}

type Info = Awaited<ReturnType<typeof inspectHe>>;
type Setting = HmkActuation & { locked?: boolean };
const scale = (v: number) => Math.round((v * 255) / 40);
const tenths = (v: number) => Math.round((v * 40) / 255);
function record(data: Uint8Array, offset: number) {
  const first = data[offset]!,
    second = data[offset + 1]!,
    third = data[offset + 2]!;
  return {
    mode: first & 3,
    point: first >> 2,
    press: second & 63,
    release: (second >> 6) | ((third & 15) << 2),
    advanced: third >> 4,
  };
}

// Expose the same native scale and validation to the editor and JSON importer.
// Keychron and Lemokey publish 0.2–3.8 mm in 0.1 mm steps for these boards.
export const heTravel = {
  toStep: tenths,
  fromStep: scale,
  min: 2,
  max: 38,
  valid(value: Setting) {
    return (
      !!value &&
      !value.locked &&
      value.continuous === false &&
      tenths(value.actuationPoint) >= this.min &&
      tenths(value.actuationPoint) <= this.max &&
      !!value.rtDown === !!value.rtUp &&
      [value.actuationPoint, value.rtDown, value.rtUp].every(
        (n) => Number.isInteger(n) && n >= 0 && tenths(n) <= 39 && scale(tenths(n)) === n,
      )
    );
  },
};

function effective(data: Uint8Array, slot: number, present: boolean): Setting {
  const k = record(data, 4 * (slot + 1));
  const g = record(data, 0);
  const rapid = (k.mode || g.mode) === 2;
  const point = k.point || g.point;
  const locked =
    !present ||
    k.advanced !== 0 ||
    k.mode > 2 ||
    point < heTravel.min ||
    point > heTravel.max ||
    k.press > 39 ||
    k.release > 39;
  return {
    actuationPoint: scale(point),
    rtDown: rapid ? scale(k.press || g.press) : 0,
    rtUp: rapid ? scale(k.release || g.release || g.press) : 0,
    continuous: false,
    ...(locked ? { locked: true } : {}),
  };
}

export class KeychronHe {
  private snapshot?: Uint8Array;
  private readonly board: HeBoard;
  constructor(
    private readonly session: ViaSession,
    readonly info: Info,
    private readonly slots: Set<number>,
  ) {
    this.board = board(session);
  }

  private async checkProfile() {
    if ((await activeProfile(this.session)) !== this.info.profile)
      throw new ProtocolError('The active HE profile changed. Reconnect before editing.');
  }

  private async readRecords() {
    await this.checkProfile();
    const data = new Uint8Array(recordsSize(this.board));
    for (let offset = 0; offset < data.length; offset += 26) {
      const length = Math.min(26, data.length - offset);
      const header = [this.info.profile, offset & 255, offset >> 8, length];
      const r = await analog(this.session, RAW, ...header);
      if (header.some((n, i) => r[i + 2] !== n))
        throw new ProtocolError('Wrong HE profile, offset or length.');
      data.set(r.subarray(6, 6 + length), offset);
    }
    await this.checkProfile();
    return data;
  }

  async read(): Promise<Setting[]> {
    const data = await this.readRecords();
    const g = record(data, 0);
    if (
      ![1, 2].includes(g.mode) ||
      !g.point ||
      g.point > 39 ||
      !g.press ||
      g.press > 39 ||
      g.release > 39
    )
      throw new ProtocolError('Invalid HE profile defaults.');
    const values = Array.from({ length: this.board.rows * this.board.cols }, (_, slot) =>
      effective(data, slot, this.slots.has(slot)),
    );
    this.snapshot = data;
    return values;
  }

  async write(changes: Record<number, Setting>) {
    const before = this.snapshot;
    if (!before) throw new ProtocolError('Read the active HE profile before editing.');
    const { rows, cols } = this.board;
    const expected = before.slice();
    const groups = new Map<string, number[]>();
    for (const [key, value] of Object.entries(changes)) {
      const slot = Number(key),
        pos = 4 * (slot + 1);
      const old = effective(before, slot, this.slots.has(slot));
      if (String(slot) !== key || old.locked)
        throw new ProtocolError('This slot is absent or uses an unsupported HE binding.');
      if (!heTravel.valid(value))
        throw new ProtocolError(
          'Choose a 0.2–3.8 mm actuation point and set both Rapid Trigger distances or turn it off.',
        );
      // Leave inherited settings inherited when a profile is imported unchanged.
      if (
        old.actuationPoint === value.actuationPoint &&
        old.rtDown === value.rtDown &&
        old.rtUp === value.rtUp
      )
        continue;
      const k = record(before, pos);
      const mode = value.rtDown ? 2 : 1,
        point = tenths(value.actuationPoint);
      const press = mode === 2 ? tenths(value.rtDown) : k.press;
      const release = mode === 2 ? tenths(value.rtUp) : k.release;
      const params = [mode, point, press, release];
      const id = params.join(',');
      const packet = groups.get(id) ?? [
        this.info.profile,
        ...params,
        0,
        ...Array<number>(3 * rows).fill(0),
      ];
      const col = slot % cols;
      const byte = 6 + Math.floor(slot / cols) * 3 + Math.floor(col / 8);
      packet[byte] = packet[byte]! | (1 << (col % 8));
      groups.set(id, packet);
      expected.set([mode | (point << 2), press | (release << 6), release >> 2], pos);
    }
    if (!groups.size) return;
    // Reject a second concurrent write before yielding to any asynchronous reads.
    this.snapshot = undefined;
    const current = await this.readRecords();
    if (!current.every((n, i) => n === before[i]))
      throw new ProtocolError('HE settings changed. Reload before editing.');
    // Never commit a partial batch. A failed edit requires a fresh device read.
    for (const packet of groups.values()) {
      const r = await analog(this.session, TRAVEL, ...packet);
      if (r[2] !== 0) throw new ProtocolError('Keychron rejected a travel setting.');
    }
    const verify = async () => {
      const back = await this.readRecords();
      if (!back.every((n, i) => n === expected[i]))
        throw new ReadbackMismatchError('HE profile readback differs from the requested changes.');
    };
    await verify();
    if ((await analog(this.session, SAVE, this.info.profile))[2] !== 0)
      throw new ProtocolError('Keychron rejected profile save.');
    await verify();
    this.snapshot = expected;
  }
}
