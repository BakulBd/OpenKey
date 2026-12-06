import { Evidence } from '@openkey/core';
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
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import {
  DAREU_TG_PROTOCOL_ID,
  DAREU_VID,
  HS_REPORT_ID,
  REPORT_BYTES,
  TG_REPORT_ID,
} from './constants.js';
import { DareuTgDriver } from './driver.js';
import { dareuTgModel, reportIdForModel } from './models.js';
import { DareuTgSession } from './session.js';

const isConsumer = (c: HidCollection) => c.usagePage === 0x0c && c.usage === 0x01;
const hasNotify4 = (g: HidDeviceGroupInfo) =>
  g.interfaces.some((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === 0xff00 &&
        c.usage === 0x01 &&
        c.inputReports.some((r) => r.reportId === 0x04),
    ),
  );

/**
 * Finds the Dareu TG / HS command interface (`0x0C:0x01`, 64-byte Feature Report 0 or 10).
 * Restricted to Dareu's USB Vendor ID (`0x260D`) so generic Consumer Control interfaces on other
 * brands are never touched.
 */
export function findDareuTgChannel(
  group: HidDeviceGroupInfo,
): { iface: HidInterfaceInfo; reportId: number } | undefined {
  if (group.identity.vendorId !== DAREU_VID) return undefined;
  const model = dareuTgModel(group.identity.vendorId, group.identity.productId);
  const wantHs = model?.fwType === 1;

  for (const iface of group.interfaces) {
    const sizesKnown = iface.sizesKnown !== false;
    for (const c of iface.collections) {
      if (!isConsumer(c)) continue;
      if (sizesKnown) {
        const hs = c.featureReports.find(
          (r) => r.reportId === HS_REPORT_ID && r.size === REPORT_BYTES,
        );
        if (hs) return { iface, reportId: HS_REPORT_ID };
        const tg = c.featureReports.find(
          (r) => r.reportId === TG_REPORT_ID && r.size === REPORT_BYTES,
        );
        if (tg && (model || hasNotify4(group))) return { iface, reportId: TG_REPORT_ID };
      } else if (model) {
        return { iface, reportId: wantHs ? HS_REPORT_ID : reportIdForModel(model) };
      }
    }
  }
  return undefined;
}

function match(group: HidDeviceGroup): CandidateMatch {
  const ch = findDareuTgChannel(group);
  if (!ch)
    return {
      applicable: false,
      score: 0,
      reasons: [],
      rejections: ['not a Dareu (260D) TG/HS 64-byte feature-report keyboard'],
    };
  const model = dareuTgModel(group.identity.vendorId, group.identity.productId);
  return {
    applicable: true,
    score: model ? 75 : 50,
    reasons: [
      `Dareu (260D) 64-byte feature report ${ch.reportId} on 0C:01${model ? ` (${model.model})` : ''}`,
    ],
    rejections: [],
  };
}

