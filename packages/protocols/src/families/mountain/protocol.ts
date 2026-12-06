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
  MOUNTAIN_MODELS,
  MOUNTAIN_PROTOCOL_ID,
  MOUNTAIN_REPORT_BYTES,
  MOUNTAIN_VID,
  mountainModel,
} from './constants.js';
import type { MountainModel } from './constants.js';
import { MountainEverestDriver } from './driver.js';

export function findMountainChannel(
  group: HidDeviceGroup,
  model: MountainModel,
): HidInterfaceInfo | undefined {
  return group.interfaces.find((i) =>
    i.collections.some((c) => {
      if (c.usagePage !== model.usagePage) return false;
      return model.generation === 'everest60'
        ? c.featureReports.some((r) => r.reportId === 0 && r.size === MOUNTAIN_REPORT_BYTES)
        : c.outputReports.some((r) => r.reportId === 0 && r.size === MOUNTAIN_REPORT_BYTES);
    }),
  );
}

export const mountainEverestProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: MOUNTAIN_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from OpenRGB MountainKeyboardController and Mountain60KeyboardController facts; not yet hardware-tested by OpenKey.',
    safety:
      'Detection sends nothing. Only documented lighting mode, save, and per-key RGB reports are sent; firmware reset commands are never sent.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'OpenRGB MountainKeyboardController & Mountain60KeyboardController (GPL-2.0, facts only): Everest (3282:0001, 0xFF00 output) & Everest 60 ANSI/ISO (3282:0005/0006, 0xFFFF feature)',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Hardware lighting modes and per-key RGB are supported; OLED media dock images and key remapping stay in Base Camp.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Mountain Everest protocol (Everest Core/Max & Everest 60 ANSI/ISO)',
  family: MOUNTAIN_PROTOCOL_ID,
  priority: 52,
  supportedDevices: `${MOUNTAIN_MODELS.length} Mountain Everest keyboards (VID 3282: Everest Core/Max, Everest 60 ANSI & ISO)`,
  supportedFirmware: 'Mountain Everest 0xFF00 output & Everest 60 0xFFFF feature protocols',
  requiredUsagePages: [0xff00, 0xffff],
  requiredReports: ['64B output (Everest) or feature (Everest 60)'],
  evidence: ['OpenRGB MountainKeyboardController (facts only)'],
  probePlan: {
    operations: [],
    autoConsent: (g) => {
      const m =
        g.identity.vendorId === MOUNTAIN_VID ? mountainModel(g.identity.productId) : undefined;
      return m
        ? { auto: true, reason: `no packet is sent: matched Mountain ${m.model}` }
        : { auto: false, reason: 'not in the Mountain Everest list' };
    },
    identifiedBy: 'vendor-model-list',
  },
  match(group): CandidateMatch {
    if (group.identity.vendorId !== MOUNTAIN_VID) {
      return { applicable: false, score: 0, reasons: [], rejections: ['vendor ID is not 3282'] };
    }
    const m = mountainModel(group.identity.productId);
    if (!m)
      return { applicable: false, score: 0, reasons: [], rejections: ['unlisted Mountain PID'] };
    if (!findMountainChannel(group, m)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [`missing 64 B ${m.generation === 'everest60' ? 'feature' : 'output'} report`],
      };
    }
    return {
      applicable: true,
      score: 72,
      reasons: ['vendor ID 3282 (Mountain)', `Mountain ${m.model}`],
      rejections: [],
    };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const m =
      ctx.group.identity.vendorId === MOUNTAIN_VID
        ? mountainModel(ctx.group.identity.productId)
        : undefined;
    const ok = !!m && !!findMountainChannel(ctx.group, m);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok
        ? `Mountain ${m.model} identified from USB ID and HID layout`
        : 'Not a listed Mountain keyboard',
      steps: [
        { name: 'model list', status: ok ? 'pass' : 'fail', detail: ok ? m.model : 'not listed' },
      ],
      facts: ok ? { model: m.model } : {},
      identified: ok,
    };
  },
  async createDriver(group, opts) {
    const m =
      group.identity.vendorId === MOUNTAIN_VID
        ? mountainModel(group.identity.productId)
        : undefined;
    const ch = m ? findMountainChannel(group, m) : undefined;
    if (!m || !ch) throw new Error('Not a supported Mountain Everest keyboard');
    return new MountainEverestDriver(group, ch, m, {
      store: opts.store,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
    });
  },
};
