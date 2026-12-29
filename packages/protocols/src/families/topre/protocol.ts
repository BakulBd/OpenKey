import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeOperation, ProbeResult, ProtocolDefinition } from '../../registry.js';
import { PAGE, SIZE, TOPRE_PROTOCOL_ID, USAGE } from './constants.js';
import { topreModel } from './models.js';
import { TopreDriver } from './driver.js';
import { TopreSession } from './session.js';

export function findTopreChannel(group: HidDeviceGroupInfo) {
  if (!topreModel(group.identity) || !['usb', 'unknown'].includes(group.transportHint)) return;
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === PAGE &&
        c.usage === USAGE &&
        (i.sizesKnown === false ||
          [c.inputReports, c.outputReports].every((list) =>
            list.some((r) => r.reportId === 0 && r.size === SIZE),
          )),
    ),
  );
}

function query(payloadPrefix: string, purpose: string): ProbeOperation[] {
  const common = {
    level: 'handshake',
    collection: 'FF00:0001',
    reportId: 0,
    effect: 'none',
    evidence: Evidence.INFERRED,
  } as const;
  return [
    { ...common, op: 'output', payloadPrefix, purpose },
    { ...common, op: 'input-read', payloadPrefix: '', purpose: 'Check the reply.' },
  ];
}

const hybrid = 'team-mirae/openhhkb (CC0), HHKB Professional Hybrid JIS captures and key map tool';
const rc = 'team-mirae/openhhkb (CC0), REALFORCE RC1 firmware and USB notes';

export const topreProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: TOPRE_PROTOCOL_ID,
  family: TOPRE_PROTOCOL_ID,
  name: 'Topre',
  priority: 50,
  supportedDevices: 'HHKB Professional Hybrid and Type-S, REALFORCE RC1 JIS and US',
  supportedFirmware: 'Hybrid A2.48/A2.49 and RC1 A0.12 references',
  requiredUsagePages: [PAGE],
  requiredReports: ['64-byte input and output, report 0'],
  evidence: [hybrid, rc],
  manifest: {
    version: '1.0.0',
    status: 'community',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Researchers read and reapplied both layers on a real Hybrid JIS. The factory chart came from a virtual device. RC1 JIS hardware checks included a USB scan, a RAM remap via passthrough, sensor reads and a same-version reflash. Persistent keymap writes were tested on a virtual RC1 only. US support is inferred from firmware. OpenKey has no hardware verification.',
    safety:
      'Experimental JIS edits preserve shortcuts, mode and sleep. All four layers are read back.',
    provenance: [
      { source: 'public-reverse-engineering', reference: hybrid, status: Evidence.OBSERVED },
      { source: 'firmware-analysis', reference: rc, status: Evidence.INFERRED },
    ],
    limitations: [
      'PFU lists 0020 and 0021 without layout assignments. Only 0022 has a JIS key chart.',
      'RC1 key positions are unknown. US identification is inferred from firmware.',
      'Shortcut bytes are shown as raw data.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: [
      ...query('AA AA 02 00 00', 'Read model and version.'),
      ...query('AA AA C1 00 01 00', 'RC1 only. Check application mode with a ROM read.'),
    ],
    autoConsent(group) {
      const auto = !!findTopreChannel(group);
      return { auto, reason: auto ? 'Listed Topre settings interface' : 'Unknown channel' };
    },
  },
  match(group) {
    const m = topreModel(group.identity);
    return m && findTopreChannel(group)
      ? { applicable: true, score: 95, reasons: [m.name], rejections: [] }
      : { applicable: false, score: 0, reasons: [], rejections: ['No matching Topre interface'] };
  },
  async probe(ctx) {
    const channel = findTopreChannel(ctx.group);
    const m = topreModel(ctx.group.identity);
    const failure: ProbeResult = {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No valid Topre reply.',
      steps: [],
      facts: {},
    };
    if (!channel || !m) return failure;
    if (ctx.level !== 'handshake')
      return { ...failure, status: 'skipped', summary: 'Topre handshake required.' };
    const t = await ctx.open(channel);
    try {
      const facts = await new TopreSession(t, m).identify();
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.OBSERVED,
        summary: facts.model,
        steps: [{ name: 'Topre identity', status: 'pass', detail: facts.type }],
        facts,
      };
    } catch {
      return failure;
    } finally {
      await t.close();
    }
  },
  async createDriver(group, opts) {
    const channel = findTopreChannel(group);
    const m = topreModel(group.identity);
    if (!channel || !m) throw new ProtocolError('No Topre settings interface.');
    return new TopreDriver(
      group,
      m,
      async () => new LoggingTransport(await group.openInterface(channel), opts.log),
    );
  },
};
