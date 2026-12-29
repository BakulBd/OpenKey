import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport, maxReportSize } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import {
  GMK87_PAYLOAD_BYTES,
  GMK87_PID_WIRED,
  GMK87_PID_WIRELESS,
  GMK87_PROTOCOL_ID,
  GMK87_REPORT_ID,
  GMK87_USAGE_PAGE,
  GMK87_VID,
} from './codec.js';
import { Gmk87Driver } from './driver.js';

export function findGmk87Channel(
  group: Pick<HidDeviceGroup, 'interfaces'>,
): HidInterfaceInfo | undefined {
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === GMK87_USAGE_PAGE &&
        maxReportSize(c.outputReports, GMK87_REPORT_ID) >= GMK87_PAYLOAD_BYTES,
    ),
  );
}

const isGmk87Id = ({ vendorId, productId, productName }: HidDeviceGroup['identity']) =>
  vendorId === GMK87_VID &&
  (productId === GMK87_PID_WIRED || productId === GMK87_PID_WIRELESS) &&
  !/kreo/i.test(productName);

export const gmk87Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: GMK87_PROTOCOL_ID,
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb', '2.4ghz'], configuration: ['usb', '2.4ghz'] },
    verification:
      'Clock sync, underglow RGB, and 240×135 RGB565BE LCD frame upload verified on wired GMK87 (320F:5055) by gmk87-tauri-app (MIT); verified against OpenKey simulator.',
    safety:
      'Detection sends nothing (passive USB ID + 0xFF1C report 4 match). Never sends unsafe PREP_READ (0x03) or READ_CFG (0x05) commands. Keeps a local 48-byte snapshot so settings compose cleanly.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'misaid/gmk87-tauri-app (MIT): docs/protocol.md — Zuoya GMK87 wired (320F:5055) & 2.4 GHz (320F:5088)',
        status: Evidence.OBSERVED,
      },
    ],
    license: 'MIT',
    limitations: [
      'The GMK87 0xFF1C LCD channel is write-only; keymaps use the board’s separate QMK/VIA 0xFF60 interface.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Zuoya GMK87 LCD, Clock & RGB protocol (0xFF1C)',
  family: GMK87_PROTOCOL_ID,
  priority: 88,
  supportedDevices: 'Zuoya GMK87 (wired 320F:5055 and 2.4 GHz 320F:5088)',
  supportedFirmware: 'GMK87 0xFF1C report ID 0x04 display & RGB protocol',
  requiredUsagePages: [GMK87_USAGE_PAGE],
  requiredReports: ['63B output report ID 0x04 on 0xFF1C'],
  evidence: ['misaid/gmk87-tauri-app (MIT)'],
  probePlan: {
    operations: [],
    autoConsent: (g) =>
      isGmk87Id(g.identity)
        ? {
            auto: true,
            reason: 'no packet is sent: matched Zuoya GMK87 USB ID and 0xFF1C report 4',
          }
        : { auto: false, reason: 'not a Zuoya GMK87 USB ID' },
    identifiedBy: 'vendor-model-list',
  },

  match(group): CandidateMatch {
    if (!isGmk87Id(group.identity)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['not a GMK87 USB identity'],
      };
    }
    if (!findGmk87Channel(group)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['missing 0xFF1C report ID 0x04 63B output channel'],
      };
    }
    return {
      applicable: true,
      score: 94,
      reasons: ['Zuoya GMK87 USB ID (320F:5055/5088)', '0xFF1C report ID 0x04 LCD & RGB channel'],
      rejections: [],
    };
  },

  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const ok = isGmk87Id(ctx.group.identity) && !!findGmk87Channel(ctx.group);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.OBSERVED : Evidence.HYPOTHESIS,
      summary: ok ? 'Zuoya GMK87 LCD & RGB interface identified' : 'Not a GMK87 interface',
      steps: [
        {
          name: 'GMK87 descriptor check',
          status: ok ? 'pass' : 'fail',
          detail: '320F:5055/5088 + 0xFF1C',
        },
      ],
      facts: ok ? { model: 'Zuoya GMK87' } : {},
      identified: ok,
    };
  },

  async createDriver(group, opts): Promise<Gmk87Driver> {
    if (!isGmk87Id(group.identity)) throw new ProtocolError('Not a GMK87 device.');
    const ch = findGmk87Channel(group);
    if (!ch) throw new ProtocolError('No GMK87 0xFF1C report 4 channel on this device.');
    return new Gmk87Driver(
      group,
      ch,
      opts.store,
      async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
      opts.sleep,
    );
  },
};
