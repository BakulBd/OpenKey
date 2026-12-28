import { Evidence } from '@openkey/core';
import type { HidDeviceGroupInfo, HidReportInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { check, M484_PROTOCOL_ID } from './constants.js';
import { M484Driver, owners } from './driver.js';
import { boards } from './models.js';
import { M484Session } from './session.js';

const names = Object.values(boards)
  .map((b) => b.name)
  .join(' or ');
const source = 'M484 K721WRB and W75 V1 hardware reports';
const full = (reports: HidReportInfo[]) => reports.some((r) => r.reportId === 1 && r.size === 63);

export function findM484Channel(g: HidDeviceGroupInfo) {
  if (
    g.identity.vendorId !== 0x0416 ||
    g.identity.productId !== 0x7372 ||
    !['usb', 'unknown'].includes(g.transportHint)
  )
    return;
  return g.interfaces.find(
    (i) =>
      (i.interfaceNumber === undefined || i.interfaceNumber === 2) &&
      i.collections.some(
        (c) =>
          c.usagePage === 0xff1b &&
          c.usage === 0x91 &&
          (i.sizesKnown === false || (full(c.inputReports) && full(c.outputReports))),
      ),
  );
}

export const m484Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: M484_PROTOCOL_ID,
  family: M484_PROTOCOL_ID,
  name: 'M484',
  priority: 50,
  supportedDevices: names,
  supportedFirmware: 'K721WRB V1_13_00 and W75 V1 V1.13.12 on the listed builds',
  requiredUsagePages: [0xff1b],
  requiredReports: ['Input and output ID 1, 63 bytes'],
  evidence: [source],
  manifest: {
    version: '1.0.0',
    status: 'experimental',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Based on owner trials. This adapter has simulator coverage only.',
    safety: 'Exact builds only for writes. Full map replacement requires confirmation.',
    provenance: [{ source: 'hardware-capture', reference: source, status: Evidence.INFERRED }],
    limitations: [
      'Keymaps and macros are host copies. Uploads cannot be read back.',
      'W75 keys may bottom out at 3.2 mm.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  match(group) {
    const applicable = !!findM484Channel(group);
    return {
      applicable,
      score: applicable ? 95 : 0,
      reasons: applicable ? [names] : [],
      rejections: applicable ? [] : ['Missing M484 USB identity or collection.'],
    };
  },
  probePlan: {
    autoConsent: (group) => ({ auto: !!findM484Channel(group), reason: 'M484 USB ID and channel' }),
    operations: (['output', 'input-read', 'input-read'] as const).map((op, i) => ({
      level: 'handshake',
      op,
      collection: 'FF1B:0091',
      reportId: 1,
      payloadPrefix: ['0D 00 00 00 00', '0D 00 00 00 32', '0D 00 00 01 32'][i]!,
      purpose: ['Request identity', 'Read product', 'Read build'][i]!,
      effect: 'none',
      evidence: Evidence.INFERRED,
    })),
  },
  async probe(ctx) {
    const channel = findM484Channel(ctx.group);
    if (!channel || owners.has(ctx.group.key) || ctx.level !== 'handshake')
      return {
        status: channel ? 'skipped' : 'fail',
        summary: names,
        confidence: Evidence.HYPOTHESIS,
        steps: [],
        facts: {},
      };
    try {
      const facts = await new M484Session(await ctx.open(channel)).identity();
      return {
        status: 'pass',
        confidence: Evidence.OBSERVED,
        identified: true,
        summary: facts.model,
        facts,
        steps: [{ name: 'Identity', status: 'pass', detail: facts.version + ' ' + facts.build }],
      };
    } catch (e) {
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        facts: {},
        summary: 'M484 identity failed.',
        steps: [{ name: 'Identity', status: 'fail', detail: String(e) }],
      };
    }
  },
  async createDriver(group, options) {
    const channel = findM484Channel(group);
    check(channel);
    return new M484Driver(group, channel, options);
  },
};
