import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { HidCollection } from '@openkey/hid';

/** A direct-lighting keyboard: one vendor collection that accepts reports and keeps them for tests. */
export class DirectSimulator {
  readonly device: MockHidDevice;
  readonly reports: { op: 'feature' | 'output'; id: number; data: Uint8Array }[] = [];

  constructor(identity: DeviceIdentity, collection: HidCollection) {
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: 0x01,
              usage: 0x06,
              inputReports: [],
              outputReports: [],
              featureReports: [],
            },
          ],
        },
        behavior: {},
      },
      {
        info: { collections: [collection] },
        behavior: {
          onFeatureSet: (id, d) => void this.reports.push({ op: 'feature', id, data: d.slice() }),
          onOutput: (id, d) => void this.reports.push({ op: 'output', id, data: d.slice() }),
        },
      },
    ]);
  }
}

const col = (
  usagePage: number,
  feature: [number, number] | null,
  output: [number, number] | null,
): HidCollection => ({
  usagePage,
  usage: 0x01,
  inputReports: [],
  outputReports: output ? [{ reportId: output[0], size: output[1] }] : [],
  featureReports: feature ? [{ reportId: feature[0], size: feature[1] }] : [],
});

export const bloodyB820RSimulator = () =>
  new DirectSimulator(
    { vendorId: 0x09da, productId: 0xfa10, productName: 'Bloody B820R' },
    { ...col(0xff52, [7, 63], null), usage: 0x0210 },
  );
export const hyperxOriginsSimulator = () =>
  new DirectSimulator(
    { vendorId: 0x0951, productId: 0x16e5, productName: 'HyperX Alloy Origins' },
    col(0xff90, [0, 64], null),
  );
export const hyperxAlloyElite2Simulator = (vendorId = 0x0951, productId = 0x1711) =>
  new DirectSimulator(
    { vendorId, productId, productName: 'HyperX Alloy Elite 2' },
    col(0xff90, [0, 64], null),
  );
export const hyperxAlloyOrigins60Simulator = (vendorId = 0x0951, productId = 0x1734) =>
  new DirectSimulator(
    {
      vendorId,
      productId,
      productName: productId === 0x038f ? 'HyperX Alloy Origins 65' : 'HyperX Alloy Origins 60',
    },
    col(0xff90, [0, 64], null),
  );
export const hyperxAlloyOrigins65Simulator = () => hyperxAlloyOrigins60Simulator(0x03f0, 0x038f);
export const hyperxOrigins265Simulator = () =>
  new DirectSimulator(
    { vendorId: 0x03f0, productId: 0x0cc2, productName: 'HyperX Origins 2 65' },
    col(0xff00, null, [0x44, 64]),
  );
export const hyperxAlloyFpsSimulator = () =>
  new DirectSimulator(
    { vendorId: 0x0951, productId: 0x16dc, productName: 'HyperX Alloy FPS RGB' },
    col(0xff01, [7, 263], null),
  );
export const hyperxAlloyOriginsCoreSimulator = (vendorId = 0x0951, productId = 0x16e6) =>
  new DirectSimulator(
    { vendorId, productId, productName: 'HyperX Alloy Origins Core' },
    col(0xff90, null, [0, 64]),
  );
export const xpgSummonerSimulator = () =>
  new DirectSimulator(
    { vendorId: 0x125f, productId: 0x9418, productName: 'XPG Summoner' },
    col(0xff01, null, [7, 264]),
  );
export const hyteKeebTklSimulator = () =>
  new DirectSimulator(
    { vendorId: 0x3402, productId: 0x0300, productName: 'HYTE Keeb TKL' },
    { ...col(0xff11, [0, 8], [0, 64]), usage: 0xf0 },
  );
export const duckySimulator = (productId = 0x0348) =>
  new DirectSimulator(
    { vendorId: 0x04d9, productId, productName: 'Ducky One 2 RGB' },
    col(0xff00, null, [0, 64]),
  );

/** A SteelSeries Apex lighting channel: answers the firmware read, keeps commands and frames. */
export class SteelSeriesSimulator {
  readonly device: MockHidDevice;
  readonly commands: number[] = [];
  readonly frames: Uint8Array[] = [];
  constructor(productId = 0x1614, firmware = '1.19.7') {
    this.device = new MockHidDevice(
      { vendorId: 0x1038, productId, productName: 'SteelSeries Apex Pro TKL' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0x01,
                usage: 0x06,
                inputReports: [],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
        {
          info: {
            collections: [
              {
                usagePage: 0xffc0,
                usage: 0x01,
                inputReports: [{ reportId: 0, size: 64 }],
                outputReports: [{ reportId: 0, size: 64 }],
                featureReports: [{ reportId: 0, size: 642 }],
              },
            ],
          },
          behavior: {
            onOutput: (_id, d, ctx) => {
              this.commands.push(d[0]!);
              if (d[0] === 0x90) {
                const r = new Uint8Array(64);
                r[0] = 0x90;
                r.set(new TextEncoder().encode(firmware), 1);
                ctx.emitInput(r);
              }
            },
            onFeatureSet: (_id, d) => void this.frames.push(d.slice()),
          },
        },
      ],
    );
  }
}

/** A wired Apex Pro Mini: lighting, and the profile image that holds the switch settings. */
export class ApexMiniSimulator {
  readonly device: MockHidDevice;
  readonly frames: Uint8Array[] = [];
  /** The profile of 11,500 bytes. Every key acts at 2.0 mm, without Rapid Trigger. */
  readonly image = new Uint8Array(11500);

  constructor() {
    const { image } = this;
    image.fill(113, 786, 854);
    image.fill(106, 856, 924);
    image.fill(2, 1136, 1204);
    let crc = 0xffffffff;
    for (let i = 2; i < 11298; i++) {
      crc ^= image[i + 3 - 2 * ((i - 2) % 4)]! << 24;
      for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ ((crc >>> 31) * 0x04c11db7);
    }
    new DataView(image.buffer).setUint32(11298, crc, true);
    let last = new Uint8Array(512);
    this.device = new MockHidDevice(
      { vendorId: 0x1038, productId: 0x161e, productName: 'SteelSeries Apex Pro Mini' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0xffc0,
                usage: 0x01,
                inputReports: [{ reportId: 0, size: 64 }],
                outputReports: [{ reportId: 0, size: 64 }],
                featureReports: [{ reportId: 0, size: 512 }],
              },
            ],
          },
          behavior: {
            onOutput: (_id, d, ctx) => {
              if (d[0] === 0x90) {
                const r = new Uint8Array(64);
                r[0] = 0x90;
                r.set(new TextEncoder().encode('1.19.7'), 2);
                ctx.emitInput(r);
              } else if ([0x02, 0xb1, 0xb2, 0x34].includes(d[0]!)) {
                if (d[0] === 0x02) image.fill(0xff);
                ctx.emitInput(d.slice());
              }
            },
            onFeatureSet: (_id, d) => {
              last = d.slice();
              if (d[0] === 0x03) image.set(d.subarray(7, 507), d[5]! + 256 * d[6]!);
              else if (d[0] !== 0x83) this.frames.push(last);
            },
            onFeatureGet: () => {
              const at = last[5]! + 256 * last[6]!;
              const r = new Uint8Array(512);
              r.set(image.subarray(at, at + 500));
              return last[0] === 0x83 ? r : last;
            },
          },
        },
      ],
    );
  }
}
