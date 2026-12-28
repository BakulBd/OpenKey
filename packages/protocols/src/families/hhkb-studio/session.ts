import { ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { KeymapState, LayerId } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  ACTIVE,
  CHUNK,
  PROFILE_BYTES,
  READ,
  SELECT,
  SIZE,
  TYPE,
  WRITE,
  allowed,
} from './constants.js';
import { layers, patch, prepare, unpack } from './keys.js';
import type { US } from './models.js';

export class StudioSession {
  private tail = Promise.resolve();
  private stopped = false;

  constructor(
    readonly transport: HidTransport,
    private readonly timeoutMs = 1000,
  ) {}

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async send(packet: readonly number[]): Promise<void> {
    if (!allowed(packet)) throw new ProtocolError('Unsupported Studio command.');
    const out = new Uint8Array(SIZE);
    out.set(packet);
    this.transport.drainInput();
    await this.transport.sendOutputReport(0, out);
  }

  private async exchange(packet: readonly number[]): Promise<Uint8Array> {
    if (this.stopped) throw new ProtocolError('Reconnect the keyboard before continuing.');
    try {
      await this.send(packet);
      // Profile changes produce two reports. Neither acknowledgement proves the change.
      for (let count = packet[0] === SELECT[0] ? 2 : 1; ; count--) {
        const reply = await this.transport.readInputReport(this.timeoutMs);
        if (!reply) throw new TimeoutError('No Studio reply.');
        if (reply.length !== SIZE) throw new ProtocolError('Incomplete Studio reply.');
        if (count === 1) return reply;
      }
    } catch (error) {
      // There is no transaction number to distinguish a late reply.
      this.stopped = true;
      throw error;
    }
  }

  identify(model: typeof US): Promise<string> {
    return this.enqueue(async () => {
      const reply = await this.exchange(TYPE);
      const type = new TextDecoder().decode(reply.subarray(3)).split('\0')[0]!;
      if (!['', '-EM', '-PPM'].some((suffix) => type === model.type + suffix))
        throw new ProtocolError('Unexpected HHKB Studio model.');
      return type;
    });
  }

  private async current(): Promise<number> {
    const r = await this.exchange(ACTIVE);
    const profile = r[3]! * 256 + r[4]!;
    if (profile > 3) throw new ProtocolError('Invalid Studio profile.');
    return profile;
  }

  profile(): Promise<number> {
    return this.enqueue(() => this.current());
  }

  private async select(index: number): Promise<void> {
    await this.exchange([...SELECT, 0, index]);
    if ((await this.current()) !== index)
      throw new ReadbackMismatchError('The keyboard did not select the requested profile.');
  }

  private async transfer(data?: Uint8Array, before?: Uint8Array): Promise<Uint8Array> {
    const result = new Uint8Array(PROFILE_BYTES);
    for (let at = 0; at < PROFILE_BYTES; at += CHUNK) {
      const n = Math.min(CHUNK, PROFILE_BYTES - at);
      const header = [at >> 8, at & 255, n];
      if (data && before) {
        const part = data.subarray(at, at + n);
        if (part.some((b, i) => b !== before[at + i]))
          await this.exchange([WRITE, ...header, ...part]);
      } else {
        const r = await this.exchange([READ, ...header]);
        result.set(r.subarray(4, 4 + n), at);
      }
    }
    return result;
  }

  keymap(ids: readonly LayerId[], edits: KeymapState[], profile?: number): Promise<KeymapState[]> {
    return this.enqueue(async () => {
      if (
        ids.some((id) => !layers.includes(id)) ||
        (profile !== undefined && ![0, 1, 2, 3].includes(profile))
      )
        throw new ProtocolError('Invalid layer or profile.');
      const changes = edits.flatMap(prepare);
      const previous = await this.current();
      const change = profile !== undefined && profile !== previous;
      let completed = false;
      try {
        if (change) await this.select(profile);
        const data = await this.transfer();
        if (changes.length) {
          const next = data.slice();
          patch(next, changes);
          await this.transfer(next, data);
          const actual = await this.transfer();
          if (actual.some((b, i) => b !== next[i]))
            throw new ReadbackMismatchError('The Studio keymap did not match the change.');
        }
        const result = ids.map((id) => unpack(data, id));
        completed = true;
        return result;
      } finally {
        if (change) {
          // After a lost answer only attempt restoration. Never consume another reply.
          const undo = this.stopped ? this.send([...SELECT, 0, previous]) : this.select(previous);
          if (completed) await undo;
          else await undo.catch(() => undefined);
        }
      }
    });
  }

  close(): Promise<void> {
    return this.enqueue(async () => {
      this.stopped = true;
      await this.transport.close();
    });
  }
}
