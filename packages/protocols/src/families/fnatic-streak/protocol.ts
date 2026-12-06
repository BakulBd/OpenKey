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
import {
  FNATIC_MODELS,
  FNATIC_REPORT_BYTES,
  FNATIC_STREAK_PROTOCOL_ID,
  FNATIC_VID,
  fnaticModel,
} from './constants.js';
import { FnaticStreakDriver } from './driver.js';

export function findFnaticChannel(group: HidDeviceGroup): HidInterfaceInfo | undefined {
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage >= 0xff00 &&
        c.outputReports.some((r) => r.reportId === 0 && r.size === FNATIC_REPORT_BYTES),
    ),
  );
}

export const fnaticStreakProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: FNATIC_STREAK_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from OpenRGB FnaticStreakController (leddy) facts; not yet hardware-tested by OpenKey.',
    safety:
      'Detection sends nothing. Onboard lighting is saved via 0x05 + 0x13 + 0x04; direct per-key mode restores the active profile cleanly on disconnect.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'OpenRGB FnaticStreakController (based on leddy; GPL-2.0, facts only): 64-byte framed output reports, 0x05 effects, 0x13 save, 0x04 profile refresh, 0x0F 0x03 direct per-key RGB',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Hardware lighting effects and direct per-key RGB (Streak / miniSTREAK); Streak65 supports direct solid lighting.',
      'Key remapping and profiles stay in Fnatic OP.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Fnatic Streak protocol (Streak, miniSTREAK, Streak65)',
  family: FNATIC_STREAK_PROTOCOL_ID,
  priority: 52,
  supportedDevices: `${FNATIC_MODELS.length} Fnatic keyboards (VID 2F0E: Streak, miniSTREAK, Streak65)`,
  supportedFirmware: 'Fnatic Streak USB HID protocol (64-byte framed output reports)',
  requiredUsagePages: [0xff00],
  requiredReports: ['vendor output id 0 64B'],
  evidence: ['OpenRGB FnaticStreakController (facts only)'],
  probePlan: {
    operations: [],
    autoConsent: (g) => {
      const m = g.identity.vendorId === FNATIC_VID ? fnaticModel(g.identity.productId) : undefined;
      return m
        ? { auto: true, reason: `no packet is sent: matched Fnatic ${m.model}` }
        : { auto: false, reason: 'not in the Fnatic Streak list' };
    },
    identifiedBy: 'vendor-model-list',
  },
  match(group): CandidateMatch {
    if (group.identity.vendorId !== FNATIC_VID) {
      return { applicable: false, score: 0, reasons: [], rejections: ['vendor ID is not 2F0E'] };
    }
    const m = fnaticModel(group.identity.productId);
    if (!m)
      return { applicable: false, score: 0, reasons: [], rejections: ['unlisted Fnatic PID'] };
    if (!findFnaticChannel(group)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['no 64-byte vendor output report 0'],
      };
    }
    return {
      applicable: true,
      score: 72,
      reasons: ['vendor ID 2F0E (Fnatic)', `Fnatic ${m.model}`],
      rejections: [],
    };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const m =
      ctx.group.identity.vendorId === FNATIC_VID
        ? fnaticModel(ctx.group.identity.productId)
        : undefined;
    const ok = !!m && !!findFnaticChannel(ctx.group);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok
        ? `Fnatic ${m.model} identified from USB ID and HID layout`
        : 'Not a listed Fnatic keyboard',
      steps: [
        { name: 'model list', status: ok ? 'pass' : 'fail', detail: ok ? m.model : 'not listed' },
      ],
      facts: ok ? { model: m.model } : {},
      identified: ok,
    };
  },
  async createDriver(group, opts) {
    const ch = findFnaticChannel(group);
    const m =
      group.identity.vendorId === FNATIC_VID ? fnaticModel(group.identity.productId) : undefined;
    if (!ch || !m) throw new Error('Not a supported Fnatic Streak keyboard');
    return new FnaticStreakDriver(group, ch, m, {
      store: opts.store,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
    });
  },
};
