import { Evidence, toHex } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type {
  HidCollection,
  HidDeviceGroup,
  HidDeviceGroupInfo,
  HidInterfaceInfo,
} from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeOperation,
  ProbeResult,
  ProbeStep,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import { BY_TECH_V3_PROTOCOL_ID, REPORT_BYTES, REPORT_ID } from './constants.js';
import { identityHex } from './codec.js';
import { ByTechV3Driver } from './driver.js';
import { modelByUsbId, modelFor } from './models.js';
import { ByTechV3Session } from './session.js';

function hasCommandReports(c: HidCollection, sizesKnown: boolean): boolean {
  const matchReport = (r: { reportId: number; size: number }) =>
    r.reportId === REPORT_ID && (!sizesKnown || r.size === REPORT_BYTES);
  return c.outputReports.some(matchReport) && c.inputReports.some(matchReport);
}

/**
 * Finds the BY Tech v3 command interface: an interface declaring Report ID 9 input and output
 * reports of 63 bytes (preferring vendor usage pages `>= 0xFF00`). On platforms where report sizes
 * are omitted (`sizesKnown === false`), falls back to a vendor collection for a listed USB ID.
 */
export function findCommandChannel(
  group: HidDeviceGroupInfo,
): { iface: HidInterfaceInfo; reportId: number } | undefined {
  // Prefer vendor-defined usage pages when multiple collections exist.
  for (const preferVendor of [true, false]) {
    for (const iface of group.interfaces) {
      const sizesKnown = iface.sizesKnown !== false;
      for (const c of iface.collections) {
        if (preferVendor && c.usagePage < 0xff00) continue;
        if (hasCommandReports(c, sizesKnown)) return { iface, reportId: REPORT_ID };
      }
    }
  }
  // node-hid on macOS/Windows omits report IDs and sizes: match a listed USB ID on a vendor page.
  if (modelByUsbId(group.identity.vendorId, group.identity.productId)) {
    for (const iface of group.interfaces) {
      if (iface.sizesKnown !== false) continue;
      if (iface.collections.some((c) => c.usagePage >= 0xff00))
        return { iface, reportId: REPORT_ID };
    }
  }
  return undefined;
}

function match(group: HidDeviceGroup): CandidateMatch {
  const ch = findCommandChannel(group);
  if (!ch)
    return {
      applicable: false,
      score: 0,
      reasons: [],
      rejections: [
        `no input + output report ${REPORT_ID} of ${REPORT_BYTES} bytes (BY Tech v3 channel)`,
      ],
    };
  const model = modelByUsbId(group.identity.vendorId, group.identity.productId);
  const reasons = [
    `input + output report ${ch.reportId} of ${REPORT_BYTES} bytes (BY Tech v3 Hall-effect command channel)`,
  ];
  let score = 50;
  if (model) {
    score += 25;
    reasons.push(`known BY Tech v3 USB identity (${model.brand} ${model.model})`);
  }
  return { applicable: true, score, reasons, rejections: [] };
}

const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'vendor report 9',
    reportId: REPORT_ID,
    payloadPrefix: '82 01',
    purpose:
      'GET_INFO UUID request (82 01) on report 9. Read-only: the official Dareu web driver sends it first to identify the keyboard; nothing is stored.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'vendor report 9',
    reportId: REPORT_ID,
    payloadPrefix: '',
    purpose: 'Read the reply: echoes 0x82 and carries the 6-byte model UUID from byte 6.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findCommandChannel(ctx.group);
  if (!ch)
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'Command channel missing',
      steps: [],
      facts: {},
    };
  if (ctx.level !== 'handshake')
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary:
        'Descriptor signature only. Identification needs one read-only UUID request (82 01) on report 9.',
      steps: [],
      facts: { reportId: ch.reportId },
    };

  const steps: ProbeStep[] = [];
  const t = await ctx.open(ch.iface);
  const session = new ByTechV3Session(t, { reportId: ch.reportId, retries: 2 });
  let uuid: Uint8Array;
  try {
    uuid = await session.getUuid();
  } catch (e) {
    steps.push({
      name: 'GET_INFO UUID (82 01)',
      status: 'fail',
      detail: e instanceof Error ? e.message : String(e),
    });
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No BY Tech v3 answer to the UUID read',
      steps,
      facts: { reportId: ch.reportId },
    };
  }

  const blank = uuid.every((b) => b === 0);
  const model = modelFor(uuid, ctx.group.identity.vendorId, ctx.group.identity.productId);
  const hex = identityHex(uuid);
  steps.push({
    name: 'GET_INFO UUID (82 01)',
    status: blank ? 'fail' : 'pass',
    detail: `Answered with UUID ${hex}${model ? ` (${model.brand} ${model.model})` : ''}`,
    raw: toHex(uuid),
  });
  return {
    status: blank ? 'fail' : 'pass',
    confidence: blank ? Evidence.HYPOTHESIS : Evidence.OBSERVED,
    summary: blank
      ? 'The reply echoed 0x82 but carried a zero UUID.'
      : `Identified BY Tech v3 keyboard${model ? `: ${model.brand} ${model.model}` : ''}.`,
    steps,
    facts: {
      reportId: ch.reportId,
      uuid: hex,
      model: model ? `${model.brand} ${model.model}` : null,
    },
    identified: !blank,
  };
}

