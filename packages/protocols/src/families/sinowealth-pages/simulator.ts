import { ProtocolError, TimeoutError } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { allowed, header, pages, request } from './constants.js';
import type { Page, Variant } from './constants.js';

export class SinowealthPagesSimulator {
  readonly device: MockHidDevice;
  readonly settings = new Uint8Array(1032);
  readonly palette = new Uint8Array(1032);
  readonly keys = new Uint8Array(1032);
  readonly frame = new Uint8Array(381);
  readonly silent = new Set<Page>();
  readonly frozen = new Set<Page>();
  private selected?: Page;

  constructor(variant: Variant = 'pages') {
    this.settings.set([0x5a, 0xa5], 14);
    this.settings[21] = 1;
    for (let i = 39; i < 78; i += 2) this.settings[i] = 0x24;
    this.settings[78] = 0x5a;
    // Seven colours for each effect.
    const colours = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00, 0xff00ff, 0x00ffff, 0xffffff];
    for (let i = 0; i < 21 * 7; i++) {
      const c = colours[i % 7]!;
      this.palette.set([c >> 16, (c >> 8) & 255, c & 255], 8 + i * 3);
    }
    const featureReports =
      variant === 'pages'
        ? [
            { reportId: 5, size: 5 },
            { reportId: 6, size: 1031 },
          ]
        : [{ reportId: 8, size: 381 }];
    this.device = new MockHidDevice(
      { vendorId: 0x258a, productId: 0x0049, productName: 'Keyboard' },
      [
        {
          info: {
            interfaceNumber: 1,
            collections: [
              {
                usagePage: 0xff00,
                usage: 0,
                featureReports,
                inputReports: [],
                outputReports: [],
              },
            ],
          },
          behavior: {
            onFeatureSet: (id, data) => {
              if (!allowed(variant, id, data)) throw new ProtocolError('Unexpected transfer.');
              if (id === 8) this.frame.set(data);
              else if (id === 5)
                this.selected = pages.find((p) => request(p).every((v, i) => v === data[i]));
              else {
                const page = pages.find((p) => header(p).every((v, i) => v === data[i]))!;
                if (!this.frozen.has(page)) this[page].set(data.subarray(7), 8);
              }
            },
            onFeatureGet: (id, length) => {
              const page = this.selected;
              this.selected = undefined;
              if (id !== 6 || length !== 1031 || !page) throw new ProtocolError('Unexpected read.');
              if (this.silent.has(page)) throw new TimeoutError('No page.');
              return this[page].slice(1);
            },
          },
        },
      ],
    );
  }
}
