import { ProtocolError, type KeymapState } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { ansiPackets } from './ansi.js';
import { ANSI_COMMANDS } from './constants.js';
import { frame, REPORT_BYTES, REPORT_ID } from './protocol.js';

export const rates = [125, 250, 500, 1000];

export class AnsiSession {
  private failed = false;

  constructor(
    private readonly transport: HidTransport,
    private readonly valid: Set<number>,
    private readonly canWrite: () => boolean,
  ) {}

  invalidate() {
    this.failed = true;
  }

  async #exchange(request: Uint8Array) {
    if (this.failed && request[2] !== 2)
      throw new ProtocolError('Reconnect before editing this keyboard again.');
    if (!ANSI_COMMANDS.has(request[2]!)) throw new ProtocolError('Command not allowed.');
    try {
      this.transport.drainInput();
      await this.transport.sendOutputReport(REPORT_ID, request);
      const reply = await this.transport.readInputReport(1000);
      if (!reply || reply.length !== REPORT_BYTES)
        throw new ProtocolError('Missing or incomplete EVision answer.');
      // First-generation replies have a fixed length but no documented header echo.
      return reply;
    } catch (error) {
      // A delayed response could otherwise satisfy an identical request.
      this.invalidate();
      throw error;
    }
  }

  /** `changing` runs right before the first packet that alters the keyboard. */
  async keymap(profile: number, slots: KeymapState['slots'], changing: () => Promise<void>) {
    await this.#write(ansiPackets(profile, slots, this.valid), changing);
  }

  async #write(packets: Uint8Array[], changing?: () => Promise<void>) {
    if (this.failed || packets.some((p) => !ANSI_COMMANDS.has(p[2]!)))
      throw new ProtocolError('Unavailable session or command not allowed.');
    if (!this.canWrite()) throw new ProtocolError('Enable experimental writes.');
    try {
      await this.#exchange(frame(1, 0, 0, []));
      if (this.canWrite()) await changing?.();
      for (const p of packets) {
        if (!this.canWrite()) throw new ProtocolError('Enable experimental writes.');
        await this.#exchange(p);
      }
    } finally {
      const close = this.#exchange(frame(2, 0, 0, []));
      if (this.failed) await close.catch(() => undefined);
      else await close;
    }
  }

  private async rateAt(offset: number) {
    const code = (await this.#exchange(frame(5, 56, offset, [])))[22]!;
    if (code >= rates.length) throw new ProtocolError('Unknown report rate.');
    return rates[code]!;
  }

  async rate(hz?: number) {
    const code = hz === undefined ? -1 : rates.indexOf(hz);
    if (hz !== undefined && code < 0) throw new ProtocolError('Unsupported report rate.');
    const profile = (await this.#exchange(frame(3, 44, 0, [])))[17]!;
    if (profile > 2) throw new ProtocolError('Unknown active profile.');
    const offset = profile * 42;
    const before = await this.rateAt(offset);
    if (hz === undefined || hz === before) return before;
    await this.#write([frame(6, 1, offset + 15, [code])]);
    if ((await this.rateAt(offset)) !== hz) throw new ProtocolError('Report rate did not change.');
    return hz;
  }
}
