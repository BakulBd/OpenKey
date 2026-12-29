import {
  Evidence,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  configurable,
  travelScale,
} from '@openkey/core';
import type { Capabilities } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import type { DriverOptions } from '../../registry.js';
import { Mutex } from '../common/mutex.js';
import { allowedApexReport } from './steelseries-constants.js';

export const ANALOG_SOURCE = 'OpenKeyboard Mini captures and SteelSeries GG wired TKL descriptions';

export const apexTravel = { full: 4, min: 0.1, max: 4, step: 0.1, rtMax: 4 };
const scale = travelScale(apexTravel);

export interface ApexActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
  locked?: boolean;
}

interface Edit {
  cmd: number;
  usage: number;
  value: number;
  reset?: number;
}

const rows = [
  [53, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 137],
  [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49],
  [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 50, 40],
  [225, 100, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 135, 229],
  [224, 227, 226, 139, 44, 138, 136, 230, 231, 240, 228, 42],
].flat();

// High and low threshold bytes for each tenth of a millimetre on the TKL.
const high = [
  5, 5, 6, 8, 10, 12, 14, 16, 18, 21, 24, 27, 30, 33, 36, 39, 43, 47, 52, 57, 62, 68, 74, 81, 88,
  95, 104, 114, 124, 134, 147, 161, 175, 189, 197, 206, 215, 224, 224, 224,
];
const low = [
  5, 4, 5, 6, 8, 10, 12, 14, 16, 18, 21, 24, 27, 29, 33, 36, 40, 42, 47, 52, 57, 62, 68, 74, 81, 87,
  95, 104, 114, 123, 134, 147, 161, 174, 189, 197, 206, 215, 217, 219,
];

function checksum(data: Uint8Array, mini: boolean) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const end = mini ? 11298 : 12320;
  let sum = -1;
  for (let p = mini ? 2 : 0; p < end; p += 4) {
    sum ^= view.getInt32(p, true);
    for (let n = 32; n > 0; n--) sum = (sum << 1) ^ (sum < 0 ? 0x04c11db7 : 0);
  }
  return { view, end, sum };
}

