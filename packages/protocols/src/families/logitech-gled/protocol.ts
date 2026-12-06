import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport, maxReportSize } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import {
  LOGITECH_GLED_MODELS,
  LOGITECH_GLED_PROTOCOL_ID,
  LOGITECH_GLED_REPORT_SHORT,
  LOGITECH_VID,
  logitechGledModel,
} from './constants.js';
import { LogitechGledDriver } from './driver.js';

export function findLogitechGledChannel(
  group: Pick<HidDeviceGroup, 'interfaces'>,
): HidInterfaceInfo | undefined {
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage >= 0xff00 && maxReportSize(c.outputReports, LOGITECH_GLED_REPORT_SHORT) >= 19,
    ),
  );
}

export const logitechGledProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: LOGITECH_GLED_PROTOCOL_ID,
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented cleanly from public g810-led protocol facts for 12 wired Logitech G-series RGB keyboards; verified against OpenKey simulator.',
    safety:
      'Detection sends nothing (passive USB ID + vendor report 0x11 check). Only LED effect, per-key colour, and commit packets are transmitted.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'MatMoul/g810-led (GPL-3.0, protocol facts only): Logitech G213/G410/G413/G512/G513/G610/G810/G910/G Pro wired RGB reports 0x11 & 0x12',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Wired Logitech G-series LED control is write-only; G-keys and macros stay in G HUB or OS tools.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Logitech G-Series Wired RGB (G213..G910 / G Pro)',
  family: LOGITECH_GLED_PROTOCOL_ID,
  priority: 58,
  supportedDevices: `${LOGITECH_GLED_MODELS.length} wired Logitech G-series RGB keyboards (VID 046D)`,
  supportedFirmware: 'Logitech G-Series 0x11 / 0x12 HID LED protocol',
  requiredUsagePages: [0xff43],
  requiredReports: ['19B output report ID 0x11 (+ 63B report ID 0x12 for per-key)'],
  evidence: ['MatMoul/g810-led (facts only)'],
  probePlan: {
    operations: [],
    autoConsent: (g) => {
      const m = logitechGledModel(g.identity.vendorId, g.identity.productId);
      return m
        ? { auto: true, reason: `no packet is sent: matched Logitech ${m.model}` }
        : { auto: false, reason: 'not a listed wired Logitech G-series keyboard' };
    },
    identifiedBy: 'vendor-model-list',
  },

  match(group): CandidateMatch {
    if (group.identity.vendorId !== LOGITECH_VID) {
      return { applicable: false, score: 0, reasons: [], rejections: ['vendor ID is not 046D'] };
    }
    const m = logitechGledModel(group.identity.vendorId, group.identity.productId);
    if (!m) {
      return { applicable: false, score: 0, reasons: [], rejections: ['not a wired G-LED model'] };
    }
    if (!findLogitechGledChannel(group)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['missing vendor HID report 0x11 output channel'],
      };
    }
    return {
      applicable: true,
      score: 76,
      reasons: [`Logitech ${m.model}`, 'vendor report 0x11/0x12 RGB channel'],
      rejections: [],
    };
  },

  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const m = logitechGledModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
    const ok = !!m && !!findLogitechGledChannel(ctx.group);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok ? `Logitech ${m.model} identified` : 'Not a listed Logitech G-LED keyboard',
      steps: [
        { name: 'model list', status: ok ? 'pass' : 'fail', detail: ok ? m.model : 'unlisted' },
      ],
      facts: ok ? { model: m.model } : {},
      identified: ok,
    };
  },

  async createDriver(group, opts): Promise<LogitechGledDriver> {
    const m = logitechGledModel(group.identity.vendorId, group.identity.productId);
    const ch = findLogitechGledChannel(group);
    if (!m || !ch) throw new ProtocolError('Not a supported Logitech G-LED keyboard.');
    return new LogitechGledDriver(
      group,
      ch,
      m,
      opts.store,
      async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    );
  },
};
