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
  SDCX_PROTOCOL_ID,
  SDCX_REPORT_BYTES,
  SDCX_SOURCE,
  SDCX_USAGE,
  SDCX_USAGE_PAGE,
} from './constants.js';
import { SdcxKeypadDriver } from './driver.js';
import { SDCX_MODELS, sdcxModel } from './models.js';
import { SdcxSession } from './session.js';

const modelOf = ({ identity }: HidDeviceGroupInfo) =>
  sdcxModel(identity.vendorId, identity.productId);

export function findSdcxChannel(group: HidDeviceGroupInfo): HidInterfaceInfo | undefined {
  if (!modelOf(group)) return undefined;
  const full = (reports: readonly { reportId: number; size: number }[]) =>
    reports.some((r) => r.reportId === 0 && r.size === SDCX_REPORT_BYTES);
  return group.interfaces.find((iface) =>
    iface.collections.some(
      (c) =>
        c.usagePage === SDCX_USAGE_PAGE &&
        c.usage === SDCX_USAGE &&
        (iface.sizesKnown === false || (full(c.outputReports) && full(c.inputReports))),
    ),
  );
}

const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'vendor FF00:0002',
    reportId: 0,
    payloadPrefix: '06 05',
    purpose:
      'Ask for product ID, firmware version, profile/layer counts and sleep time; read-only.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'vendor FF00:0002',
    reportId: 0,
    payloadPrefix: '',
    purpose: 'Read the configuration reply (AA 05 …).',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];

const STEP = 'GET_CONFIG (06 05)';

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findSdcxChannel(ctx.group);
  const m = modelOf(ctx.group);
  if (!ch || !m) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No SDCX configuration channel',
      steps: [],
      facts: {},
    };
  }
  const model = `${m.brand} ${m.model}`;
  if (ctx.level !== 'handshake') {
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: `USB ID and channel of ${model}; nothing was sent.`,
      steps: [],
      facts: { model },
    };
  }
  const t = await ctx.open(ch);
  try {
    const cfg = await new SdcxSession(t, { timeoutMs: 1000 }).getConfig();
    const validModel = cfg.pid === m.productId && (cfg.firmware > 0 || cfg.version > 0);
    const ok = validModel;
    const facts = {
      model,
      firmware: String(cfg.firmware),
      layers: String(cfg.layerCnt),
      profiles: String(cfg.profileCnt),
    };
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.OBSERVED : Evidence.HYPOTHESIS,
      summary: ok
        ? `Identified ${model} (fw ${cfg.firmware}).`
        : `Unexpected SDCX config reply (pid 0x${cfg.pid.toString(16)}, fw ${cfg.firmware}, layers ${cfg.layerCnt}).`,
      steps: [
        {
          name: STEP,
          status: ok ? 'pass' : 'fail',
          detail: ok
            ? `pid 0x${cfg.pid.toString(16)}, fw ${cfg.firmware}, layers ${cfg.layerCnt}, profiles ${cfg.profileCnt}`
            : `expected pid 0x${m.productId.toString(16)} with valid firmware and layer count`,
        },
      ],
      facts: ok ? facts : {},
      identified: ok,
    };
  } catch (e) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: `No valid SDCX answer to ${STEP}.`,
      steps: [{ name: STEP, status: 'fail', detail: e instanceof Error ? e.message : String(e) }],
      facts: {},
    };
  } finally {
    await t.close().catch(() => undefined);
  }
}

export const sdcxKeypadProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: SDCX_PROTOCOL_ID,
  name: 'SDCX Keypad',
  family: SDCX_PROTOCOL_ID,
  priority: 50,
  supportedDevices: SDCX_MODELS.map((m) => `${m.brand} ${m.model}`).join(', '),
  supportedFirmware: 'Any SDCX WebHID keypad firmware',
  requiredUsagePages: [SDCX_USAGE_PAGE],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: [SDCX_SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from documented SDCX WebHID packets and layout files; tested with a simulated keypad only.',
    safety:
      'Every write is read back and compared. Only allow-listed configuration commands under group 0x06 are sent; firmware update, bootloader, factory reset, macro reset and OEM string commands are refused.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference: SDCX_SOURCE,
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Unknown assignments are preserved. Only single playback is documented.',
      'The editor uses the first 16 macro pointers and preserves unsupported events.',
      '36AE:246F (G-LRA k6_n1) layout and 13 lighting modes come from vendor JSON and are unverified on hardware; knob turn direction is an open question.',
      'Only the five documented keypad USB IDs are matched; untested IDs from the vendor filter list are left out.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: PROBE_OPS,
    autoConsent(group) {
      const m = modelOf(group);
      return m
        ? { auto: true, reason: `listed SDCX keypad (${m.brand} ${m.model})` }
        : { auto: false, reason: 'not a listed SDCX keypad USB ID' };
    },
  },
  match(group) {
    const ch = findSdcxChannel(group);
    const m = modelOf(group);
    if (!ch || !m) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [
          m
            ? 'no configuration channel (FF00:0002, 64-byte report 0)'
            : 'not a listed SDCX keypad USB ID',
        ],
      };
    }
    return {
      applicable: true,
      score: 95,
      reasons: [
        `${m.brand} ${m.model} (${m.vendorId.toString(16).padStart(4, '0')}:${m.productId.toString(16).padStart(4, '0')})`,
      ],
      rejections: [],
    };
  },
  probe,
  async createDriver(group, opts) {
    const ch = findSdcxChannel(group);
    const m = modelOf(group);
    if (!ch || !m) throw new ProtocolError('Not a supported SDCX keypad.');
    return new SdcxKeypadDriver(group, ch, m, {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    });
  },
};
