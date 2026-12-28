import { ProtocolError, sleep as realSleep } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  READ_COMMANDS,
  WRITE_COMMANDS,
  Cmd,
  IDENTITY_BYTES,
  INFO_IDENTITY,
  PAGE_BYTES,
  PAGE_READ_RETRIES,
  PAGE_RETRY_DELAY_MS,
  POWER_BYTES,
  POWER_PARAM,
  REPORT_BYTES,
  RETRY_DELAY_MS,
  SETTINGS_PAGE_BYTES,
  SETTLE_DELAY_MS,
  SET_RETRIES,
  TRANSFER_DELAY_MS,
} from './constants.js';
import { frame, packageCount, replyData, writeFrames } from './frame.js';
import { isValidPage } from './page.js';

export interface ByTechSessionOptions {
  /** Delay before every transfer (vendor driver: 20 ms). Tests pass 0. */
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** One open command channel. Every transfer is paced like the vendor driver; nothing is cached. */
export class ByTechSession {
  private readonly delay: number;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Refuses every write, for a model whose real keyboard could not take one. */
  readOnly = false;

  constructor(
    readonly transport: HidTransport,
    readonly reportId: number,
    opts: ByTechSessionOptions = {},
  ) {
    this.delay = opts.delayMs ?? TRANSFER_DELAY_MS;
    this.sleep = opts.sleep ?? realSleep;
  }

  private async setFeature(report: Uint8Array): Promise<void> {
    let last: unknown;
    for (let i = 0; i < SET_RETRIES; i++) {
      try {
        await this.transport.sendFeatureReport(this.reportId, report);
        return;
      } catch (e) {
        last = e;
        await this.sleep(this.delay === 0 ? 0 : RETRY_DELAY_MS);
      }
    }
    throw last;
  }

  /**
   * Transfers run one after another: a read is a request and a reply on the same report, so two
   * at once (two editors loading together) would take each other's replies.
   */
  private queue: Promise<unknown> = Promise.resolve();
  private serial<T>(run: () => Promise<T>): Promise<T> {
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Requests `len` bytes with a read command (bit 7 set) and returns them. */
  read(command: number, parameter: number, len: number): Promise<Uint8Array> {
    if (!READ_COMMANDS.has(command)) return Promise.reject(new Error('Read command refused'));
    return this.serial(() => this.readNow(command, parameter, len));
  }

  private async readNow(command: number, parameter: number, len: number): Promise<Uint8Array> {
    const n = packageCount(len);
    const out = new Uint8Array(len);
    for (let index = 0, got = 0; index < n; index++) {
      const chunk = Math.min(PAGE_BYTES, len - got);
      await this.sleep(this.delay);
      await this.setFeature(frame(command, parameter, n, index, undefined, chunk));
      await this.sleep(this.delay);
      const reply = await this.transport.receiveFeatureReport(this.reportId, REPORT_BYTES);
      out.set(replyData(reply, command, chunk, this.reportId), got);
      got += chunk;
    }
    return out;
  }

  /** Sends `data` with a write command, split into numbered packages. */
  write(command: number, parameter: number, data: Uint8Array): Promise<void> {
    if (this.readOnly)
      return Promise.reject(
        new ProtocolError(
          'OpenKey only reads this keyboard: a real one stopped answering after a change.',
        ),
      );
    if (!WRITE_COMMANDS.has(command)) return Promise.reject(new Error('Write command refused'));
    return this.serial(async () => {
      for (const report of writeFrames(command, parameter, data)) {
        await this.sleep(this.delay);
        await this.setFeature(report);
      }
    });
  }

  /** The six-byte model code the vendor driver matches against `Psd=` (strictly one read). */
  identity(): Promise<Uint8Array> {
    return this.read(Cmd.GET_INFO, INFO_IDENTITY, IDENTITY_BYTES);
  }

  /**
   * Reads the 128-byte settings page. Like the vendor driver, retries up to 5 times if the `5A A5`
   * end marker is missing (e.g. while the SinoWealth MCU is still flushing flash).
   */
  async readSettingsPage(): Promise<Uint8Array> {
    let last: Uint8Array = new Uint8Array(SETTINGS_PAGE_BYTES);
    for (let attempt = 0; attempt < PAGE_READ_RETRIES; attempt++) {
      last = await this.read(Cmd.GET_LED, 0, SETTINGS_PAGE_BYTES);
      if (isValidPage(last)) return last;
      if (attempt + 1 < PAGE_READ_RETRIES) {
        await this.sleep(this.delay === 0 ? 0 : PAGE_RETRY_DELAY_MS);
      }
    }
    return last;
  }

  /** Writes the settings page with the vendor driver's 60 ms flash-commit settle window. */
  async writeSettingsPage(page: Uint8Array): Promise<void> {
    if (this.delay > 0) await this.sleep(SETTLE_DELAY_MS);
    await this.write(Cmd.SET_LED, 0, page);
    if (this.delay > 0) await this.sleep(SETTLE_DELAY_MS);
  }

  /** Reads battery percentage via `GET_POWER (0x87 / 0x02)` on tri-mode boards, or null if unsupported. */
  async readBattery(): Promise<number | null> {
    try {
      const r = await this.read(Cmd.GET_POWER, POWER_PARAM, POWER_BYTES);
      const pct = r[0] ?? 0;
      return pct > 0 && pct <= 100 ? pct : null;
    } catch {
      return null;
    }
  }
}
