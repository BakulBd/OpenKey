import { ProtocolError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  ALLOWED,
  ANSWERS,
  Head,
  IDENTIFY,
  READ,
  REPORT_ID,
  decodeDistances,
  decodeIdentity,
  decodePairs,
  packet,
} from './codec.js';
import type { DistanceKind, Identity } from './codec.js';

/** The maker's app sends the next packet once the keyboard has answered the last one. */
export class ClassicSession {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly transport: HidTransport,
    private readonly timeoutMs = 2000,
  ) {}

  /** Sends one packet and collects the answers that belong to it. */
  private exchange(
    p: Uint8Array,
    mine: (r: Uint8Array) => boolean,
    count = 1,
  ): Promise<Uint8Array[]> {
    if (!ALLOWED.has(p[0]!))
      return Promise.reject(
        new ProtocolError(`OpenKey never sends command 0x${p[0]!.toString(16)} to this keyboard.`),
      );
    const run = async () => {
      this.transport.drainInput();
      await this.transport.sendOutputReport(REPORT_ID, p);
      const deadline = Date.now() + this.timeoutMs;
      const got: Uint8Array[] = [];
      while (got.length < count) {
        const left = deadline - Date.now();
        const r = left > 0 ? await this.transport.readInputReport(left) : null;
        if (!r) throw new TimeoutError('The DrunkDeer keyboard did not answer in time.');
        if (r[0] === p[0] && mine(r)) got.push(r);
      }
      return got;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async send(packets: readonly Uint8Array[]): Promise<void> {
    for (const p of packets)
      await this.exchange(p, p[0] === Head.REMAP ? (r) => r[1] === 2 && r[2] === 4 : () => true);
  }

  async identify(): Promise<Identity> {
    const [r] = await this.exchange(IDENTIFY, (x) => x[1] === 2 && x[2] === 0);
    return decodeIdentity(r!);
  }

  /** Fine keyboards only; anything else would not understand the question. */
  async readDistances(kind: DistanceKind): Promise<number[]> {
    const [ask, answer] = READ[kind];
    return decodeDistances(
      await this.exchange(packet(Head.DISTANCE_WORD, 7, ask), (r) => r[1] === answer, ANSWERS),
    );
  }
  async readPairs(): Promise<[number, number][]> {
    const [r] = await this.exchange(packet(Head.PAIRS, 5), (x) => x[1] === 6);
    return decodePairs(r!);
  }
}
