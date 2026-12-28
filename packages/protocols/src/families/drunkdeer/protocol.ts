import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type {
  ProbeContext,
  ProbeOperation,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { DRUNKDEER_PROTOCOL_ID, DRUNKDEER_REPORT_BYTES, USAGE, USAGE_PAGE } from './constants.js';
import { loadDrawing } from './drawings.js';
import { DrunkDeerDriver } from './driver.js';
import {
  A75_PRO_OWNER_TEST,
  DRUNKDEER_MODELS,
  VENDOR,
  drunkDeerModel,
  isUpdateMode,
} from './models.js';
import { DrunkDeerSession } from './session.js';

const SOURCES = [
  'DrunkDeer’s own web app (drunkdeer-antler.com); facts only',
  'NuPhy’s own web app (NuPhyIO); facts only',
];

/**
 * The channel for settings is on the generic page, usage 0 (DrunkDeer's and NuPhy's apps open
 * `usagePage: 1, usage: 0`), with 64-byte reports in both directions.
 */
export function findDrunkDeerChannel(group: HidDeviceGroup): HidInterfaceInfo | undefined {
  if (!drunkDeerModel(group.identity.vendorId, group.identity.productId)) return undefined;
  const full = (reports: readonly { reportId: number; size: number }[]) =>
    reports.some((r) => r.reportId === 0 && r.size === DRUNKDEER_REPORT_BYTES);
  return group.interfaces.find((iface) =>
    iface.collections.some(
      (c) =>
        c.usagePage === USAGE_PAGE &&
        c.usage === USAGE &&
        (iface.sizesKnown === false || (full(c.outputReports) && full(c.inputReports))),
    ),
  );
}

const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'generic desktop, usage 0',
    reportId: 0,
    payloadPrefix: '55 03',
    purpose: 'Ask for the firmware version; read-only.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'generic desktop, usage 0',
    reportId: 0,
    payloadPrefix: '',
    purpose: 'Read the answer (AA 03 …) with the firmware version.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findDrunkDeerChannel(ctx.group);
  const m = drunkDeerModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
  if (!ch || !m) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No DrunkDeer channel',
      steps: [],
      facts: {},
    };
  }
  if (ctx.level !== 'handshake') {
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: `USB number and channel of the ${m.brand} ${m.model}; nothing was sent.`,
      steps: [],
      facts: { model: `${m.brand} ${m.model}` },
    };
  }
  const t = await ctx.open(ch);
  try {
    const s = new DrunkDeerSession(t, { timeoutMs: 600, writeDelayMs: 0 });
    const fw = await s.getFirmwareVersion();
    return {
      status: 'pass',
      confidence: Evidence.OBSERVED,
      summary: `Identified ${m.brand} ${m.model} (fw ${fw}).`,
      steps: [{ name: 'GET_INFO (0x55 0x03)', status: 'pass', detail: `0xAA reply, fw ${fw}` }],
      facts: { model: `${m.brand} ${m.model}`, firmware: fw },
      identified: true,
    };
  } catch (e) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No DrunkDeer answer to GET_INFO (0x55 0x03).',
      steps: [
        {
          name: 'GET_INFO (0x55 0x03)',
          status: 'fail',
          detail: e instanceof Error ? e.message : String(e),
        },
      ],
      facts: {},
    };
  } finally {
    await t.close().catch(() => undefined);
  }
}

export const drunkDeerProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: DRUNKDEER_PROTOCOL_ID,
  name: 'DrunkDeer & NuPhy magnetic (55/AA)',
  family: DRUNKDEER_PROTOCOL_ID,
  priority: 50,
  supportedDevices: DRUNKDEER_MODELS.map((m) => `${m.brand} ${m.model}`).join(', '),
  supportedFirmware: 'Any the makers’ web apps support; NuPhy’s first firmware has its own rules',
  requiredUsagePages: [USAGE_PAGE],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: SOURCES,
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Written from the makers’ own web apps and an owner’s diagnostics of a DrunkDeer A75 Pro. That owner confirmed key changes and lighting on the keyboard; everything else is tested with a simulated keyboard only.',
    safety:
      'Every write is read back. The commands for firmware updates, calibration and factory reset are blocked, and so are the keyboards’ update-mode USB numbers.',
    provenance: [
      ...SOURCES.map((reference) => ({
        source: 'official-driver' as const,
        reference,
        status: Evidence.INFERRED,
      })),
      {
        source: 'hardware-verification',
        reference: A75_PRO_OWNER_TEST,
        status: Evidence.VERIFIED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Changes apply to the profile that is active on the keyboard.',
      'Distances are set in steps of 0.02 mm; finer values the maker’s app stored are kept until changed.',
      'Macros play keys, not mouse buttons.',
    ],
    fixtures: [A75_PRO_OWNER_TEST],
    verifiedIdentities: [
      {
        vendorId: VENDOR,
        productId: 0xfb5c,
        transport: 'usb',
        scope: 'key changes and lighting',
        evidence: A75_PRO_OWNER_TEST,
      },
    ],
  },
  probePlan: {
    operations: PROBE_OPS,
    autoConsent(group) {
      const m = drunkDeerModel(group.identity.vendorId, group.identity.productId);
      return m
        ? { auto: true, reason: `listed ${m.brand} keyboard (${m.model})` }
        : { auto: false, reason: 'not a listed DrunkDeer or NuPhy HE USB ID' };
    },
  },
  match(group) {
    const ch = findDrunkDeerChannel(group);
    const m = drunkDeerModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [
          isUpdateMode(group.identity.vendorId, group.identity.productId)
            ? 'the keyboard is waiting for new firmware; plug it in again to leave this mode'
            : !m
              ? 'not a USB number of a listed DrunkDeer or NuPhy HE keyboard'
              : 'no settings channel (page 1, usage 0, 64-byte reports)',
        ],
      };
    }
    return {
      applicable: true,
      score: 92,
      reasons: [`${m.brand} ${m.model} (${m.vendorId.toString(16)}:${m.productId.toString(16)})`],
      rejections: [],
    };
  },
  probe,
  async createDriver(group, opts) {
    const ch = findDrunkDeerChannel(group);
    const m = drunkDeerModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) throw new ProtocolError('Not a supported DrunkDeer keyboard.');
    return new DrunkDeerDriver(group, ch, m, await loadDrawing(m.drawing), {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
      session: { writeDelayMs: opts.cmdDelayMs, sleep: opts.sleep },
    });
  },
};
