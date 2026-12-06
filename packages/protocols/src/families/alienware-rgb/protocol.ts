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
  ALIENWARE_MODELS,
  ALIENWARE_PROTOCOL_ID,
  ALIENWARE_REPORT_BYTES,
  ALIENWARE_VID,
  AlienwareRgbDriver,
  alienwareModel,
} from './driver.js';

export function findAlienwareChannel(
  group: Pick<HidDeviceGroup, 'interfaces'>,
): HidInterfaceInfo | undefined {
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) => c.usagePage >= 0xff00 && maxReportSize(c.outputReports, 0) === ALIENWARE_REPORT_BYTES,
    ),
  );
}

export const alienwareProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: ALIENWARE_PROTOCOL_ID,
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented cleanly from public k-rgb protocol facts for Alienware AW410K and AW510K keyboards; verified against OpenKey simulator.',
    safety:
      'Detection sends nothing (passive USB ID + 64B vendor interface check). Only RGB effect and per-key colour frames are sent.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'BusyBeaverSoftware/k-rgb (GPL-2.0, protocol facts only): Alienware AW410K (04F2:1968) & AW510K (04F2:1830) 64B HID lighting',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Alienware keyboard lighting is write-only; AWCC macro assignments stay in Alienware Command Center.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Alienware RGB protocol (AW410K & AW510K)',
  family: ALIENWARE_PROTOCOL_ID,
  priority: 56,
  supportedDevices: `${ALIENWARE_MODELS.length} Alienware RGB mechanical keyboards (AW410K 04F2:1968, AW510K 04F2:1830)`,
  supportedFirmware: 'Alienware 64B output + feature RGB protocol',
  requiredUsagePages: [0xff00],
  requiredReports: ['64B output + 64B feature report'],
  evidence: ['BusyBeaverSoftware/k-rgb (facts only)'],
  probePlan: {
    operations: [],
    autoConsent: (g) => {
      const m = alienwareModel(g.identity.vendorId, g.identity.productId);
      return m
        ? { auto: true, reason: `no packet is sent: matched Alienware ${m.model}` }
        : { auto: false, reason: 'not a listed Alienware RGB keyboard' };
    },
    identifiedBy: 'vendor-model-list',
  },

  match(group): CandidateMatch {
    if (group.identity.vendorId !== ALIENWARE_VID) {
      return { applicable: false, score: 0, reasons: [], rejections: ['vendor ID is not 04F2'] };
    }
    const m = alienwareModel(group.identity.vendorId, group.identity.productId);
    if (!m) {
      return { applicable: false, score: 0, reasons: [], rejections: ['not AW410K or AW510K'] };
    }
    if (!findAlienwareChannel(group)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['missing 64B vendor HID output report'],
      };
    }
    return {
      applicable: true,
      score: 74,
      reasons: [`Alienware ${m.model}`, '64-byte vendor RGB channel'],
      rejections: [],
    };
  },

  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const m = alienwareModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
    const ok = !!m && !!findAlienwareChannel(ctx.group);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok ? `Alienware ${m.model} identified` : 'Not a listed Alienware keyboard',
      steps: [
        { name: 'model list', status: ok ? 'pass' : 'fail', detail: ok ? m.model : 'unlisted' },
      ],
      facts: ok ? { model: m.model } : {},
      identified: ok,
    };
  },

  async createDriver(group, opts): Promise<AlienwareRgbDriver> {
    const m = alienwareModel(group.identity.vendorId, group.identity.productId);
    const ch = findAlienwareChannel(group);
    if (!m || !ch) throw new ProtocolError('Not a supported Alienware RGB keyboard.');
    return new AlienwareRgbDriver(
      group,
      ch,
      m,
      opts.store,
      async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    );
  },
};
