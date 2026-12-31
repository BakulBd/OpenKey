import type { DeviceIdentity } from '@openkey/core';
import { Kb2Cmd, Kb2KeyField, Kb2Order, SLICE75, SLICE_LAYOUT } from './constants.js';
import { SparkLinkSimulator } from './simulator.js';

/** Rows of a 75 % keyboard as the matrix gives them; 1 is the Fn key. */
const ROWS: readonly (readonly number[])[] = [
  [0x29, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f, 0x40, 0x41, 0x42, 0x43, 0x44, 0x45, 0x4c],
  [0x35, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x2d, 0x2e, 0x2a, 0x4a],
  [0x2b, 0x14, 0x1a, 0x08, 0x15, 0x17, 0x1c, 0x18, 0x0c, 0x12, 0x13, 0x2f, 0x30, 0x31, 0x4b],
  [0x39, 0x04, 0x16, 0x07, 0x09, 0x0a, 0x0b, 0x0d, 0x0e, 0x0f, 0x33, 0x34, 0x28, 0x4e],
  [0xe1, 0x1d, 0x1b, 0x06, 0x19, 0x05, 0x11, 0x10, 0x36, 0x37, 0x38, 0xe5, 0x52, 0x4d],
  [0xe0, 0xe3, 0xe2, 0x2c, 0xe6, 0x01, 0xe4, 0x50, 0x51, 0x4f],
];

/** A Chilkey Slice75 HE: protocol 1.0.7, which answers a write with 1 in the first byte. */
export class Slice75Simulator extends SparkLinkSimulator {
  /** Commands it leaves unanswered. */
  readonly silent = new Set<number>();
  layoutNumber = SLICE_LAYOUT;
  runMode = 0;
  /** The last part of the protocol version 1.0.x. */
  version = 7;
  /** Says yes to a change and forgets it. */
  forgetful = false;
  /** Commands whose answer holds one byte only. */
  cut = new Set<number>();
  noVersion = false;
  /** Packets as they came, without the header. */
  readonly packets: { cmd: number; data: number[] }[] = [];

  constructor(
    identity: DeviceIdentity = {
      vendorId: SLICE75.vendorId,
      productId: SLICE75.productId,
      productName: 'Slice75 HE',
    },
  ) {
    super(identity);
    this.keyFields.clear();
    this.keyRgb.clear();
    for (const key of ROWS.flat()) {
      const set = (field: number, value: number) => this.keyFields.set(`${key}:${field}`, value);
      set(Kb2KeyField.FN0, key === 1 ? 0xf001 : key);
      set(Kb2KeyField.DB0, 1500);
      set(Kb2KeyField.RT_PRESS, 300);
      set(Kb2KeyField.RT_RELEASE, 300);
      this.keyRgb.set(key, [0x40, 0x80, 0xff]);
    }
    this.db.globalTouchTravelMm = 1.5;
    this.prgb = { ...this.prgb, brightness: 4, superResponse: true };
  }

  protected override handle(cmd: number, p: Uint8Array): Uint8Array | null {
    this.packets.push({ cmd, data: [...p] });
    if (this.silent.has(cmd)) return null;
    if (this.cut.has(cmd)) return this.reply(cmd, [0]);
    if (cmd === Kb2Cmd.SYNC) {
      const body = new Uint8Array(54);
      body[4] = this.layoutNumber;
      body[7] = this.runMode;
      body.set(new TextEncoder().encode('App V1.1.7'), 26);
      return this.reply(cmd, body);
    }
    if (cmd === Kb2Cmd.CMD && p[0] === Kb2Order.GET_PROTO_VER)
      return this.noVersion ? null : this.reply(cmd, [0, p[0], this.version, 1]);
    if (cmd === Kb2Cmd.CMD && p[0] === Kb2Order.TRAVEL)
      return this.reply(cmd, [0, p[0], 10, 0, 0, 4000 & 255, 4000 >> 8]);
    if (cmd === Kb2Cmd.DEFKEY) {
      const body = new Uint8Array(45);
      [p[1]!, p[2]!].forEach((row, half) => body.set([row, ...ROWS[row]!], 1 + half * 22));
      return this.reply(cmd, body);
    }
    if (cmd === Kb2Cmd.MT || cmd === Kb2Cmd.TGL) {
      const [, key, a, , b, , last] = p;
      const set = (field: number, value: number) => this.keyFields.set(`${key}:${field}`, value);
      const mode = this.keyFields.get(`${key}:${Kb2KeyField.MODE}`) ?? 0;
      set(Kb2KeyField.MODE, (mode & ~15) | (cmd === Kb2Cmd.MT ? 3 : 4));
      set(9, a!);
      if (cmd === Kb2Cmd.MT) set(10, b!);
      set(19, cmd === Kb2Cmd.MT ? last! : b!);
      this.writes.push(cmd);
      return this.reply(cmd, [1]);
    }
    const write = p[0] === 1;
    const request = p.slice();
    if (this.forgetful && cmd !== Kb2Cmd.CMD) request[0] = 0;
    const answer = super.handle(cmd, request);
    if (!answer || cmd === Kb2Cmd.CMD) return answer;
    const body = answer.slice(4, 4 + answer[1]!);
    if (write) body[0] = 1;
    return this.reply(cmd, body);
  }
}
