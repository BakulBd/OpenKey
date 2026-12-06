import { Evidence } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import { ROCCAT_VID, ROCCAT_VULCAN_PROTOCOL_ID, TURTLE_BEACH_VID } from './constants.js';
import { RoccatVulcanDriver } from './driver.js';
import { ROCCAT_VULCAN_MODELS, roccatVulcanModel } from './models.js';
import type { RoccatVulcanModel } from './models.js';

export function findRoccatChannels(
  group: HidDeviceGroup,
  model: RoccatVulcanModel,
): { ctrl: HidInterfaceInfo; led: HidInterfaceInfo } | undefined {
  const ctrl = group.interfaces.find((i) =>
    i.collections.some((c) => c.usagePage === model.ctrlUsagePage && c.featureReports.length > 0),
  );
  const led = group.interfaces.find(
    (i) =>
      i !== ctrl &&
      i.collections.some(
        (c) =>
          c.usagePage === model.ledUsagePage &&
          c.outputReports.some((r) => r.reportId === 0 && r.size === 64),
      ),
  );
  return ctrl && led ? { ctrl, led } : undefined;
}

export const roccatVulcanProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: ROCCAT_VULCAN_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from OpenRGB RoccatVulcanKeyboardController facts; not yet hardware-tested by OpenKey.',
    safety:
      'Detection sends nothing. Connect reads firmware version and hardware region layout via feature report 0x09/0x0F. Disconnect always restores onboard hardware lighting mode.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'OpenRGB RoccatVulcanKeyboardController (GPL-2.0, facts only): v1/v2 control and LED interfaces, 0x09/0x0F info, 0x0E/0x15 direct toggle, 0x0D/0x11 hardware modes, 0xA1 per-key streaming',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Hardware lighting modes (Static, Wave, Default) and direct per-key RGB streaming; key remapping and Easy-Shift stay in Roccat Swarm / Swarm II.',
      'Direct per-key colours are volatile and hand lighting back to hardware mode on disconnect.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Roccat / Turtle Beach Vulcan protocol (Vulcan 100/120/TKL/Pro/II/Mini/Max, Pyro, Magma)',
  family: ROCCAT_VULCAN_PROTOCOL_ID,
  priority: 52,
  supportedDevices: `${ROCCAT_VULCAN_MODELS.length} Roccat & Turtle Beach keyboards (VID 1E7D / 10F5)`,
  supportedFirmware: 'Roccat Vulcan v1 & v2 dual-interface HID protocol',
  requiredUsagePages: [0xff01, 0xff00],
  requiredReports: ['ctrl feature report + led output id 0 64B'],
  evidence: ['OpenRGB RoccatVulcanKeyboardController (facts only)'],
  probePlan: {
    operations: [],
    autoConsent: (g) => {
      const m = roccatVulcanModel(g.identity.vendorId, g.identity.productId);
      return m
        ? { auto: true, reason: `no packet is sent: matched ${m.brand} ${m.model}` }
        : { auto: false, reason: 'not in the Roccat / Turtle Beach Vulcan model list' };
    },
    identifiedBy: 'vendor-model-list',
  },
  match(group): CandidateMatch {
    if (group.identity.vendorId !== ROCCAT_VID && group.identity.vendorId !== TURTLE_BEACH_VID) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['vendor ID is not 1E7D or 10F5'],
      };
    }
    const m = roccatVulcanModel(group.identity.vendorId, group.identity.productId);
    if (!m) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['unlisted Roccat / Turtle Beach PID'],
      };
    }
    if (!findRoccatChannels(group, m)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['missing Vulcan ctrl feature and LED output interfaces'],
      };
    }
    return {
      applicable: true,
      score: 74,
      reasons: [`${m.brand} ${m.model} (v${m.protocolVersion})`, 'dual ctrl + LED interfaces'],
      rejections: [],
    };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const m = roccatVulcanModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
    const ok = !!m && !!findRoccatChannels(ctx.group, m);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok
        ? `${m.brand} ${m.model} identified from USB ID and dual HID layout`
        : 'Not a supported Vulcan keyboard',
      steps: [
        {
          name: 'model list',
          status: ok ? 'pass' : 'fail',
          detail: ok ? `${m.brand} ${m.model}` : 'not listed',
        },
      ],
      facts: ok ? { model: `${m.brand} ${m.model}` } : {},
      identified: ok,
    };
  },
  async createDriver(group, opts) {
    const m = roccatVulcanModel(group.identity.vendorId, group.identity.productId);
    const ch = m ? findRoccatChannels(group, m) : undefined;
    if (!m || !ch) throw new Error('Not a supported Roccat / Turtle Beach Vulcan keyboard');
    return new RoccatVulcanDriver(group, ch.ctrl, ch.led, m, {
      store: opts.store,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
      ...(opts.sleep ? { sleep: opts.sleep } : {}),
    });
  },
};
