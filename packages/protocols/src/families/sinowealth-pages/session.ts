import { ProtocolError, ReadbackMismatchError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { allowed, header, request } from './constants.js';
import type { Page, Variant } from './constants.js';
import { inspect } from './lighting.js';

export class SinoSession {
  constructor(
    readonly transport: HidTransport,
    readonly variant: Variant,
    private readonly sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
    private readonly pageTransport: HidTransport = transport,
  ) {}

  async close(): Promise<void> {
    try {
      await this.transport.close();
    } finally {
      if (this.pageTransport !== this.transport) await this.pageTransport.close();
    }
  }

  private async send(id: number, payload: Uint8Array): Promise<void> {
    if (!allowed(this.variant, id, payload)) throw new ProtocolError('Invalid lighting report.');
    const target = id === 6 ? this.pageTransport : this.transport;
    await target.sendFeatureReport(id, payload);
  }

  // A GET belongs to this transfer alone. Never race a pending GET against a timer.
  async read(page: Page): Promise<Uint8Array> {
    await this.send(5, request(page));
    const bytes = await this.pageTransport.receiveFeatureReport(6, 1031);
    if (bytes.length !== 1031) throw new ProtocolError('Wrong lighting page length.');
    const report = new Uint8Array(1032);
    report[0] = 6;
    report.set(bytes, 1);
    return report;
  }

  async commit(settings: Uint8Array, extra?: [Page, Uint8Array]): Promise<void> {
    inspect(settings);
    const changes: [Page, Uint8Array][] = extra ? [extra] : [];
    changes.push(['settings', settings]);
    for (const [page, report] of changes) {
      const payload = report.slice(1);
      payload.set(header(page));
      await this.send(6, payload);
      await this.sleep(200);
    }
    for (const [page, report] of changes) {
      const actual = await this.read(page);
      if (actual.some((v, i) => i >= 8 && v !== report[i]))
        throw new ReadbackMismatchError(`The keyboard did not keep the ${page} page.`);
    }
  }

  frame(data: Uint8Array): Promise<void> {
    return this.send(8, data.slice());
  }
}
