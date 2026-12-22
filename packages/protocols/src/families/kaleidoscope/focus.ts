import { ProtocolError, SafetyBlockedError, TimeoutError } from '@openkey/core';
import type { ByteChannel } from '../zmk/rpc.js';

const commands = new Set([
  'help',
  'version',
  'hardware.version',
  'hardware.layout',
  'keymap.custom',
  'keymap.default',
  'keymap.onlyCustom',
  'settings.defaultLayer',
]);

/** The firmware's receive buffer is small, so long commands are sent in paced pieces. */
const CHUNK = 200;

export interface FocusOptions {
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class Focus {
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;
  private cancel?: () => void;

  constructor(
    private readonly channel: ByteChannel,
    private readonly options: FocusOptions = {},
  ) {}

  async command(name: string, args: readonly (number | string)[] = []): Promise<string> {
    if (!commands.has(name) || (args.length && name !== 'keymap.custom'))
      throw new SafetyBlockedError('Blocked Focus command or arguments.');
    const words = [name];
    for (const arg of args) {
      const word = String(arg);
      if (!/^\d+$/.test(word) || Number(word) > 65535)
        throw new SafetyBlockedError('Focus arguments must be decimal uint16 values.');
      words.push(word);
    }
    const bytes = new TextEncoder().encode(words.join(' ') + '\n');
    const result = this.queue.then(() => this.exchange(bytes));
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async exchange(bytes: Uint8Array): Promise<string> {
    if (this.closed) throw new ProtocolError('Reconnect the Focus serial port.');
    const sleep =
      this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let off: (() => void) | undefined;
    // One deadline covers every chunk, so a port that stops accepting data cannot hang a write.
    const failed = new Promise<never>((_, reject) => {
      this.cancel = () => reject(new ProtocolError('Focus session closed.'));
      timer = setTimeout(
        () => reject(new TimeoutError('Focus timed out. Reconnect the serial port.')),
        this.options.timeoutMs ?? 2000 + Math.ceil(bytes.length / CHUNK) * 50,
      );
    });
    const run = async (): Promise<string> => {
      let i = 0;
      for (; i + CHUNK < bytes.length; i += CHUNK) {
        await this.channel.write(bytes.subarray(i, i + CHUNK));
        await sleep(5);
        if (this.closed) throw new ProtocolError('Focus session closed.');
      }
      // Register before writing the newline, which can deliver a reply synchronously.
      const answer = new Promise<string>((resolve) => {
        let body = '';
        const decoder = new TextDecoder();
        off = this.channel.onData((chunk) => {
          body += decoder.decode(chunk, { stream: true });
          if (body.endsWith('\r\n.\r\n')) resolve(body.slice(0, -5).trim());
          else if (body.endsWith('\n.\n')) resolve(body.slice(0, -3).trim());
        });
      });
      await this.channel.write(bytes.subarray(i));
      return answer;
    };
    try {
      return await Promise.race([run(), failed]);
    } catch (error) {
      // Focus has no request IDs. A late reply would desynchronise every later command.
      this.closed = true;
      throw error;
    } finally {
      clearTimeout(timer);
      this.cancel = undefined;
      off?.();
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.cancel?.();
    await this.channel.close();
  }
}
