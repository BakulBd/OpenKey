import { ProtocolError } from '@openkey/core';
import type { HidDeviceGroup, HidTransport } from '@openkey/hid';
import { identify } from './codec.js';
import { ALLOWED } from './constants.js';
import { series } from './models.js';
import type { Board } from './models.js';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class GloriousSession {
  private handle?: HidTransport;

  constructor(
    readonly group: HidDeviceGroup,
    readonly board: Board,
    private readonly sleep = wait,
    private readonly delay?: number,
  ) {}

  async open(): Promise<void> {
    if (this.handle) return;
    const match = identify(this.group);
    if (!match || match.board !== this.board)
      throw new ProtocolError('The Glorious USB interface changed.');
    this.handle = await this.group.openInterface(match.iface);
  }

  async close(): Promise<void> {
    await this.handle?.close();
    this.handle = undefined;
  }

  /** Bytes one report can carry, without its number. */
  get size(): number {
    return identify(this.group)?.size ?? 0;
  }

  checkCommand(command: number): void {
    const commands: readonly number[] = ALLOWED[series(this.board)];
    if (!commands.includes(command)) throw new ProtocolError('Glorious command refused.');
  }

  private check(frame: Uint8Array) {
    const [report, command, target, layer] = frame;
    this.checkCommand(command!);
    const kind = series(this.board);
    if (kind === 'eternal') {
      const length = command === 3 ? 6 : target === 0x17 ? 1 : 2;
      const valid =
        command === 3
          ? target! <= 2 && frame[7] === 0 && frame[8]! >= 1 && frame[8]! <= 106
          : [0x17, 0x1e, 0x23].includes(target!);
      if (
        report !== 9 ||
        frame.length !== 64 ||
        !valid ||
        layer !== 0 ||
        frame[4] !== 1 ||
        frame[5] !== 0 ||
        frame[6] !== length ||
        frame.subarray(7 + length, 63).some(Boolean) ||
        (frame.reduce((sum, byte) => sum + byte, 0) & 255) !== 255
      )
        throw new ProtocolError('Invalid Eternal report.');
      return;
    }
    const size = kind === 'pairs' ? 256 : command === 1 ? 64 : 264;
    const valid =
      command === 5
        ? target! >= 1 && target! <= 10 && layer === 0
        : command === 8
          ? target === 0 && layer === 0 && frame[8]! < 4 && frame[9] === 1
          : target === 1 && layer! >= 1 && layer! <= 3;
    if (report !== 7 || frame.length !== size || !valid)
      throw new ProtocolError('Invalid Glorious feature report.');
  }

  async send(frames: readonly Uint8Array[]) {
    const handle = this.handle;
    const match = identify(this.group);
    if (!handle || match?.board !== this.board)
      throw new ProtocolError('Glorious device unavailable.');
    const packets = frames.map((frame) => {
      this.check(frame);
      if (frame.subarray(1 + match.size).some(Boolean))
        throw new ProtocolError('Glorious report too small for this change.');
      const data = new Uint8Array(match.size);
      data.set(frame.subarray(1, 1 + match.size));
      return data;
    });
    for (const data of packets) {
      if (handle !== this.handle) throw new ProtocolError('Glorious device disconnected.');
      if (this.board.channel === 'eternal') await handle.sendOutputReport(9, data);
      else await handle.sendFeatureReport(7, data);
      const ms = this.board.channel === 'eternal' ? 40 : data[0] === 1 || data[0] === 8 ? 550 : 150;
      await this.sleep(this.delay ?? ms);
    }
  }
}
