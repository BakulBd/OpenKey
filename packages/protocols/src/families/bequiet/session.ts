import { ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { ALLOWED, EFFECT, CUSTOM, Op, VERSION } from './constants.js';
import { intact, reports } from './codec.js';

export function checkCommand(op: number): void {
  if (!ALLOWED.includes(op)) throw new ProtocolError('Unsupported lighting command.');
}

export class BeQuietSession {
  constructor(
    readonly transport: HidTransport,
    private readonly pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
    private readonly timeout = 1000,
  ) {}

  /** The next request number. Starts anywhere, so late replies to an earlier page do not match. */
  private next = Date.now() & 255;
  /** Requests without a reply so far; their numbers are not used again. */
  private readonly unanswered = new Set<number>();

  private take(op: number): number {
    for (let i = 0; i < 256; i++) {
      const token = this.next++ & 255;
      if (!this.unanswered.has((op << 8) | token)) return token;
    }
    throw new ProtocolError('The keyboard has stopped answering. Unplug it and connect it again.');
  }

  private async send(op: number, data: number[] = []): Promise<number> {
    checkCommand(op);
    const token = this.take(op);
    this.transport.drainInput();
    for (const report of reports(op, token, data)) await this.transport.sendOutputReport(0, report);
    return token;
  }

  private async query(op: number, data: number[] = []): Promise<Uint8Array> {
    const token = await this.send(op, data);
    this.unanswered.add((op << 8) | token);
    const until = Date.now() + this.timeout;
    while (Date.now() < until) {
      // Unsolicited reports may contain keystrokes. Keep them out of diagnostics.
      const read = () => this.transport.readInputReport(Math.max(0, until - Date.now()));
      const r = await (this.transport.routine ? this.transport.routine(read) : read());
      if (!r) break;
      if (r[3] !== 0 || r[4] !== token || r[5] !== op >>> 8 || r[6] !== (op & 255)) continue;
      if (!intact(r) || r[1] !== 0 || r[0]! < 6) throw new ProtocolError('Invalid lighting reply.');
      this.unanswered.delete((op << 8) | token);
      return r.slice(7, r[0]! + 1);
    }
    throw new TimeoutError('No reply from the Light Mount.');
  }

  async identify(): Promise<void> {
    const bytes = await this.query(Op.identify);
    if (bytes.length !== 8) throw new ProtocolError('Invalid version length.');
    if (Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('') !== VERSION)
      throw new ProtocolError('Unrecognised Light Mount version.');
  }

  async mode(): Promise<number> {
    const [value] = await this.query(Op.inspect);
    if (value !== EFFECT && value !== CUSTOM) throw new ProtocolError('Unknown lighting mode.');
    return value;
  }

  /** Asks for the mode first, because switching to custom colours clears every light. */
  async setMode(mode: number): Promise<void> {
    if ((await this.mode()) === mode) return;
    await this.send(Op.select, [mode]);
    await this.pause(50);
    if ((await this.mode()) !== mode)
      throw new ReadbackMismatchError('The keyboard did not switch its lighting mode.');
  }

  /** One colour for all lights, kept by the keyboard. Brightness in percent. */
  async solid({ r, g, b }: Rgb, brightness: number): Promise<void> {
    await this.setMode(EFFECT);
    await this.query(Op.effect, [0, 0, 0, brightness, 50, 0, r, g, b]);
  }

  async paint(chunks: number[][]): Promise<void> {
    for (const chunk of chunks) {
      await this.send(Op.paint, chunk);
      await this.pause(10);
    }
  }
}