function checkImage(data: Uint8Array, mini: boolean) {
  const { view, end, sum } = checksum(data, mini);
  if (sum !== view.getInt32(end, true)) throw new ProtocolError('Invalid Apex profile checksum.');
  if (!mini && data[1080] !== 8) throw new ProtocolError('Unknown TKL profile format.');
  // Bindings are editable. Switch slots stay in physical order.
  return mini ? [41, ...rows.slice(1)] : rows;
}

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export class ApexAnalog {
  private active = true;
  private readonly size: number;
  private readonly image: Uint8Array;
  private ids: number[] = [];
  private readonly fields: number[];

  private constructor(
    private readonly link: HidTransport,
    private readonly mini: boolean,
    private readonly options: DriverOptions,
    private readonly queue: Mutex,
  ) {
    this.size = mini ? 512 : 644;
    this.image = new Uint8Array(mini ? 11500 : 12500);
    this.fields = mini ? [786, 856, 1066, 1136, 1680] : [1084, 1154, 1446, 1516, 2700];
  }

  static async open(link: HidTransport, pid: number, options: DriverOptions, queue = new Mutex()) {
    if (![0x161e, 0x1628, 0x1642].includes(pid)) throw new ProtocolError('Unsupported Apex.');
    const session = new ApexAnalog(link, pid === 0x161e, options, queue);
    await session.load();
    return session;
  }

  get available() {
    return this.active;
  }

  close() {
    this.active = false;
  }

  private async exchange(packet: Uint8Array) {
    // Closing blocks queued changes, but an ongoing restore must finish.
    if (!allowedApexReport(packet, this.size)) throw new ProtocolError('Blocked Apex report.');
    if (packet.length === 64) {
      await this.link.sendOutputReport(0, packet);
      return;
    }
    await this.link.sendFeatureReport(0, packet);
    if (this.mini && (packet[0] === 0x38 || packet[0] === 3)) {
      await (this.options.sleep ?? delay)(20);
      return;
    }
    if (!this.mini) await (this.options.sleep ?? delay)(10);
    const answer = await this.link.receiveFeatureReport(0, this.size);
    if (answer.length !== this.size) throw new ProtocolError('Wrong Apex report size.');
    return answer;
  }

  private async readImage() {
    const data = new Uint8Array(this.image.length);
    for (let pos = 0; pos < data.length; pos += 500) {
      const query = new Uint8Array(this.size);
      query.set([0x83, 1, 0x80, 0xf4, 1, pos & 255, pos >> 8]);
      const answer = await this.exchange(query);
      if (!answer || (!this.mini && answer[0] !== 0x83))
        throw new ProtocolError('Invalid Apex reply.');
      const start = this.mini ? 0 : 2;
      data.set(answer.subarray(start, start + 500), pos);
      if (!this.mini && pos + 500 < this.image.length) await (this.options.sleep ?? delay)(13);
    }
    return data;
  }

  private async load() {
    const data = await this.readImage();
    const ids = checkImage(data, this.mini);
    const mode = this.fields[2]!;
    const valid = this.mini ? [0, 2] : [0, 2, 3, 4];
    if (ids.some((_, i) => !valid.includes(data[mode + i]!)) || data[this.fields[4]!]! > 1)
      throw new ProtocolError('Unknown switch mode.');
    this.ids = ids;
    this.image.set(data);
  }

  private async confirm(op: number) {
    const report = new Uint8Array(64);
    if (op === 2) report.set([2, 1, 0x80]);
    else report[0] = op;
    this.link.drainInput();
    await this.exchange(report);
    const deadline = Date.now() + 350;
    let ack: Uint8Array | null;
    // A late firmware reply (0x90) says nothing about an erase or a commit.
    do ack = await this.link.readInputReport(Math.max(1, deadline - Date.now()));
    while (ack && (ack[0] === 0x90) !== (op === 0x90) && Date.now() < deadline);
    if (ack?.length !== 64 || (ack[0] === 0x90) !== (op === 0x90)) {
      // Allow a late input to drain before a recovery attempt.
      await (this.options.sleep ?? delay)(350);
      throw new ProtocolError('Missing Apex acknowledgement.');
    }
    // An erase takes up to 120 ms. Wait longer than that whatever the acknowledgement said.
    await (this.options.sleep ?? delay)(op === 2 ? 150 : 20);
  }

  private async program(data: Uint8Array) {
    checkImage(data, true);
    await this.confirm(2);
    for (let pos = 0; pos < data.length; pos += 500) {
      const report = new Uint8Array(512);
      report.set([3, 1, 0x80, 0xf4, 1, pos & 255, pos >> 8]);
      report.set(data.subarray(pos, pos + 500), 7);
      await this.exchange(report);
    }
    for (const op of [0xb1, 0xb2, 0x34, 0x90]) await this.confirm(op);
    const actual = await this.readImage();
    if (actual.some((byte, i) => byte !== data[i]))
      throw new ReadbackMismatchError('Mini profile readback differs.');
  }

  private async save(next: Uint8Array) {
    const { view, end, sum } = checksum(next, true);
    view.setInt32(end, sum, true);
    if (next.every((byte, i) => byte === this.image[i])) return;
    // The checksum leaves some bytes out, and this copy is also the one to restore from.
    const again = await this.readImage();
    if (again.some((byte, i) => byte !== this.image[i]))
      throw new ProtocolError('Two reads of profile 1 differ. Nothing was written. Try again.');
    if (!this.active) throw new ProtocolError('Disconnected.');
    try {
      await this.program(next);
    } catch (error) {
      // A lost first acknowledgement can mean the sector is already blank.
      let outcome = 'Previous profile restored and verified.';
      try {
        await this.program(this.image);
      } catch {
        this.close();
        outcome =
          'Restoring the previous profile failed. Profile 1 may be empty or incomplete: save it again in SteelSeries GG.';
      }
      const message = 'Mini profile write failed mid-way. ' + outcome;
      if (error instanceof ReadbackMismatchError) throw new ReadbackMismatchError(message);
      throw new ProtocolError(message, { cause: error });
    }
    this.image.set(next);
  }

  private get tap() {
    return this.image[this.fields[4]!]!;
  }

  describe(caps: Capabilities) {
    if (!this.active) return;
    const live = (detail: string) =>
      configurable(this.mini ? 'device' : 'mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.HIGH_RISK,
        source: ANALOG_SOURCE,
        acknowledged: this.mini,
        includeInBackup: false,
        note:
          detail +
          (this.mini
            ? ' Rewrites and checks profile 1. Keep the keyboard plugged in.'
            : ' Temporary, sent without verification. Untested on TKL hardware.'),
      });
    caps.actuation = live('Per key, 0.1 to 4 mm.');
    caps.rapidTrigger = live(
      this.mini
        ? 'One distance for press and release.'
        : 'One raw sensitivity for both directions.',
    );
  }

  getRapidTap() {
    return this.tap === 1;
  }

  getKeys() {
    return this.ids.flatMap((usage, i) => {
      if (this.mini && [49, 135, 136, 137, 138, 139].includes(usage)) return [];
      const [a, b, mode, sensitivity] = this.fields.map((at) => this.image[at + i]!);
      const step = this.mini
        ? Math.round((a! * 10) / 56.5)
        : high.findIndex((v, j) => v === a && low[j] === b) + 1;
      return [
        {
          usage,
          tenths: step >= 1 && step <= 40 ? step : null,
          mode: mode!,
          sensitivity: sensitivity!,
        },
      ];
    });
  }

  private points(usages: number[]): ApexActuation[] {
    const keys = new Map(this.getKeys().map((key) => [key.usage, key]));
    return usages.map((usage) => {
      const key = keys.get(usage);
      const rt = key?.mode === 2 ? key.sensitivity : 0;
      if (!key?.tenths || key.mode > 2 || (key.mode === 2 && (!rt || (this.mini && rt > 40))))
        return { locked: true, actuationPoint: 0, rtDown: 0, rtUp: 0, continuous: false };
      // TKL sensitivity has no known millimetre conversion.
      const distance = this.mini ? scale.fromStep(rt) : rt;
      return {
        actuationPoint: scale.fromStep(key.tenths),
        rtDown: distance,
        rtUp: distance,
        continuous: false,
      };
    });
  }

  readPoints(usages: number[]) {
    return this.queue.run(async () => {
      if (!this.active) throw new ProtocolError('Disconnected.');
      if (this.mini) await this.load();
      return this.points(usages);
    });
  }

  writePoints(usages: number[], changes: Record<number, ApexActuation>) {
    return this.batch(() => {
      const before = this.points(usages);
      const edits: Edit[] = [];
      for (const [id, point] of Object.entries(changes)) {
        const slot = Number(id);
        const old = before[slot];
        if (!old || String(slot) !== id) throw new ProtocolError('Unknown switch.');
        if (old.locked && point.locked) continue;
        const { actuationPoint, rtDown, rtUp } = point;
        if (
          old.locked ||
          point.locked ||
          point.continuous !== false ||
          ![actuationPoint, rtDown, rtUp].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
        )
          throw new ProtocolError('Invalid Apex switch setting.');
        if (rtUp && rtUp !== rtDown)
          throw new ProtocolError('Use the same Rapid Trigger distance in both directions.');
        const usage = usages[slot]!;
        const step = scale.toStep(actuationPoint);
        if (step !== scale.toStep(old.actuationPoint)) edits.push(this.threshold(usage, step));
        const value = this.mini ? scale.toStep(rtDown) : rtDown;
        if (rtDown && !value) throw new ProtocolError('Invalid sensitivity.');
        if (value && value !== (this.mini ? scale.toStep(old.rtDown) : old.rtDown))
          edits.push({ cmd: 0x65, usage, value });
        if (!!rtDown !== !!old.rtDown) edits.push({ cmd: 0x62, usage, value: rtDown ? 2 : 0 });
      }
      return edits;
    });
  }

  setRapidTap(on: boolean) {
    if (typeof on !== 'boolean') throw new ProtocolError('Expected a Rapid Tap switch.');
    return this.change(0x66, 0, Number(on));
  }

  setActuation(usage: number, tenths: number) {
    const { cmd, value, reset } = this.threshold(usage, tenths);
    return this.change(cmd, usage, value, reset);
  }

  private threshold(usage: number, tenths: number): Edit {
    if (!Number.isInteger(tenths) || tenths < 1 || tenths > 40)
      throw new ProtocolError('Unsupported actuation point.');
    if (this.mini) {
      const raw = Math.round((tenths * 113) / 20);
      const gap = Math.min(8, Math.max(2, Math.round((raw * 6) / 100)));
      return { cmd: 0x61, usage, value: raw, reset: raw - gap };
    }
    return { cmd: 0x61, usage, value: high[tenths - 1]!, reset: low[tenths - 1]! };
  }

  setRapidTrigger(usage: number, on: boolean) {
    if (typeof on !== 'boolean') throw new ProtocolError('Expected a Rapid Trigger switch.');
    return this.change(0x62, usage, on ? 2 : 0);
  }

  setSensitivity(usage: number, value: number) {
    if (!Number.isInteger(value) || value < (this.mini ? 1 : 0) || value > (this.mini ? 40 : 255))
      throw new ProtocolError('Invalid sensitivity.');
    return this.change(0x65, usage, value);
  }

  private change(cmd: number, usage: number, value: number, reset?: number) {
    return this.batch(() => [{ cmd, usage, value, ...(reset === undefined ? {} : { reset }) }]);
  }

  private batch(plan: () => Edit[]) {
    return this.queue.run(async () => {
      if (!this.active || !this.options.allowExperimental)
        throw new ProtocolError('Apex writes disabled.');
      if (this.mini) {
        // Another program may have changed the profile. Plan against what is there now.
        await this.load();
        if (!this.active) throw new ProtocolError('Disconnected.');
      }
      const edits = plan();
      if (!edits.length) return;
      const known = new Set(this.getKeys().map((k) => k.usage));
      if (edits.some((e) => e.cmd !== 0x66 && !known.has(e.usage)))
        throw new ProtocolError('Unknown switch.');
      const next = this.image.slice();
      const packets: Uint8Array[] = [];
      // Each live report replaces a complete table. Commit TKL tables as they succeed.
      for (const cmd of [0x61, 0x65, 0x62, 0x66]) {
        const group = edits.filter((e) => e.cmd === cmd);
        if (!group.length) continue;
        const packet = new Uint8Array(cmd === 0x66 ? 64 : this.size);
        if (cmd === 0x66) {
          next[this.fields[4]!] = group[0]!.value;
          packet.set([0x38, cmd, group[0]!.value]);
        } else {
          const base = this.fields[cmd === 0x61 ? 0 : cmd === 0x62 ? 2 : 3]!;
          for (const { usage, value, reset } of group) {
            const index = this.ids.indexOf(usage);
            next[base + index] = value;
            if (reset !== undefined) next[this.fields[1]! + index] = reset;
          }
          if (this.mini && cmd === 0x61) continue;
          packet.set([0x38, cmd, 68]);
          let cursor = cmd === 0x61 ? 4 : 3;
          const order = this.ids.map((id, i) => ({ id, i }));
          for (const { id, i } of order.sort((a, b) => a.id - b.id)) {
            packet[cursor++] = id;
            packet[cursor++] = this.mini && !known.has(id) ? 2 : next[base + i]!;
            if (cmd === 0x61) packet[cursor++] = next[this.fields[1]! + i]!;
          }
        }
        if (this.mini) packets.push(packet);
        else {
          await this.exchange(packet);
          this.image.set(next);
        }
      }
      if (!this.mini || next.every((byte, i) => byte === this.image[i])) return;
      await this.save(next);
      try {
        for (const packet of packets) await this.exchange(packet);
      } catch (error) {
        throw new ProtocolError(
          'Profile 1 is saved and checked, but using it right away failed. Plug the keyboard in again.',
          { cause: error },
        );
      }
    });
  }
}
