import { Evidence, ProtocolError } from '@openkey/core';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type {
  ProbeContext,
  ProbeOperation,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { PAGES, XSYD_PROTOCOL_ID, XSYD_SOURCE } from './constants.js';
import { XsydDriver } from './driver.js';
import { XSYD_IDS } from './ids.js';
import { AK680_V3, findXsydChannel, isXsyd, modelName } from './models.js';
import { XsydSession } from './session.js';

const others = [...XSYD_IDS.values()].flat().length - 1;
const PROBE_OPS: ProbeOperation[] = ['FFB0:0001', 'FF80:0001'].flatMap((collection) =>
  ['01 01', '01 02', '01 03', ''].map((payloadPrefix): ProbeOperation => ({
    level: 'handshake',
    op: payloadPrefix ? 'output' : 'input-read',
    collection: `vendor ${collection}`,
    reportId: 0,
    payloadPrefix,
    purpose: payloadPrefix
      ? 'Ask for the version, the board and what the keyboard has; read-only.'
      : 'Read the answer, which starts with the same two bytes.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  })),
);
const STEP = 'Version, board and features (01 01, 01 02, 01 03)';

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findXsydChannel(ctx.group);
  const failed = { confidence: Evidence.HYPOTHESIS, steps: [], facts: {} };
  if (!ch) return { ...failed, status: 'fail', summary: 'No settings channel of this family' };
  const model = modelName(ctx.group.identity);
  if (ctx.level !== 'handshake')
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: `USB number and channel of the ${model}; nothing was sent.`,
      steps: [],
      facts: { model },
    };
  // The answer about the board holds the serial number, so it stays out of the shared log.
  const quiet = await ctx.group.openInterface(ch);
  try {
    const info = await new XsydSession(quiet).identify();
    const facts = { model, firmware: info.firmware, protocol: info.protocol, board: info.board };
    return {
      status: 'pass',
      confidence: Evidence.OBSERVED,
      summary: `Identified ${model} (fw ${info.firmware}).`,
      steps: [
        {
          name: STEP,
          status: 'pass',
          detail: Object.entries(facts)
            .map(([k, v]) => `${k} ${v}`)
            .join(', '),
        },
      ],
      facts,
      identified: true,
    };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return {
      ...failed,
      status: 'fail',
      summary: e instanceof ProtocolError ? detail : 'The keyboard did not say what it is.',
      steps: [{ name: STEP, status: 'fail', detail }],
    };
  } finally {
    await quiet.close().catch(() => undefined);
  }
}

export const xsydProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: XSYD_PROTOCOL_ID,
  name: 'XSYD Hub (magnetic switches)',
  family: XSYD_PROTOCOL_ID,
  priority: 50,
  supportedDevices: `${AK680_V3.name}, and ${others} more USB numbers of the maker’s web page`,
  supportedFirmware: 'Any the maker’s web page supports',
  requiredUsagePages: [...PAGES],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: [XSYD_SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Written from the maker’s own web page and the USB numbers and channels an owner reported (issue #32). Tested with a simulated keyboard only.',
    safety:
      'Every write is read back. Only listed commands are sent; those for firmware updates, factory reset and calibration are not among them.',
    provenance: [{ source: 'official-driver', reference: XSYD_SOURCE, status: Evidence.INFERRED }],
    license: 'MIT',
    limitations: [
      'Changes apply to the profile that is active, and to Windows or Mac, whichever the keyboard is set to.',
      'The keyboard tells where its keys are and what they do from the factory; OpenKey draws what it says.',
      'Names of a few lighting effects, and which way they run, have not been seen on a keyboard yet.',
      'The lighting sleep time is not offered, because its unit is not known.',
      'Only the AK680 V3 has a name in OpenKey; other keyboards of the list show the name they give over USB.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: PROBE_OPS,
    autoConsent(group) {
      return isXsyd(group.identity)
        ? { auto: true, reason: `listed keyboard (${modelName(group.identity)})` }
        : { auto: false, reason: 'not a listed USB number of this family' };
    },
  },
  match(group) {
    const known = isXsyd(group.identity);
    if (!findXsydChannel(group))
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [
          known
            ? 'no settings channel (FFB0:0001 or FF80:0001, 64-byte reports)'
            : 'not a USB number of this family',
        ],
      };
    const { vendorId, productId } = group.identity;
    return {
      applicable: true,
      score: 95,
      reasons: [
        `${modelName(group.identity)} (${vendorId.toString(16)}:${productId.toString(16)})`,
      ],
      rejections: [],
    };
  },
  probe,
  async createDriver(group, opts) {
    const ch = findXsydChannel(group);
    if (!ch) throw new ProtocolError('Not a supported keyboard of this family.');
    return new XsydDriver(group, ch, { store: opts.store, log: opts.log });
  },
};