export const byTechV3Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: BY_TECH_V3_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from the official Dareu magnetic web driver (driver.dareu.com/magnetic, protocol kb_by_v3_wired) and tested against a protocol simulator; not yet run by OpenKey on physical COOL 68 hardware. Every write is followed by a read-back check.',
    safety:
      'Identification is one read-only UUID request (82 01 on report 9). Every lighting, per-key RGB, keymap, polling rate, Win lock, and Hall-effect actuation write is verified by reading back from the keyboard. Fn keys are protected from overwrite. Factory reset, calibration, sensor streaming, and firmware-update commands are never sent.',
    provenance: [
      {
        source: 'official-driver',
        reference:
          'Official Dareu magnetic web driver (driver.dareu.com/magnetic, kb_by_v3_wired / ARM32_HID_68; facts only): report 9 63-byte framing, checksum, 20 lighting modes, per-key RGB 0x86/0x06, 3-layer keymaps 0x83/0x03, macros 0x05, polling rate 0x84/0x04 sub 0x17, Win lock sub 0x15, Hall-effect actuation 0x93/0x13 and Rapid Trigger 0x99/0x19.',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Wired USB cable configuration only.',
      'Macros are write-only on the wire; OpenKey mirrors saved macros locally.',
      'Advanced magnetic key modes (DKS, SOCD, MT, TGL, MPT) and sensor calibration are left to the official web driver.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'BY Tech v3 Hall-effect protocol (Dareu COOL 68, RK C60/C61 and siblings)',
  family: BY_TECH_V3_PROTOCOL_ID,
  priority: 50,
  supportedDevices:
    'Dareu COOL 68 (372E:1083, 372E:10E1); RK C60 / C61 HE (372E:1058, 372E:1042, 093A:522C); AULA HERO 68 HE (372E:103E)',
  supportedFirmware: 'BY Tech v3 wired Hall-effect firmware (report 9, 63-byte frames)',
  requiredUsagePages: [0xff00, 0xff60],
  requiredReports: ['report 9 input + output 63B'],
  evidence: [
    'Official Dareu magnetic web driver (driver.dareu.com/magnetic, kb_by_v3_wired)',
    'OpenMouse’s AULA HERO 68 notes, checked on that keyboard (facts only)',
  ],
  match,
  probePlan: {
    operations: PROBE_OPS,
    autoConsent: (g) =>
      modelByUsbId(g.identity.vendorId, g.identity.productId)
        ? {
            auto: true,
            reason:
              'a read-only UUID request (82 01 on report 9) that the official Dareu web driver sends first to this exact USB identity',
          }
        : {
            auto: false,
            reason: 'unlisted USB identity; ask before sending GET_INFO on report 9',
          },
  },
  probe,
  async createDriver(group, opts) {
    const ch = findCommandChannel(group);
    if (!ch) throw new Error('BY Tech v3 command channel missing');
    const uuidHex = String(opts.probe?.facts.uuid ?? '');
    const uuid = Uint8Array.from(
      uuidHex
        .split(' ')
        .filter(Boolean)
        .map((h) => parseInt(h, 16)),
    );
    const model = modelFor(uuid, group.identity.vendorId, group.identity.productId) ?? null;
    return new ByTechV3Driver(group, ch.iface, ch.reportId, uuid, model, {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    });
  },
};
