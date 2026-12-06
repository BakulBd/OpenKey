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
  MADLIONS_BOARDS,
  MADLIONS_KNOWN_VERSION,
  MADLIONS_PROTOCOL_ID,
  MADLIONS_REPORT_SIZE,
  MADLIONS_USAGE,
  MADLIONS_USAGE_PAGE,
  MADLIONS_VID,
  MadCmd,
  madlionsBoard,
} from './constants.js';
import { MadlionsDriver, MadlionsSession } from './driver.js';

export function findMadlionsChannel(
  group: Pick<HidDeviceGroup, 'interfaces'>,
): HidInterfaceInfo | undefined {
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === MADLIONS_USAGE_PAGE &&
        c.usage === MADLIONS_USAGE &&
        maxReportSize(c.outputReports, 0) === MADLIONS_REPORT_SIZE &&
        maxReportSize(c.inputReports, 0) === MADLIONS_REPORT_SIZE,
    ),
  );
}

export const madlionsProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: MADLIONS_PROTOCOL_ID,
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Protocol specification verified on physical MAD60 HE (373B:1053) and MAD68 HE RGB (373B:1058) by madlions-control (MIT); verified against OpenKey simulator.',
    safety:
      'Uses read-only VIA GET_PROTOCOL_VERSION (0x01) handshake; DFU/bootloader/calibration/EEPROM-reset commands are never sent. Actuation and keymap writes are verified by read-back.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference:
          'NasirA1991/madlions-control (MIT): docs/PROTOCOL.md & boards.py — 26 MADLIONS / FGG 373B Hall-effect keyboards',
        status: Evidence.OBSERVED,
      },
    ],
    license: 'MIT',
    limitations: [
      'DKS/SOCD/Hold-Click advanced-key bindings are documented for future UI expansion; Hall-effect actuation, Rapid Trigger, RGB, Per-Key RGB, Base/Fn keymaps, Win lock and Game mode are configurable.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'MADLIONS / FGG Hall-Effect protocol (VIA v9 + 0x96)',
  family: MADLIONS_PROTOCOL_ID,
  priority: 92,
  supportedDevices: `${MADLIONS_BOARDS.length} MADLIONS / FGG Hall-effect keyboards (MAD60/68 HE, FIRE68, MAG68, Z60/Z68; VID 373B)`,
  supportedFirmware: 'MADLIONS VIA v9 + 0x96 vendor Hall-effect HID protocol',
  requiredUsagePages: [MADLIONS_USAGE_PAGE],
  requiredReports: ['32B output + 32B input on 0xFF60/0x61'],
  evidence: ['NasirA1991/madlions-control (MIT)'],
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF60:0061',
        reportId: 0,
        payloadPrefix: '01',
        purpose: 'Read-only VIA GET_PROTOCOL_VERSION (0x01) to confirm protocol v9.',
        effect: 'none',
        evidence: Evidence.OBSERVED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF60:0061',
        reportId: 0,
        payloadPrefix: '',
        purpose: 'Reads 32-byte reply (01 00 09 on MADLIONS v9 firmware).',
        effect: 'none',
        evidence: Evidence.OBSERVED,
      },
    ],
    autoConsent: (g) => {
      const b = madlionsBoard(g.identity.vendorId, g.identity.productId);
      if (b) return { auto: true, reason: `listed MADLIONS board (${b.name})` };
      if (g.identity.vendorId === MADLIONS_VID && findMadlionsChannel(g)) {
        return { auto: true, reason: 'MADLIONS VID 373B with 32B 0xFF60/0x61 channel' };
      }
      return { auto: false, reason: 'not a MADLIONS 373B keyboard' };
    },
    identifiedBy: 'handshake',
  },

  match(group): CandidateMatch {
    if (group.identity.vendorId !== MADLIONS_VID) {
      return { applicable: false, score: 0, reasons: [], rejections: ['vendor ID is not 373B'] };
    }
    if (!findMadlionsChannel(group)) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['missing 32B 0xFF60/0x61 vendor HID channel'],
      };
    }
    const b = madlionsBoard(group.identity.vendorId, group.identity.productId);
    return {
      applicable: true,
      score: b ? 97 : 85,
      reasons: [
        b ? `MADLIONS ${b.name}` : 'MADLIONS VID 373B',
        '32-byte 0xFF60/0x61 Hall-effect vendor channel',
      ],
      rejections: [],
    };
  },

  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const ch = findMadlionsChannel(ctx.group);
    if (!ch) {
      return {
        status: 'fail',
        confidence: Evidence.UNKNOWN,
        summary: 'No 32-byte 0xFF60/0x61 channel.',
        steps: [],
        facts: {},
        identified: false,
      };
    }
    if (ctx.level === 'passive') {
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'Passive match for MADLIONS 373B.',
        steps: [],
        facts: {},
        identified: false,
      };
    }
    let transport;
    try {
      transport = new LoggingTransport(await ctx.group.openInterface(ch), ctx.log);
      const session = new MadlionsSession(transport, 800);
      const r = await session.exchange([MadCmd.GET_PROTOCOL_VERSION]);
      const version = ((r[1] ?? 0) << 8) | (r[2] ?? 0);
      const ok = r[0] === MadCmd.GET_PROTOCOL_VERSION && version > 0;
      const b = madlionsBoard(ctx.group.identity.vendorId, ctx.group.identity.productId);
      return {
        status: ok ? 'pass' : 'fail',
        confidence: ok ? Evidence.VERIFIED : Evidence.HYPOTHESIS,
        summary: ok
          ? `MADLIONS ${b?.name ?? 'HE'} (protocol v${version})`
          : 'Unexpected protocol version reply.',
        steps: [
          {
            name: 'GET_PROTOCOL_VERSION (0x01)',
            status: ok ? 'pass' : 'fail',
            detail: `v${version}`,
          },
        ],
        facts: { protocolVersion: version, expectedVersion: MADLIONS_KNOWN_VERSION },
        identified: ok,
      };
    } catch (e) {
      return {
        status: 'error',
        confidence: Evidence.UNKNOWN,
        summary: e instanceof Error ? e.message : String(e),
        steps: [{ name: 'GET_PROTOCOL_VERSION', status: 'fail', detail: String(e) }],
        facts: {},
        identified: false,
      };
    } finally {
      await transport?.close().catch(() => undefined);
    }
  },

  async createDriver(group, opts): Promise<MadlionsDriver> {
    const ch = findMadlionsChannel(group);
    if (!ch) throw new ProtocolError('No MADLIONS 0xFF60/0x61 channel found.');
    const board = madlionsBoard(group.identity.vendorId, group.identity.productId) ?? {
      productId: group.identity.productId,
      name: group.identity.productName || 'MADLIONS HE',
      rows: 5,
      cols: 15,
      layers: 4,
      layout: '65' as const,
    };
    return new MadlionsDriver(
      group,
      ch,
      board,
      async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    );
  },
};
