import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { NUPHY_U1_PROTOCOL_ID, REPORT_BYTES, USAGE, USAGE_PAGE } from './constants.js';
import { NuPhyU1Driver } from './driver.js';
import { NUPHY_U1_MODELS, loadBoard, nuPhyU1Model } from './models.js';
import { NuPhyU1Session } from './session.js';

const SOURCE = 'NuPhy’s own web app (NuPhyIO); facts only';

/** NuPhy's app opens the collection on the generic page with usage 0: 64 bytes each way. */
export function findNuPhyU1Channel(group: HidDeviceGroup): HidInterfaceInfo | undefined {
  const full = (reports: readonly { reportId: number; size: number }[]) =>
    reports.some((r) => r.reportId === 0 && r.size === REPORT_BYTES);
  return group.interfaces.find((iface) =>
    iface.collections.some(
      (c) =>
        c.usagePage === USAGE_PAGE &&
        c.usage === USAGE &&
        (iface.sizesKnown === false || (full(c.outputReports) && full(c.inputReports))),
    ),
  );
}
const modelOf = ({ identity }: Pick<HidDeviceGroup, 'identity'>) =>
  nuPhyU1Model(identity.vendorId, identity.productId);

export const nuPhyU1Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: NUPHY_U1_PROTOCOL_ID,
  name: 'NuPhy Air V3, Kick, Halo and Node',
  family: NUPHY_U1_PROTOCOL_ID,
  priority: 50,
  supportedDevices: NUPHY_U1_MODELS.map((m) => `NuPhy ${m.model}`).join(', '),
  supportedFirmware: 'All; some lighting and key functions need newer firmware',
  requiredUsagePages: [USAGE_PAGE],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb', 'bluetooth', '2.4ghz'], configuration: ['usb'] },
    verification:
      'Written from the maker’s own web app. Tested with a simulated keyboard, not yet on a real one by OpenKey.',
    safety:
      'Every write is read back. Only a fixed list of commands may be sent; firmware update, factory reset and restoring the layers are not on it.',
    provenance: [{ source: 'official-driver', reference: SOURCE, status: Evidence.INFERRED }],
    license: 'MIT',
    limitations: [
      'Connect the USB cable to change settings.',
      'Changes apply to the mode the keyboard is in, Mac or Windows.',
      'Colours for single keys need firmware that has them (Air75 V3 from 1.0.16.6, Kick75 from 5.0.3.8).',
      'The gestures of the touch bar are switched on and off in NuPhyIO.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'generic desktop, usage 0',
        reportId: 0,
        payloadPrefix: '55 EE',
        purpose: 'Agree on the byte that scrambles the packets; nothing is stored.',
        effect: 'volatile',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'output',
        collection: 'generic desktop, usage 0',
        reportId: 0,
        payloadPrefix: '55 A0',
        purpose: 'Ask for the active mode and the number of keys; read-only.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'output',
        collection: 'generic desktop, usage 0',
        reportId: 0,
        payloadPrefix: '55 A1',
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
        purpose: 'Read the answers (AA EE, AA A1 …).',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent(group) {
      const m = modelOf(group);
      return m
        ? { auto: true, reason: `listed NuPhy keyboard (${m.model})` }
        : { auto: false, reason: 'not a listed NuPhy USB ID' };
    },
  },
  match(group) {
    const m = modelOf(group);
    const ch = findNuPhyU1Channel(group);
    if (m && ch)
      return {
        applicable: true,
        score: 92,
        reasons: [`NuPhy ${m.model} (19f5:${m.productId.toString(16)})`],
        rejections: [],
      };
    return {
      applicable: false,
      score: 0,
      reasons: [],
      rejections: [
        m
          ? 'no settings channel (page 1, usage 0, 64-byte reports)'
          : 'not a USB number of a listed NuPhy keyboard',
      ],
    };
  },
  async probe(ctx) {
    const m = modelOf(ctx.group);
    const ch = findNuPhyU1Channel(ctx.group);
    if (!m || !ch)
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'No NuPhy settings channel',
        steps: [],
        facts: {},
      };
    const model = `NuPhy ${m.model}`;
    if (ctx.level !== 'handshake')
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: `USB number and channel of the ${model}; nothing was sent.`,
        steps: [],
        facts: { model },
      };
    const t = await ctx.open(ch);
    const name = 'Firmware version (55 A1)';
    try {
      const s = new NuPhyU1Session(t, { timeoutMs: 600 });
      await s.handshake();
      await s.base();
      const firmware = await s.firmware();
      return {
        status: 'pass',
        confidence: Evidence.OBSERVED,
        summary: `Identified ${model} (firmware ${firmware}).`,
        steps: [{ name, status: 'pass', detail: `firmware ${firmware}` }],
        facts: { model, firmware },
        identified: true,
      };
    } catch (e) {
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'The keyboard did not answer like a NuPhy keyboard.',
        steps: [{ name, status: 'fail', detail: e instanceof Error ? e.message : String(e) }],
        facts: {},
      };
    } finally {
      await t.close().catch(() => undefined);
    }
  },
  async createDriver(group, opts) {
    const m = modelOf(group);
    const ch = findNuPhyU1Channel(group);
    if (!m || !ch) throw new ProtocolError('Not a supported NuPhy keyboard.');
    return new NuPhyU1Driver(group, ch, m, await loadBoard(m.board), {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    });
  },
};
