import { Evidence, OpenKeyError, ProtocolError } from '@openkey/core';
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
  Kb2Cmd,
  SPARKLINK_MODELS,
  SPARKLINK_PROTOCOL_ID,
  SPARKLINK_REPORT_SIZE,
  SPARKLINK_USAGE,
  SPARKLINK_USAGE_PAGE,
  SPARKLINK_VID,
  SLICE75,
  SLICE_LAYOUT,
  SLICE_SOURCE,
  mayBeSlice75,
  sparkLinkModel,
} from './constants.js';
import { decodeSparkLinkSync } from './codec.js';
import { SparkLinkDriver, SparkLinkSession } from './driver.js';
import { Slice75Driver, SliceSession } from './slice.js';

export function findSparkLinkChannel(
  group: Pick<HidDeviceGroup, 'interfaces'>,
): HidInterfaceInfo | undefined {
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === SPARKLINK_USAGE_PAGE &&
        c.usage === SPARKLINK_USAGE &&
        maxReportSize(c.outputReports, 0) === SPARKLINK_REPORT_SIZE &&
        maxReportSize(c.inputReports, 0) === SPARKLINK_REPORT_SIZE,
    ),
  );
}

export const sparkLinkProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: SPARKLINK_PROTOCOL_ID,
  manifest: {
    version: '1.0.0',
    status: 'experimental',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Protocol framing, checksum, micron scaling, RGB, Per-Key RGB, keymaps, polling rate and profiles reverse-engineered from Royal Kludge’s official web driver (drive.rkgaming.com); verified against a software simulator. Hardware test reports on Linux/macOS/Windows welcome.',
    safety:
      'Uses read-only KB2_CMD_SYNC handshake for identification; encodes actuation and deadzones in exact microns (mm × 1000) with read-back verification (avoiding RK’s web-driver scaling bug). Bootloader, factory reset, and calibration commands are hard-blocked.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SLICE_SOURCE, status: Evidence.INFERRED },
      {
        source: 'official-driver',
        reference:
          'Royal Kludge WebHID configurator (drive.rkgaming.com): SparkLink KB2 0xFFA0/0x0001 protocol (0x5C-framed 64B reports)',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'DKS/SOCD/Mod-Tap/Toggle advanced-key bindings are not yet exposed in the UI; actuation, Rapid Trigger, RGB, Per-Key RGB, Base/Fn keymaps, 125–8000 Hz polling rate and 4 profiles are configurable.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'SparkLink KB2 (Royal Kludge Hall Effect)',
  family: SPARKLINK_PROTOCOL_ID,
  priority: 86,
  supportedDevices: `${SPARKLINK_MODELS.length} Royal Kludge SparkLink Hall-effect keyboards (RK C87 HE, C61/C68/C84/C96/C98, X87, M75 HE) and Chilkey Slice75 HE`,
  supportedFirmware: 'SparkLink KB2 0xFFA0/0x0001 64-byte HID protocol',
  requiredUsagePages: [SPARKLINK_USAGE_PAGE],
  requiredReports: ['64B output + 64B input on 0xFFA0/0x0001'],
  evidence: ['Royal Kludge WebHID configurator (drive.rkgaming.com)'],
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FFA0:0001',
        reportId: 0,
        payloadPrefix: '5C 06 01',
        purpose: 'Read-only KB2_CMD_SYNC (cmd 1) to read board ID, firmware version and run mode.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FFA0:0001',
        reportId: 0,
        payloadPrefix: '',
        purpose:
          'Reads the 5C-framed KB2_CMD_SYNC reply (cmd 0x81) carrying board ID and firmware.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent: (g) => {
      if (mayBeSlice75(g.identity) && findSparkLinkChannel(g))
        return {
          auto: true,
          reason: 'USB number of the Slice75 HE; it is only asked for its model',
        };
      const m = sparkLinkModel(g.identity.vendorId, g.identity.productId);
      if (m) return { auto: true, reason: `listed SparkLink keyboard (${m.brand} ${m.model})` };
      if (g.identity.vendorId === SPARKLINK_VID && findSparkLinkChannel(g)) {
        return { auto: true, reason: 'SparkLink VID 1CA2 with 0xFFA0/0x0001 vendor channel' };
      }
      return { auto: false, reason: 'not a known SparkLink Hall-effect USB ID' };
    },
    identifiedBy: 'handshake',
  },

  match(group): CandidateMatch {
    const channel = findSparkLinkChannel(group);
    const known = sparkLinkModel(group.identity.vendorId, group.identity.productId);
    const isVid = group.identity.vendorId === SPARKLINK_VID;
    if (!channel) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['No 64-byte SparkLink 0xFFA0/0x0001 vendor HID channel.'],
      };
    }
    if (mayBeSlice75(group.identity))
      return {
        applicable: true,
        score: 90,
        reasons: ['USB number of the Chilkey Slice75 HE', '64-byte 0xFFA0/0x0001 vendor channel'],
        rejections: [],
      };
    if (!known && !isVid) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['USB vendor ID does not match SparkLink / Royal Kludge HE (1CA2).'],
      };
    }
    return {
      applicable: true,
      score: known ? 96 : 82,
      reasons: [
        known ? `${known.brand} ${known.model}` : 'SparkLink Hall-effect USB VID (1CA2)',
        '64-byte 0xFFA0/0x0001 vendor channel',
      ],
      rejections: [],
    };
  },

  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const channel = findSparkLinkChannel(ctx.group);
    const slice = mayBeSlice75(ctx.group.identity);
    if (!channel || (!slice && ctx.group.identity.vendorId !== SPARKLINK_VID)) {
      return {
        status: 'fail',
        confidence: Evidence.UNKNOWN,
        summary: 'No SparkLink 0xFFA0/0x0001 channel.',
        steps: [],
        facts: {},
        identified: false,
      };
    }
    if (ctx.level === 'passive' || (slice && ctx.level !== 'handshake')) {
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'Passive descriptor match for SparkLink KB2.',
        steps: [],
        facts: {},
        identified: false,
      };
    }
    let transport;
    try {
      transport = new LoggingTransport(await ctx.group.openInterface(channel), ctx.log);
      if (slice) {
        const sync = await new SliceSession(transport, 1500).request(
          Kb2Cmd.SYNC,
          [1, 2, 3, 4, 0xff, 0xff],
        );
        const info = decodeSparkLinkSync(sync.data);
        // Other keyboards have the same USB numbers, but not this layout number.
        const same = info.kbLayout === SLICE_LAYOUT && info.runMode === 0;
        const model = `${SLICE75.brand} ${SLICE75.model}`;
        return {
          status: same ? 'pass' : 'fail',
          identified: same,
          confidence: same ? Evidence.OBSERVED : Evidence.UNKNOWN,
          summary: same ? `${model} ${info.fwVersion}` : `This keyboard is not a ${model}.`,
          steps: [
            {
              name: 'KB2_CMD_SYNC',
              status: same ? 'pass' : 'fail',
              detail: `layout ${info.kbLayout}`,
            },
          ],
          facts: { layout: info.kbLayout, fwVersion: info.fwVersion, runMode: info.runMode },
        };
      }
      const session = new SparkLinkSession(transport, 800);
      const reply = await session.request(Kb2Cmd.SYNC, [1, 2, 3, 4, 0xff, 0xff]);
      const info = decodeSparkLinkSync(reply.data);
      const known = sparkLinkModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
      return {
        status: 'pass',
        confidence: Evidence.VERIFIED,
        summary: `${known ? `${known.brand} ${known.model}` : 'SparkLink HE'}: ${info.fwVersion || 'synced'}`,
        steps: [
          {
            name: 'KB2_CMD_SYNC',
            status: info.runMode === 0 ? 'pass' : 'fail',
            detail: `boardId=0x${info.boardId.toString(16)}`,
          },
        ],
        facts: {
          boardId: info.boardId,
          fwVersion: info.fwVersion,
          hwVersion: info.hwVersion,
          runMode: info.runMode,
        },
        identified: info.runMode === 0,
      };
    } catch (e) {
      return {
        status: 'error',
        confidence: Evidence.UNKNOWN,
        summary: e instanceof Error ? e.message : String(e),
        steps: [{ name: 'KB2_CMD_SYNC', status: 'fail', detail: String(e) }],
        // PermissionError / TransportError must reach the UI so Linux hidraw access failures
        // are recognised (isAccessFailure), not flattened into a generic probe error.
        facts: { errorCode: e instanceof OpenKeyError ? e.code : 'PROBE_ERROR' },
        identified: false,
      };
    } finally {
      await transport?.close().catch(() => undefined);
    }
  },

  async createDriver(group, opts) {
    const channel = findSparkLinkChannel(group);
    if (!channel) throw new ProtocolError('No SparkLink 0xFFA0/0x0001 channel on this device.');
    const open = async (iface: HidInterfaceInfo) =>
      new LoggingTransport(await group.openInterface(iface), opts.log);
    if (mayBeSlice75(group.identity)) return new Slice75Driver(group, channel, open);
    const known = sparkLinkModel(group.identity.vendorId, group.identity.productId);
    return new SparkLinkDriver(group, channel, known, open);
  },
};
