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
import { ASUS_ROG_PROTOCOL_ID, AsusRogDriver, auraPacket } from './driver.js';
import {
  ASUS_REPORT_BYTES,
  ASUS_ROG_MODELS,
  ASUS_USAGE_PAGE,
  ASUS_VID,
  asusRogModel,
} from './models.js';

const SOURCE = 'OpenRGB AsusAuraKeyboardController (GPL-2.0, facts only)';

export function findAsusRogChannel(group: HidDeviceGroup): HidInterfaceInfo | undefined {
  const listed = !!asusRogModel(group.identity.vendorId, group.identity.productId);
  return group.interfaces.find((iface) =>
    iface.collections.some((c) => {
      if (c.usagePage !== ASUS_USAGE_PAGE) return false;
      if (iface.sizesKnown === false) return listed;
      return c.outputReports.some((r) => r.reportId === 0 && r.size === ASUS_REPORT_BYTES);
    }),
  );
}

const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'vendor 0xFF00',
    reportId: 0,
    payloadPrefix: '12 00',
    purpose: 'Read ASUS Aura firmware version (0x12 0x00); read-only.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'vendor 0xFF00',
    reportId: 0,
    payloadPrefix: '',
    purpose: 'Read reply echoing 0x12 with firmware version bytes.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findAsusRogChannel(ctx.group);
  const m = asusRogModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
  if (!ch || !m) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No ASUS Aura channel',
      steps: [],
      facts: {},
    };
  }
  if (ctx.level !== 'handshake') {
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: 'Descriptor matches ASUS Aura USB (handshake skipped in passive mode).',
      steps: [],
      facts: { model: m.model },
    };
  }
  const t = await ctx.open(ch);
  try {
    t.drainInput();
    await t.sendOutputReport(0, auraPacket([0x12, 0x00]));
    const reply = await t.readInputReport(800);
    if (!reply || reply.length < 8 || reply[0] !== 0x12) {
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'No ASUS Aura answer to GET_FW (0x12 0x00).',
        steps: [
          {
            name: 'Aura GET_FW (0x12 0x00)',
            status: 'fail',
            detail: reply ? `Unexpected prefix 0x${(reply[0] ?? 0).toString(16)}` : 'Timeout',
          },
        ],
        facts: {},
      };
    }
    const hex2 = (b: number) => b.toString(16).toUpperCase().padStart(2, '0');
    const fw = m.fwReversed
      ? `${hex2(reply[5]!)}.${hex2(reply[4]!)}.${hex2(reply[3]!)}`
      : `${hex2(reply[4]!)}.${hex2(reply[5]!)}.${hex2(reply[6]!)}`;
    return {
      status: 'pass',
      confidence: Evidence.OBSERVED,
      summary: `Identified ASUS ${m.model} (Aura fw ${fw}).`,
      steps: [{ name: 'Aura GET_FW (0x12 0x00)', status: 'pass', detail: `fw ${fw}` }],
      facts: { model: m.model, firmware: fw },
      identified: true,
    };
  } finally {
    await t.close().catch(() => undefined);
  }
}

export const asusRogProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: ASUS_ROG_PROTOCOL_ID,
  name: 'ASUS ROG / TUF Aura USB',
  family: ASUS_ROG_PROTOCOL_ID,
  priority: 45,
  supportedDevices: ASUS_ROG_MODELS.map((m) => m.model).join(', '),
  supportedFirmware: 'ASUS Aura USB keyboard firmware (0xFF00, 64-byte reports)',
  requiredUsagePages: [ASUS_USAGE_PAGE],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb', '2.4ghz'], configuration: ['usb', '2.4ghz'] },
    verification:
      'Implemented from OpenRGB AsusAuraKeyboardController (facts only). Tested against a simulated ASUS ROG Azoth; untested on real hardware by OpenKey.',
    safety:
      'Lighting commands only (0x51 0x2C effects, 0x50 0x55 save, 0xC0 0x81 direct per-key). Never sends firmware update or factory reset packets.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: [
      'Hardware lighting modes cannot be read back from the keyboard; OpenKey mirrors what it last wrote.',
      'Keymaps, macros, and ROG Azoth OLED screen are not yet implemented.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: PROBE_OPS,
    autoConsent(group) {
      const m = asusRogModel(group.identity.vendorId, group.identity.productId);
      return m
        ? { auto: true, reason: `listed ASUS Aura keyboard (${m.model}) on 0xFF00` }
        : { auto: false, reason: 'not a listed ASUS ROG / TUF keyboard USB ID' };
    },
  },
  match(group) {
    const ch = findAsusRogChannel(group);
    const m = asusRogModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [
          !m
            ? 'USB ID is not a listed ASUS ROG / TUF keyboard'
            : 'no 0xFF00 64-byte output channel found',
        ],
      };
    }
    return {
      applicable: true,
      score: 90,
      reasons: [`ASUS ${m.model} (${ASUS_VID.toString(16)}:${m.productId.toString(16)}) on 0xFF00`],
      rejections: [],
    };
  },
  probe,
  async createDriver(group, opts) {
    const ch = findAsusRogChannel(group);
    const m = asusRogModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) throw new ProtocolError('Not a supported ASUS ROG / TUF Aura keyboard.');
    return new AsusRogDriver(group, ch, m, {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    });
  },
};