const PROBE_OPS = (reportId: number): ProbeOperation[] => [
  {
    level: 'handshake',
    op: 'feature-set',
    collection: '000C:0001',
    reportId,
    payloadPrefix: '00 03 00 80',
    purpose:
      'DEV_CMD_FW_VER read (class 0, cmd 0x80): read-only firmware version query sent first by dr.dareu.com.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'feature-get',
    collection: '000C:0001',
    reportId,
    payloadPrefix: '',
    purpose: 'Reads the 64-byte reply (status nibble 2) carrying the 3-byte firmware version.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findDareuTgChannel(ctx.group);
  if (!ch)
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'Dareu TG command channel missing',
      steps: [],
      facts: {},
    };
  if (ctx.level !== 'handshake')
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: 'Descriptor signature only. Identification needs one read-only firmware query.',
      steps: [],
      facts: { reportId: ch.reportId },
    };

  const t = await ctx.open(ch.iface);
  const s = new DareuTgSession(t, { reportId: ch.reportId, pollAttempts: 10, delayMs: 5 });
  const fw = await s.getFirmwareVersion().catch(() => null);
  const ok = fw !== null;
  const model = dareuTgModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
  const fwStr = fw !== null ? `${(fw >> 16) & 0xff}.${(fw >> 8) & 0xff}.${fw & 0xff}` : 'no answer';

  return {
    status: ok ? 'pass' : 'fail',
    confidence: ok ? Evidence.OBSERVED : Evidence.HYPOTHESIS,
    summary: ok
      ? `Dareu TG keyboard${model ? ` (${model.model})` : ''}, firmware ${fwStr}`
      : 'No Dareu TG answer to DEV_CMD_FW_VER',
    steps: [
      {
        name: 'DEV_CMD_FW_VER (00 03 00 80)',
        status: ok ? 'pass' : 'fail',
        detail: ok ? `firmware ${fwStr}` : 'no answer',
      },
    ],
    facts: { reportId: ch.reportId, firmware: fwStr, model: model?.model ?? null },
    identified: ok,
  };
}

export const dareuTgProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: DAREU_TG_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from Dareu’s official All-in-One WEB driver (dr.dareu.com, TgHidDevice) and tested against a simulator; not yet run by OpenKey on physical hardware. Every write is read back.',
    safety:
      'Matches only Dareu USB vendor 260D. Identification is one read-only firmware version query. Lighting, polling rate and sleep writes are verified by read-back. Factory reset, profile reset, DFU, test and flash classes are blocked.',
    provenance: [
      {
        source: 'official-driver',
        reference:
          'Dareu All-in-One WEB driver (dr.dareu.com: js/device/tgdevice.js, js/lighting.js, products/<PID>/<PID>.json; facts only)',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Wired USB cable configuration only.',
      'Lighting effects, colour, rainbow mode, brightness, speed, wave direction, polling rate (up to 8000 Hz) and sleep timer. Per-key RGB and key remapping are left for a future pass.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Dareu TG / HS protocol (EK75, COOL 60/98, A98 RT, EK815 MAX, CK series)',
  family: DAREU_TG_PROTOCOL_ID,
  priority: 50,
  supportedDevices:
    '71 Dareu 260D keyboards listed in dr.dareu.com (COOL 60 / EK60 HE, COOL 98, EK75 / EK75 RT, A98 RT, EK815 MAX, CK75/CK87/CK98/CK100, A68, EK87RT, EK108 RT, FLEX 75/87/98 …)',
  supportedFirmware: 'Dareu TG (FwType 0/6, feature report 0) and HS (FwType 1, feature report 10)',
  requiredUsagePages: [0x0c],
  requiredReports: ['000C:0001 feature id0 or id10 64B'],
  evidence: ['Dareu All-in-One WEB driver (dr.dareu.com)'],
  match,
  probePlan: {
    operations: [...PROBE_OPS(TG_REPORT_ID), ...PROBE_OPS(HS_REPORT_ID)],
    autoConsent: (g) =>
      dareuTgModel(g.identity.vendorId, g.identity.productId)
        ? {
            auto: true,
            reason:
              'a read-only firmware version query (00 03 00 80) sent first by dr.dareu.com to this exact Dareu USB ID',
          }
        : {
            auto: false,
            reason: 'not a listed Dareu TG USB identity',
          },
  },
  probe,
  async createDriver(group, opts) {
    const ch = findDareuTgChannel(group);
    if (!ch) throw new Error('Dareu TG command channel missing');
    const model = dareuTgModel(group.identity.vendorId, group.identity.productId) ?? null;
    return new DareuTgDriver(group, ch.iface, ch.reportId, model, {
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
      ...(opts.cmdDelayMs !== undefined ? { delayMs: opts.cmdDelayMs } : {}),
      ...(opts.sleep ? { sleep: opts.sleep } : {}),
    });
  },
};
