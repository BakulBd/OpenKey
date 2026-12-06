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
import { DRUNKDEER_PROTOCOL_ID, DRUNKDEER_REPORT_BYTES, DdCmd } from './constants.js';
import { DrunkDeerDriver } from './driver.js';
import { DRUNKDEER_MODELS, drunkDeerModel } from './models.js';
import { DrunkDeerSession } from './session.js';

const SOURCE = 'Official DrunkDeer Antler web driver (drunkdeer-antler.com; facts only)';

export function findDrunkDeerChannel(group: HidDeviceGroup): HidInterfaceInfo | undefined {
  const m = drunkDeerModel(group.identity.vendorId, group.identity.productId);
  return group.interfaces.find((iface) =>
    iface.collections.some((c) => {
      const pageMatch =
        c.usagePage === 0xff00 || (m?.usagePage === 0x01 && c.usagePage === 0x01 && c.usage === 0);
      if (!pageMatch) return false;
      if (iface.sizesKnown === false) return !!m;
      return (
        c.outputReports.some((r) => r.reportId === 0 && r.size === DRUNKDEER_REPORT_BYTES) &&
        c.inputReports.some((r) => r.reportId === 0 && r.size === DRUNKDEER_REPORT_BYTES)
      );
    }),
  );
}

const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'vendor 0xFF00',
    reportId: 0,
    payloadPrefix: `55 ${DdCmd.GET_INFO.toString(16).padStart(2, '0')}`,
    purpose: 'Read DrunkDeer firmware version (0x55 0x03); read-only.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'vendor 0xFF00',
    reportId: 0,
    payloadPrefix: '',
    purpose: 'Read 0xAA reply containing the firmware version bytes.',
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
      summary: 'Descriptor matches DrunkDeer Antler (handshake skipped in passive mode).',
      steps: [],
      facts: { model: m.model },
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
  name: 'DrunkDeer Antler & NuPhyIO U1 Hall-effect (0x55/0xAA)',
  family: DRUNKDEER_PROTOCOL_ID,
  priority: 50,
  supportedDevices: [...new Set(DRUNKDEER_MODELS.map((m) => m.model))].join(', '),
  supportedFirmware: 'DrunkDeer Antler Hall-effect firmware (0xFF00, 64-byte 0x55/0xAA reports)',
  requiredUsagePages: [0xff00],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from DrunkDeer’s official Antler WebHID driver (drunkdeer-antler.com). Tested against a simulated DrunkDeer A75 Ultra; untested on real hardware by OpenKey.',
    safety:
      'Reads and verifies every lighting, system, per-key RGB, and Hall-effect actuation write. Bootloader, ROM flashing, calibration, and factory reset commands are hard-blocked in the session layer.',
    provenance: [{ source: 'official-driver', reference: SOURCE, status: Evidence.INFERRED }],
    license: 'MIT',
    limitations: ['Keymap, DKS/MT/TGL advanced actions, and macros are not yet wired into the UI.'],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: PROBE_OPS,
    autoConsent(group) {
      const m = drunkDeerModel(group.identity.vendorId, group.identity.productId);
      return m
        ? { auto: true, reason: `listed ${m.brand} Hall-effect keyboard (${m.model})` }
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
          !m
            ? 'USB ID is not a listed DrunkDeer or NuPhy HE keyboard'
            : 'no 0xFF00 / 0x01:0x00 64-byte interrupt IN/OUT channel found',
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
    return new DrunkDeerDriver(group, ch, m, {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
      session: { writeDelayMs: opts.cmdDelayMs ?? 10, sleep: opts.sleep },
    });
  },
};
