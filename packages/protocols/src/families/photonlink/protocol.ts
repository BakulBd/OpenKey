import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo, HidInterfaceInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type {
  ProbeContext,
  ProbeOperation,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import {
  PHOTONLINK_PROTOCOL_ID,
  PHOTONLINK_REPORT_BYTES,
  PHOTONLINK_SOURCE,
  PHOTONLINK_USAGE,
  PHOTONLINK_USAGE_PAGE,
} from './constants.js';
import { PhotonLinkDriver } from './driver.js';
import { PHOTONLINK_MODELS, photonLinkModel } from './models.js';
import { PhotonLinkSession } from './session.js';

const modelOf = ({ identity }: HidDeviceGroupInfo) =>
  photonLinkModel(identity.vendorId, identity.productId);

export function findPhotonLinkChannel(group: HidDeviceGroupInfo): HidInterfaceInfo | undefined {
  if (!modelOf(group)) return undefined;
  const full = (reports: readonly { reportId: number; size: number }[]) =>
    reports.some((r) => r.reportId === 0 && r.size === PHOTONLINK_REPORT_BYTES);
  return group.interfaces.find((iface) =>
    iface.collections.some(
      (c) =>
        c.usagePage === PHOTONLINK_USAGE_PAGE &&
        c.usage === PHOTONLINK_USAGE &&
        (iface.sizesKnown === false || (full(c.outputReports) && full(c.inputReports))),
    ),
  );
}

/** First byte of the question that identifies the keyboard; a connection picks its own later. */
const PROBE_SESSION = 0x4f;
const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'vendor FF00:0001',
    reportId: 0,
    payloadPrefix: '4F 01 01',
    purpose: 'Ask for the firmware version and the number of rows, columns and layers; read-only.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'vendor FF00:0001',
    reportId: 0,
    payloadPrefix: '',
    purpose: 'Read the answer (4F 01 01 …).',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];
const STEP = 'SYNC (01 01)';

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findPhotonLinkChannel(ctx.group);
  const m = modelOf(ctx.group);
  if (!ch || !m)
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No PhotonLink channel',
      steps: [],
      facts: {},
    };
  const model = `${m.brand} ${m.model}`;
  if (ctx.level !== 'handshake')
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: `USB number and channel of the ${model}; nothing was sent.`,
      steps: [],
      facts: { model },
    };
  const t = await ctx.open(ch);
  try {
    const info = await new PhotonLinkSession(t, { timeoutMs: 1000, id: PROBE_SESSION }).sync();
    const facts = {
      model,
      firmware: info.firmware,
      ...(info.running
        ? { matrix: `${info.rows} × ${info.cols}`, layers: String(info.layers) }
        : { mode: 'waiting for new firmware' }),
    };
    return {
      status: info.running ? 'pass' : 'fail',
      confidence: Evidence.OBSERVED,
      summary: info.running
        ? `Identified ${model} (fw ${info.firmware}).`
        : `The ${model} is waiting for new firmware. Plug it in again to leave this mode.`,
      steps: [
        {
          name: STEP,
          status: info.running ? 'pass' : 'fail',
          detail: Object.entries(facts)
            .map(([k, v]) => `${k} ${v}`)
            .join(', '),
        },
      ],
      facts,
      identified: info.running,
    };
  } catch (e) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: `No PhotonLink answer to ${STEP}.`,
      steps: [{ name: STEP, status: 'fail', detail: e instanceof Error ? e.message : String(e) }],
      facts: {},
    };
  } finally {
    await t.close().catch(() => undefined);
  }
}

export const photonLinkProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: PHOTONLINK_PROTOCOL_ID,
  name: 'PhotonLink (AULA A HUB)',
  family: PHOTONLINK_PROTOCOL_ID,
  priority: 50,
  supportedDevices: PHOTONLINK_MODELS.map((m) => `${m.brand} ${m.model}`).join(', '),
  supportedFirmware: 'Any the maker’s web app supports',
  requiredUsagePages: [PHOTONLINK_USAGE_PAGE],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: [`${PHOTONLINK_SOURCE}; facts only`],
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Written from the maker’s own web app and the USB numbers and channels an owner reported (issue #27). Tested with a simulated keyboard only.',
    safety:
      'Every write except single key colours, which the keyboard cannot report, is read back. Only listed commands are sent; those for firmware updates, restart, factory reset and calibration are not among them.',
    provenance: [
      {
        source: 'official-driver',
        reference: `${PHOTONLINK_SOURCE}; facts only`,
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Changes apply to the profile that is active on the keyboard.',
      'The keyboard does not say what its Fn layers hold from the factory.',
      'Colours of single keys cannot be read back. Whether they stay after the cable is pulled is not known yet.',
      'Which way an effect runs for each direction has not been seen on a keyboard yet.',
      'The WIN60 V2 and WIN60 V2 SE speak the same protocol but are not offered: their factory key table is not known.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: PROBE_OPS,
    autoConsent(group) {
      const m = modelOf(group);
      return m
        ? { auto: true, reason: `listed ${m.brand} keyboard (${m.model})` }
        : { auto: false, reason: 'not a listed PhotonLink USB ID' };
    },
  },
  match(group) {
    const ch = findPhotonLinkChannel(group);
    const m = modelOf(group);
    if (!ch || !m)
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [
          m
            ? 'no settings channel (FF00:0001, 64-byte reports)'
            : 'not a USB number of a listed PhotonLink keyboard',
        ],
      };
    return {
      applicable: true,
      score: 95,
      reasons: [`${m.brand} ${m.model} (${m.vendorId.toString(16)}:${m.productId.toString(16)})`],
      rejections: [],
    };
  },
  probe,
  async createDriver(group, opts) {
    const ch = findPhotonLinkChannel(group);
    const m = modelOf(group);
    if (!ch || !m) throw new ProtocolError('Not a supported PhotonLink keyboard.');
    return new PhotonLinkDriver(group, ch, m, {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    });
  },
};
