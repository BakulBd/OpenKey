import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeOperation, ProtocolDefinition } from '../../registry.js';
import { SOURCE } from './constants.js';
import { Raven68Driver } from './driver.js';
import { FW_PREFIX, identify, modelOf, MODELS } from './models.js';
import { Raven68Session } from './session.js';

function channel(g: HidDeviceGroupInfo) {
  if (g.transportHint !== 'usb' || !modelOf(g.identity)) return undefined;
  return g.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === 1 &&
        c.usage === 0 &&
        (i.sizesKnown === false ||
          [c.inputReports, c.outputReports].every((list) =>
            list.some((r) => r.reportId === 0 && r.size === 64),
          )),
    ),
  );
}

const operations: ProbeOperation[] = ['55 01', '55 03', '55 07', '55 02', ''].map(
  (payloadPrefix) => ({
    payloadPrefix,
    level: 'handshake',
    collection: '0001:0000',
    reportId: 0,
    op: payloadPrefix ? 'output' : 'input-read',
    evidence: Evidence.INFERRED,
    effect: ['55 01', '55 02'].includes(payloadPrefix) ? 'volatile' : 'none',
    purpose: 'Open a session, read firmware and factory keys, then close it.',
  }),
);

export const raven68Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: 'raven68',
  family: 'raven68',
  name: 'G-COME Raven68 HE',
  priority: 50,
  supportedDevices: MODELS.map((m) => m.name).join(', '),
  supportedFirmware: `${FW_PREFIX} any build date`,
  requiredUsagePages: [1],
  requiredReports: ['64-byte input and output, report 0'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Based on community captures. Tested with a simulator only.',
    safety: 'Bounded bank writes with full readback.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    limitations: [
      'Only the Raven68 HE was tried by the source project. The Raven61 HE and ABT68 use the same maker’s driver.',
      'Changing polling rate can disconnect the keyboard.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations,
    autoConsent: (g) => ({
      auto: !!channel(g),
      reason: 'Raven68 USB identity and reports required',
    }),
  },
  match(g) {
    return channel(g)
      ? { applicable: true, score: 92, reasons: [modelOf(g.identity)!.name], rejections: [] }
      : { applicable: false, score: 0, reasons: [], rejections: ['No Raven68 USB channel'] };
  },
  async probe(ctx) {
    const port = channel(ctx.group);
    const failure = {
      confidence: Evidence.HYPOTHESIS,
      summary: 'Raven68 not identified',
      steps: [],
      facts: {},
    };
    const model = modelOf(ctx.group.identity);
    if (!port || !model) return { ...failure, status: 'fail' };
    if (ctx.level !== 'handshake') return { ...failure, status: 'skipped' };
    try {
      const { firmware } = await identify(new Raven68Session(await ctx.open(port)), model);
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.OBSERVED,
        summary: model.name,
        steps: [{ name: 'Firmware and factory matrix', status: 'pass', detail: firmware }],
        facts: { firmware, model: model.name },
      };
    } catch {
      return { ...failure, status: 'fail' };
    }
  },
  async createDriver(group, opts) {
    const port = channel(group);
    const model = modelOf(group.identity);
    if (!port || !model) throw new ProtocolError('Missing Raven68 channel.');
    return new Raven68Driver(group.identity, model, opts.store, async () => {
      const io = new LoggingTransport(await group.openInterface(port), opts.log);
      return new Raven68Session(io, opts.cmdDelayMs);
    });
  },
};
