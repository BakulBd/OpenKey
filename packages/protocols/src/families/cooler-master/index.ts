import type { HidReportInfo } from '@openkey/hid';
import { defineDirect } from '../oem-direct/protocols.js';
import { boards, source, vendorId } from './boards.js';
import { CoolerMasterDriver } from './driver.js';

export { CoolerMasterDriver };
export * from './simulator.js';
export * from './v3.js';

const report = (r: HidReportInfo) => r.reportId === 0 && r.size === 64;

const direct = defineDirect({
  id: 'cooler-master',
  name: 'Cooler Master direct lighting',
  ids: boards.flatMap(({ model, productIds }) =>
    productIds.map((id) => ({ vendorId, productId: Number(id), model })),
  ),
  channel: (c) =>
    c.usagePage === 0xff00 &&
    c.usage === 1 &&
    c.outputReports.some(report) &&
    c.inputReports.some(report),
  channelText: 'FF00:0001 output and input id 0 64B',
  reference: source,
  canRelease: true,
  limitations: [
    'Use the vendor software for key maps and macros.',
    'JIS keyboards and ISO keyboards without a known ISO map use the ANSI layout.',
    'MasterKeys Pro L White has white LEDs and uses the brightest RGB channel for intensity.',
  ],
  make: (group, iface, model, opts) => {
    const board = boards.find((b) => b.model === model)!;
    return new CoolerMasterDriver(group, iface, board, opts);
  },
});

export const coolerMasterProtocol: typeof direct = {
  ...direct,
  manifest: {
    ...direct.manifest,
    verification: 'Based on OpenRGB facts. Simulator tested. OpenKey has not tested hardware.',
  },
  async probe(ctx) {
    const result = await direct.probe(ctx);
    if (result.identified) {
      result.summary = 'Cooler Master USB identity and lighting channel.';
    }
    return result;
  },
};
