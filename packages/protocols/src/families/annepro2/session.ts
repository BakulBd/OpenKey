import { ProtocolError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  ALLOWED_COMMAND,
  ALLOWED_PREFIX,
  CELLS,
  GAP_MS,
  PART_BYTES,
  PARTS,
  PAYLOAD_BYTES,
} from './constants.js';

export class AnnePro2Session {
  constructor(
    private readonly transport: () => HidTransport,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  async send(reports: readonly Uint8Array[]): Promise<void> {
    // Check the whole frame before sending its first part.
    // A Node buffer's slice() would share its bytes, so copy them.
    const parts = reports.map((data) => new Uint8Array(data));
    if (parts.length !== PARTS) throw new ProtocolError('Incomplete lighting frame.');
    for (const [i, data] of parts.entries()) {
      const count = Math.min(PART_BYTES, CELLS * 3 - i * PART_BYTES);
      if (
        data.length !== PAYLOAD_BYTES ||
        !ALLOWED_PREFIX.every((v, j) => data[j] === v) ||
        data[3] !== ((PARTS << 4) | i) ||
        data[4] !== count + 4 ||
        !ALLOWED_COMMAND.every((v, j) => data[5 + j] === v) ||
        data.subarray(12 + count).some((v) => v !== 0)
      )
        throw new ProtocolError('Invalid Anne Pro 2 lighting report.');
    }
    for (const data of parts) {
      try {
        await this.transport().sendOutputReport(0, data);
      } finally {
        // Also space the next frame or retry.
        await this.sleep(GAP_MS);
      }
    }
  }
}
