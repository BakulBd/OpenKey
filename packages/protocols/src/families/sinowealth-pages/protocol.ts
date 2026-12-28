import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { ID, SOURCE } from './constants.js';
import type { Variant } from './constants.js';
import { SinowealthPagesDriver } from './driver.js';
import { inspect } from './lighting.js';
import { SinoSession } from './session.js';

interface Channel {
  variant: Variant;
  cmdIface: HidInterfaceInfo;
  pageIface: HidInterfaceInfo;
}

function channel(group: HidDeviceGroupInfo): Channel | undefined {
  const { vendorId, productId } = group.identity;
  if (vendorId !== 0x258a || productId !== 0x0049) return;
  if (!['usb', 'unknown'].includes(group.transportHint)) return;
  const reports = group.interfaces.flatMap((i) => i.collections.flatMap((c) => c.featureReports));
  if (reports.some((r) => r.reportId === 10 && r.size === 64)) return;
  const large = reports.some((r) => r.reportId === 6 && r.size === 1031);
  let command: HidInterfaceInfo | undefined;
  let page: HidInterfaceInfo | undefined;
  for (const iface of group.interfaces) {
    if (iface.sizesKnown === false) continue;
    if (iface.interfaceNumber !== undefined && iface.interfaceNumber !== 1) continue;
    const vendor = iface.collections.filter((c) => c.usagePage === 0xff00);
    const has = (id: number, size: number) =>
      vendor.some((c) => c.featureReports.some((r) => r.reportId === id && r.size === size));
    if (!large && has(8, 381)) return { variant: 'stream', cmdIface: iface, pageIface: iface };
    if (has(5, 5) && has(6, 1031)) return { variant: 'pages', cmdIface: iface, pageIface: iface };
    // WebHID can expose each top-level collection as a separate handle.
    if (iface.interfaceNumber === undefined) {
      if (has(5, 5)) command = iface;
      if (has(6, 1031)) page = iface;
    }
  }
  if (command && page) return { variant: 'pages', cmdIface: command, pageIface: page };
}

async function openSession(
  ch: Channel,
  open: (iface: HidInterfaceInfo) => Promise<HidTransport>,
  sleep?: (ms: number) => Promise<void>,
) {
  const command = await open(ch.cmdIface);
  try {
    const page = ch.cmdIface === ch.pageIface ? command : await open(ch.pageIface);
    return new SinoSession(command, ch.variant, sleep, page);
  } catch (error) {
    await command.close();
    throw error;
  }
}

export const sinowealthPagesProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: ID,
  family: ID,
  name: 'SinoWealth lighting',
  priority: 50,
  supportedDevices: 'Redragon K617 family, Portronics Hydra 10 variant, Machenike K500-B94',
  supportedFirmware: 'USB 258A:0049 with page or live lighting reports',
  requiredUsagePages: [0xff00],
  requiredReports: ['Feature 5 (5 B) and 6 (1031 B), or 8 (381 B)'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Community hardware tests cover only the K617 and K500-B94. OpenKey uses simulations.',
    safety: 'Settings and colour pages are read back. Live frames cannot be verified.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: [
      'Choose a matching picture for per-key colours. The keyboard cannot identify its model.',
      'Live lighting needs an open connection. Key assignments and macros are unknown.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  match(group) {
    const ch = channel(group);
    return ch
      ? { applicable: true, score: 95, reasons: [`258A:0049 FF00 ${ch.variant}`], rejections: [] }
      : {
          applicable: false,
          score: 0,
          reasons: [],
          rejections: ['No matching SinoWealth channel'],
        };
  },
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'feature-set',
        collection: 'FF00',
        reportId: 5,
        payloadPrefix: '83 B6 00 00 00',
        purpose: 'Request lighting settings on page keyboards.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'feature-get',
        collection: 'FF00',
        reportId: 6,
        payloadPrefix: '',
        purpose: 'Check the settings marker and lighting table.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent(group) {
      const live = channel(group)?.variant === 'stream';
      return {
        auto: live,
        reason: live ? 'No reports sent' : 'Shared USB identity and command channel',
      };
    },
  },
  async probe(ctx) {
    const ch = channel(ctx.group);
    const fail = (summary: string) => ({
      status: 'fail' as const,
      confidence: Evidence.HYPOTHESIS,
      summary,
      steps: [],
      facts: {},
    });
    if (!ch) return fail('No matching lighting reports.');
    const { variant } = ch;
    if (variant === 'stream') {
      // The listed write-only device has no question we can safely send.
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.INFERRED,
        steps: [],
        facts: { variant },
        summary: 'Known USB number and live report layout. No data sent.',
      };
    }
    if (ctx.level !== 'handshake') {
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        steps: [],
        facts: { variant },
        summary: 'Lighting settings have not been checked.',
      };
    }
    const session = await openSession(ch, (iface) => ctx.open(iface));
    try {
      const count = inspect(await session.read('settings'));
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.OBSERVED,
        steps: [],
        facts: { variant, count },
        summary: 'Recognised the lighting settings page.',
      };
    } catch {
      return fail('No valid lighting settings page.');
    } finally {
      await session.close();
    }
  },
  async createDriver(group, opts) {
    const ch = channel(group);
    if (!ch) throw new ProtocolError('No matching lighting reports.');
    const open = async (iface: HidInterfaceInfo) =>
      new LoggingTransport(await group.openInterface(iface), opts.log);
    return new SinowealthPagesDriver(group, ch.variant, opts.store, () =>
      openSession(ch, open, opts.sleep),
    );
  },
};
