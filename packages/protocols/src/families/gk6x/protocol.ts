import { Evidence, ProtocolError } from '@openkey/core';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeOperation, ProtocolDefinition } from '../../registry.js';
import { QUESTIONS, SOURCE, USB } from './constants.js';
import { Gk6xDriver } from './driver.js';
import { Gk6xSession, MACROS } from './session.js';

/** The interface with 64-byte reports both ways, which is how the program finds it too. */
function channel(g: HidDeviceGroupInfo) {
  const { vendorId, productId } = g.identity;
  if (vendorId !== USB.vendorId || productId !== USB.productId) return undefined;
  if (g.transportHint === 'bluetooth' || g.transportHint === '2.4ghz') return undefined;
  return g.interfaces.find((i) =>
    i.collections.some((c) =>
      [c.inputReports, c.outputReports].every((reports) =>
        reports.some((r) => r.reportId === 0 && r.size === 64),
      ),
    ),
  );
}

const ASKS = { 9: 'the size of its key table', 1: 'its firmware', 8: 'its model number' };

const operations = QUESTIONS.flatMap((question): ProbeOperation[] => {
  const common = {
    level: 'handshake',
    reportId: 0,
    effect: 'none',
    collection: 'vendor input/output',
    evidence: Evidence.INFERRED,
  } as const;
  return [
    {
      ...common,
      op: 'output',
      payloadPrefix: `01 0${question}`,
      purpose: `Ask the keyboard for ${ASKS[question]}`,
    },
    {
      ...common,
      op: 'input-read',
      payloadPrefix: '',
      purpose: 'Read the answer and check its checksum',
    },
  ];
});

export const gk6xProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: 'gk6x',
  family: 'gk6x',
  name: 'GK6X keyboards (GK61, GK64, GK84 …)',
  priority: 50,
  supportedDevices: 'Skyloong, Epomaker, HK Gaming and other keyboards for the GK6X program',
  supportedFirmware: 'Models whose model and firmware number are on record',
  requiredUsagePages: [],
  requiredReports: ['64-byte input and output, report 0'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Tested with a simulated keyboard only.',
    safety:
      'Connecting only asks for the model. A change stores a whole layer; the keyboard confirms it but cannot be asked for it.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    limitations: [
      'The first change of a layer replaces what another program stored there.',
      'The Fn key and the Fn layer of the base layer are fixed in the keyboard.',
      `Up to ${MACROS} macros, each played once. Colours stand still; the moving effects are not offered.`,
      'Two keyboards of the same model without a serial number share what OpenKey remembers.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations,
    autoConsent: (g) => ({
      auto: !!channel(g),
      reason: 'USB number and reports of a GK6X keyboard; it is only asked for its model',
    }),
  },
  match(g) {
    return channel(g)
      ? {
          applicable: true,
          score: 90,
          reasons: ['USB number 1EA7:0907 with 64-byte reports both ways'],
          rejections: [],
        }
      : {
          applicable: false,
          score: 0,
          reasons: [],
          rejections: ['Not a GK6X keyboard on its cable'],
        };
  },
  async probe(ctx) {
    const iface = channel(ctx.group);
    const unknown = { confidence: Evidence.HYPOTHESIS, steps: [], facts: {} };
    if (!iface || ctx.level !== 'handshake')
      return {
        ...unknown,
        status: 'skipped',
        summary: 'The keyboard has to be asked for its model number.',
      };
    try {
      const info = await new Gk6xSession(await ctx.open(iface)).identify();
      const model = info.layout.name;
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.OBSERVED,
        summary: model,
        facts: { model, modelId: info.id, firmware: info.version, slots: info.count },
        steps: [{ name: 'Model number', detail: model, status: 'pass' }],
      };
    } catch (e) {
      return { ...unknown, status: 'fail', summary: String(e) };
    }
  },
  async createDriver(group, opts) {
    const iface = channel(group);
    if (!iface) throw new ProtocolError('This keyboard has no settings channel.');
    return new Gk6xDriver(group, iface, opts);
  },
};
