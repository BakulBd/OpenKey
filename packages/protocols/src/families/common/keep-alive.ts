import { ProtocolError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import type { Mutex } from './mutex.js';

/**
 * For keyboards that fall back to their own lighting unless reports keep arriving. Operations run
 * one at a time; while `holding`, `repeat` runs each time `ms` pass without an operation. One
 * instance belongs to one open connection.
 */
export class KeepAlive {
  /** Set by an operation once the keyboard shows the host's lighting, cleared to stop repeating. */
  holding = false;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;

  constructor(
    private readonly transport: HidTransport,
    private readonly repeat: () => Promise<void>,
    /** Leave out for keyboards that keep the lighting by themselves. */
    private readonly ms: number | undefined,
    /** The driver's own queue: connecting and disconnecting wait their turn in it too. */
    private readonly queue: Mutex,
  ) {}

  /** The repeating pauses for the operation and continues afterwards, also when it failed. */
  run(operation: () => Promise<void>): Promise<void> {
    return this.queue.run(async () => {
      if (this.stopped) throw new ProtocolError('Not connected');
      clearTimeout(this.timer);
      try {
        await operation();
      } finally {
        if (this.ms && this.holding && !this.stopped)
          this.timer = setTimeout(() => void this.again(), this.ms);
      }
    });
  }

  /** A failed repeat ends the repeating; the next change the user makes starts it again. */
  private again(): Promise<void> {
    return this.run(async () => {
      this.holding = false;
      await (this.transport.routine?.(this.repeat) ?? this.repeat());
      this.holding = true;
    }).catch(() => undefined);
  }

  /** The connection closes: no repeat and no change that is still waiting is sent any more. */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}
