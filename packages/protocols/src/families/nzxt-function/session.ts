import { ProtocolError } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { reportsFor } from './codec.js';
import { ALLOWED, OUTPUT } from './constants.js';
import type { FunctionModel } from './models.js';

export class NzxtFunctionSession {
  constructor(
    private readonly transport: () => HidTransport,
    private readonly model: FunctionModel,
  ) {}

  async send(operation: 'start' | 'frame', colors?: readonly Rgb[]): Promise<void> {
    if (!(operation === 'start' && !colors) && !(operation === 'frame' && colors))
      throw new ProtocolError('NZXT operation not allowed.');
    const reports = reportsFor(this.model, colors);
    for (const index of operation === 'start' ? [0, 1] : [2, 3, 4, 5]) {
      const data = reports[index]!;
      if (!ALLOWED[index]!.every((byte, i) => byte === data[i]))
        throw new ProtocolError('Invalid NZXT report.');
      await this.transport().sendOutputReport(OUTPUT, data);
    }
  }
}
