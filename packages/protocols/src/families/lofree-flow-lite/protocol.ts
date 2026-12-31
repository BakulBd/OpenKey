import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidCollection, HidDeviceGroupInfo, HidReportInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeOperation, ProtocolDefinition } from '../../registry.js';
import { ID, MODEL, REPORT, SOURCE } from './constants.js';
import { FlowLiteDriver } from './driver.js';
import { identity } from './models.js';
import { FlowLiteSession } from './session.js';

function channel(group: HidDeviceGroupInfo) {
  const d = group.identity;
  if (
    d.vendorId !== identity.vendorId ||
    d.productId !== identity.productId ||
    d.productName !== identity.productName ||
    (d.manufacturer && d.manufacturer !== identity.manufacturer) ||
    !['usb', 'unknown'].includes(group.transportHint)
  )
    return;
  const exact = (reports: HidReportInfo[]) => {
    const matches = reports.filter((r) => r.reportId === REPORT);
    return matches.length === 1 && matches[0]!.size === 16;
  };
  const matches = (c: HidCollection): boolean =>
    (c.usagePage === 0xff02 && c.usage === 2 && exact(c.inputReports) && exact(c.outputReports)) ||
    !!c.children?.some(matches);
  return group.interfaces.find((i) => i.sizesKnown !== false && i.collections.some(matches));
}

function query(payloadPrefix: string, purpose: string): ProbeOperation[] {
  const common = {
    level: 'handshake',
    reportId: REPORT,
    collection: 'vendor FF02:0002',
    effect: 'none',
    evidence: Evidence.INFERRED,
  } as const;
  return [
    { ...common, op: 'output', payloadPrefix, purpose },
    { ...common, op: 'input-read', payloadPrefix: '', purpose: 'Check the reply.' },
  ];
}

export const lofreeFlowLiteProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: ID,
  family: ID,
  name: MODEL,
  priority: 50,
  supportedDevices: MODEL,
  supportedFirmware: 'v1.66',
  requiredUsagePages: [0xff02],
  requiredReports: ['Input and output 8, 16 bytes each'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'experimental',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Based on wired hardware research. OpenKey uses a simulator.',
    safety: 'Identification requires permission. Every changed record is read back.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    limitations: ['Wired v1.66 only.', 'White lighting only.', 'A macro on a key plays once.'],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    identifiedBy: 'handshake',
    autoConsent: () => ({ auto: false, reason: 'Several keyboards share 05AC:024F.' }),
    operations: [
      ...query('01 00 00 00 88', 'Read model and link type.'),
      ...query('12 00 00 00 80', 'Read firmware version.'),
    ],
  },
  match(group) {
    const applicable = !!channel(group);
    return {
      applicable,
      score: applicable ? 95 : 0,
      reasons: applicable ? ['Air84@Lofree with FF02:0002 report 8'] : [],
      rejections: applicable ? [] : ['Missing Flow Lite identity or channel.'],
    };
  },
  async probe(ctx) {
    const iface = channel(ctx.group);
    const unknown = { confidence: Evidence.HYPOTHESIS, steps: [], facts: {} };
    if (!iface) return { ...unknown, status: 'fail', summary: 'Missing Flow Lite channel.' };
    if (ctx.level !== 'handshake')
      return {
        ...unknown,
        status: 'skipped',
        summary: 'Permission needed to identify this keyboard.',
      };
    const t = await ctx.open(iface);
    try {
      await new FlowLiteSession(t).identify();
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.OBSERVED,
        summary: MODEL,
        facts: { model: MODEL, firmware: 'v1.66' },
        steps: [{ name: 'Identity and version', status: 'pass', detail: 'Wired, 1/1, v1.66' }],
      };
    } catch {
      return { ...unknown, status: 'fail', summary: 'Flow Lite 84 v1.66 was not confirmed.' };
    } finally {
      await t.close();
    }
  },
  async createDriver(group, opts) {
    const iface = channel(group);
    if (!iface || !opts.probe?.identified) throw new ProtocolError('Identify the Flow Lite first.');
    return new FlowLiteDriver(
      group,
      async () => new LoggingTransport(await group.openInterface(iface), opts.log),
    );
  },
};
