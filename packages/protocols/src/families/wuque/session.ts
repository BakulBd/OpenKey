import { ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { COLS, groups, HZ, requests, ROWS } from './constants.js';
import { width, WUQUE_MODELS } from './models.js';
import type { WuqueModel } from './models.js';
import { action, basic, word } from './codec.js';

function validate(q: number[], ae64: boolean) {
  const op = q[0]! * 256 + q[1]!;
  const rule = requests.get(op);
  const [group, , a = 0, b = 0, c = 0] = q;
  const invalid =
    !rule?.[0].includes(q.length) ||
    q.some((n) => !Number.isInteger(n) || n < 0 || n > 255) ||
    (op === 0x0202 && (!ae64 || ![...groups.values()].includes(a))) ||
    (op === 0x0205 && (q.length === 3 ? a > 1 : ae64 || a !== 2 || b >= HZ.length)) ||
    ((op === 0x020c || op === 0x020e) && a !== 0) ||
    (op === 0x0305 && (!ae64 || !a || a >= ROWS)) ||
    (group === 3 && op !== 0x0305 && (a >= 4 || b >= ROWS || c >= COLS || (ae64 && !b))) ||
    (ae64 && (op === 0x0303 || op === 0x0304) && !width(b, c)) ||
    (op === 0x0304 && action(q[5]! + 256 * q[6]!).kind === 'raw') ||
    ((group === 4 || group === 6) && (a >= ROWS || b >= COLS)) ||
    (ae64 && (group === 4 || group === 6) && !width(a, b)) ||
    (op === 0x0402 && (ae64 ? c > 2 : q[20] !== 0)) ||
    (group === 5 && (a !== 0 || b !== 0)) ||
    (op === 0x0601 && c !== 0) ||
    (op === 0x0602 &&
      ((ae64 && c > 2) ||
        [5, 21, 17, 11, 9][c] !== q.length ||
        Array.from({ length: c ? 5 - c : 0 }, (_, i) => i * 2 + 5).some(
          (i) => !basic(q[i]! + 256 * q[i + 1]!),
        ))) ||
    (group === 7 && (a >= 16 || (ae64 && b >= 64)));
  if (invalid || !rule) throw new ProtocolError('Blocked Wuque request.');
  const write = groups.has(op) || op === 0x0202 || (op === 0x0205 && a === 2);
  return { op, write, echo: ae64 && write ? 2 : 2 + rule[1] };
}

export function check(ok: boolean) {
  if (!ok) throw new ReadbackMismatchError('The keyboard reported a different value.');
}

export class WuqueSession {
  private tail = Promise.resolve();
  private readonly expired = new Set<number>();
  private writable = false;
  private sensors = new Map<number, Uint8Array>();

  constructor(
    readonly transport: HidTransport,
    private readonly wait = 1000,
    private readonly model?: WuqueModel,
    private readonly raw = transport,
  ) {}

  async ask(...q: number[]): Promise<Uint8Array> {
    const ae64 = !!this.model?.ae64;
    const { op, echo, write } = validate(q, ae64);
    if (write && !this.writable) throw new ProtocolError('Unconfirmed board.');
    const io = op === 0x0102 ? this.raw : this.transport;
    let sent = false;
    const run = async () => {
      // Without transaction IDs an expired command cannot safely be reused.
      if (this.expired.has(op)) throw new TimeoutError('Reconnect to retry this command.');
      const frame = new Uint8Array(64);
      frame.set(q);
      if (ae64 && op === 0x0402) {
        const old = this.sensors.get(q[2]! * COLS + q[3]!);
        // The trigger mode may change between the three known ones, what describes the switch never.
        const modes = old && (old[4] === q[4] || (old[4]! <= 2 && q[4]! <= 2));
        if (!modes || old.slice(19, 27).some((v, i) => q[19 + i] !== v))
          throw new ProtocolError('Sensor settings changed.');
      }
      io.drainInput();
      sent = true;
      await io.sendOutputReport(0, frame);
      const end = Date.now() + this.wait;
      while (Date.now() < end) {
        const r = await io.readInputReport(Math.max(1, end - Date.now()));
        if (!r || (r[0] === q[0] && r[1] === 255)) break;
        if (r[0] !== q[0] || r[1] !== q[1]) continue;
        if (r.length !== 64) throw new ProtocolError('Invalid Wuque report size.');
        if (!frame.subarray(0, echo).every((v, i) => r[i] === v)) continue;
        if (ae64 && op === 0x0401) this.sensors.set(r[2]! * COLS + r[3]!, r.slice());
        return r;
      }
      throw new TimeoutError('Missing or invalid Wuque response.');
    };
    const result = this.tail.then(run);
    this.tail = result.then(
      () => undefined,
      () => {
        if (sent) this.expired.add(op);
      },
    );
    return result;
  }

  async identify() {
    this.writable = false;
    if (!this.model?.ae64) {
      const version = await this.ask(1, 1);
      if (word(version, 2) !== 0x0201 || word(version, 4) !== 1)
        throw new ProtocolError('Unknown Wuque protocol revision.');
    }
    const info = await this.ask(1, 2);
    const board = new DataView(info.buffer, info.byteOffset).getUint32(4);
    const known = WUQUE_MODELS.find((m) => m.board === board);
    if (
      info[16] !== 0 ||
      !board ||
      board === 0xffffffff ||
      (this.model?.board ? board !== this.model.board : !!known)
    )
      throw new ProtocolError('Unexpected board or operating mode.');
    const flags = await this.ask(1, 3);
    if (!(flags[2]! & 2) || !(flags[3]! & 9))
      throw new ProtocolError('Expected magnetic USB keys.');
    this.writable = !!known && known === this.model;
    return { rgb: flags[4]! & 1, firmware: [...info.slice(8, 12)].join('.') };
  }

  async save(op: number) {
    const group = groups.get(op);
    if (this.model?.ae64 && group !== undefined) await this.ask(2, 2, group);
  }

  async replace(records: Uint8Array[]) {
    const family = records[0]?.[0];
    if (!family) return;
    const travel = family === 4;
    const length = travel ? 27 : 10;
    const clear = travel && !this.model?.ae64;
    for (const before of records) {
      const data = before.slice(0, length);
      data[1] = 2;
      if (clear) data[20] = 0;
      await this.ask(...data);
    }
    await this.save(family * 256 + 2);
    for (const before of records) {
      const after = await this.ask(...before.slice(0, 4));
      // A real AE64 stores the press point (byte 5) as release point (byte 7) too, whatever it was sent.
      const follows = travel && word(after, 7) === word(after, 5);
      check(
        before
          .subarray(0, length)
          .every(
            (v, i) =>
              after[i] === v ||
              (clear && i === 20 && after[i] === 0) ||
              (follows && (i === 7 || i === 8)),
          ),
      );
    }
  }
}
