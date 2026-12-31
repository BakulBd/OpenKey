import { ProtocolError } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { OUTPUT, VENDOR } from './constants.js';
import { NZXT_FUNCTION_MODELS } from './models.js';

export class NzxtFunctionSimulator {
  readonly device: MockHidDevice;
  frame: Uint8Array[] = [];

  constructor(productId = 0x2103) {
    const model = NZXT_FUNCTION_MODELS.find((m) => m.productId === productId);
    if (!model) throw new ProtocolError('Unknown NZXT keyboard.');
    let step = 0;
    const pending: Uint8Array[] = [];
    this.device = new MockHidDevice({ vendorId: VENDOR, productId, productName: model.model }, [
      {
        info: {
          interfaceNumber: 1,
          collections: [
            {
              // Placeholder usages for the mock only. Detection uses the output report.
              usagePage: 0,
              usage: 0,
              inputReports: [],
              featureReports: [],
              outputReports: [{ reportId: OUTPUT, size: 64 }],
            },
          ],
        },
        behavior: {
          onOutput: (id, data) => {
            if (id !== OUTPUT) throw new ProtocolError('Wrong output report.');
            if (data[0] === 0x81 && data[2] === 0x84) step = 0;
            if (data[0] === 0xbd && step >= 2) step = 2;
            const expected = [
              [0x81, 0, 0x84],
              [0x81, 0, 0x86],
              [0xbd, 3],
              [61, 2],
              [61, 1],
              [38, 0],
            ];
            if (
              data.length !== (step < 2 ? 9 : 64) ||
              expected[step]!.some((v, i) => data[i] !== v)
            )
              throw new ProtocolError('Unexpected NZXT payload.');
            if (step >= 2) pending[step - 2] = data.slice();
            if (++step === 6) {
              this.frame = pending.slice();
              step = 2;
            }
          },
        },
      },
    ]);
  }
}
