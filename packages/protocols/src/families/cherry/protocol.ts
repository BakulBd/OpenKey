import { Evidence } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidCollection, HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import {
  CHERRY_PROTOCOL_ID,
  CHERRY_REPORT_BYTES,
  CHERRY_REPORT_ID,
  CHERRY_USAGE_PAGE,
  CHERRY_VENDOR_ID,
} from './constants.js';
import { CherryDriver } from './driver.js';
import { CHERRY_MODELS, cherryModel } from './models.js';

const isCherryCollection = (c: HidCollection) =>
  c.usagePage === CHERRY_USAGE_PAGE &&
  c.outputReports.some((r) => r.reportId === CHERRY_REPORT_ID && r.size === CHERRY_REPORT_BYTES);

export function findCherryChannel(g: HidDeviceGroup): HidInterfaceInfo | undefined {
  return g.interfaces.find((i) => i.collections.some(isCherryCollection));
}

export const cherryProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: CHERRY_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from OpenRGB CherryKeyboardController and skraus-dev/cherryrgb-rs facts; not yet hardware-tested by OpenKey.',
    safety:
      'Detection sends nothing. Only documented lighting (0x06), per-key RGB (0x0B), polling rate (0x0F), and session begin/end (0x01/0x02) packets are sent.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'OpenRGB CherryKeyboardController (GPL-2.0, facts only) and skraus-dev/cherryrgb-rs (MIT): 0xFF1C report 4, 16-bit LE checksum, 17 modes, per-key 0x0B, polling rate 0x0F',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Hardware lighting modes, per-key RGB, and polling rate (125–1000 Hz) are written cleanly; OpenKey remembers what it last wrote.',
      'Key remapping and macros stay in Cherry Utility Software.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Cherry RGB protocol (MX Board 3.0S / 2.0S / 1.0 / 8.0 / 10.0N, G80-3000N)',
  family: CHERRY_PROTOCOL_ID,
  priority: 52,
  supportedDevices: `${CHERRY_MODELS.length} Cherry RGB / backlit keyboards (VID 046A, EU ISO & US ANSI)`,
  supportedFirmware: 'Cherry 0xFF1C HID protocol (report ID 4, 63 bytes)',
  requiredUsagePages: [CHERRY_USAGE_PAGE],
  requiredReports: ['FF1C output id 4 63B'],
  evidence: ['OpenRGB CherryKeyboardController (facts only)', 'skraus-dev/cherryrgb-rs'],
  probePlan: {
    operations: [],
    autoConsent: (g) => {
      const m =
        g.identity.vendorId === CHERRY_VENDOR_ID ? cherryModel(g.identity.productId) : undefined;
      return m
        ? { auto: true, reason: `no packet is sent: matched Cherry ${m.model} on 0xFF1C` }
        : { auto: false, reason: 'not in the Cherry keyboard list' };
    },
    identifiedBy: 'vendor-model-list',
  },
  match(group): CandidateMatch {
    if (group.identity.vendorId !== CHERRY_VENDOR_ID) {
      return { applicable: false, score: 0, reasons: [], rejections: ['vendor ID is not 046A'] };
    }
    const ch = findCherryChannel(group);
    if (!ch) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['no 0xFF1C output report 4 (63 B)'],
      };
    }
    const m = cherryModel(group.identity.productId);
    if (!m) {
      return { applicable: false, score: 0, reasons: [], rejections: ['unlisted Cherry PID'] };
    }
    return {
      applicable: true,
      score: 72,
      reasons: ['vendor ID 046A (Cherry)', `0xFF1C report 4 (63 B)`, `Cherry ${m.model}`],
      rejections: [],
    };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const m =
      ctx.group.identity.vendorId === CHERRY_VENDOR_ID
        ? cherryModel(ctx.group.identity.productId)
        : undefined;
    const ok = !!m && !!findCherryChannel(ctx.group);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok
        ? `Cherry ${m.model} identified from USB ID and 0xFF1C layout`
        : 'Not a listed Cherry keyboard',
      steps: [
        { name: 'model list', status: ok ? 'pass' : 'fail', detail: ok ? m.model : 'not listed' },
      ],
      facts: ok ? { model: m.model } : {},
      identified: ok,
    };
  },
  async createDriver(group, opts) {
    const ch = findCherryChannel(group);
    const m =
      group.identity.vendorId === CHERRY_VENDOR_ID
        ? cherryModel(group.identity.productId)
        : undefined;
    if (!ch || !m) throw new Error('Not a supported Cherry keyboard');
    return new CherryDriver(group, ch, m, {
      store: opts.store,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
    });
  },
};
