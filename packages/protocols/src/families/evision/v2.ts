import { Evidence } from '@openkey/core';
import { ENDORFY_BOARDS, endorfyBoard } from '@openkey/devices';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type {
  DriverOptions,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { HIVE, HIVE_LINK, KREO_SOURCE } from './constants.js';
import { HiveDriver, hiveLayout } from './v2-kreo.js';
import { EndorfyDriver, ENDORFY_SOURCE, endorfyDialect } from './endorfy.js';
import { REPORT_ID, USAGE_PAGE, channel } from './protocol.js';
import { EVISION_V2_PROTOCOL_ID, EVisionV2Driver, SOURCE, v2Board, v2Layout } from './v2-driver.js';
import { CLASSIC, V2Session } from './v2-session.js';
import type { V2Dialect } from './v2-session.js';

export { V2Cmd } from './v2-session.js';
export { EVISION_V2_PROTOCOL_ID, EVisionV2Driver, V2_BOARDS, v2Board } from './v2-driver.js';
export { EndorfyDriver } from './endorfy.js';
export * from './endorfy-codes.js';

type Identified = Pick<HidDeviceGroup, 'identity'>;
interface Listed {
  model: string;
  dialect: V2Dialect;
  receiver: boolean;
  create(group: HidDeviceGroup, iface: HidInterfaceInfo, opts: DriverOptions): EVisionV2Driver;
}

const opener = (group: HidDeviceGroup, opts: DriverOptions) => async (i: HidInterfaceInfo) =>
  new LoggingTransport(await group.openInterface(i), opts.log);

function listed({
  identity: { vendorId, productId, productName },
}: Identified): Listed | undefined {
  const found = endorfyBoard(vendorId, productId);
  if (found) {
    const { board, receiver } = found;
    return {
      model: `${board.brand} ${board.model}`,
      dialect: endorfyDialect(board, receiver),
      receiver,
      create: (group, iface, opts) =>
        new EndorfyDriver(group, iface, board, receiver, opener(group, opts), opts.store),
    };
  }
  const board = v2Board(vendorId, productId, productName);
  if (board === HIVE) {
    return {
      model: HIVE.model,
      dialect: HIVE_LINK,
      receiver: false,
      create: (group, iface, opts) =>
        new HiveDriver(
          group,
          iface,
          HIVE.model,
          hiveLayout(v2Layout(HIVE)),
          opener(group, opts),
          HIVE_LINK,
        ),
    };
  }
  return (
    board && {
      model: board.model,
      dialect: CLASSIC,
      receiver: false,
      create: (group, iface, opts) =>
        new EVisionV2Driver(group, iface, board.model, v2Layout(board), opener(group, opts)),
    }
  );
}

export const evisionV2Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: EVISION_V2_PROTOCOL_ID,
  manifest: {
    version: '0.2.0',
    status: 'community',
    transports: { input: ['usb', '2.4ghz'], configuration: ['usb', '2.4ghz'] },
    verification:
      'Implemented from OpenRGB facts and ENDORFY’s own programs, and tested against a simulator. OpenKey has not tested hardware.',
    safety:
      'Every packet must be acknowledged, and what the keyboard can report is read back after each change. Factory reset, firmware update and unexplained commands are never sent.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
      { source: 'public-reverse-engineering', reference: KREO_SOURCE, status: Evidence.INFERRED },
      { source: 'official-driver', reference: ENDORFY_SOURCE, status: Evidence.OBSERVED },
    ],
    license: 'MIT',
    limitations: [
      'KeebMonkey WK870 and BYGG CSB-ICL01: lighting only; their key maps are not documented.',
      'Wired ENDORFY boards cannot say what their keys were changed to; OpenKey shows what it last wrote.',
      'The logo, edge and side lights keep their settings.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'EVision keyboard firmware, second generation (ENDORFY Thock, Omnis, Celeris; KeebMonkey WK870)',
  family: EVISION_V2_PROTOCOL_ID,
  priority: 43,
  supportedDevices: [
    ...new Set(ENDORFY_BOARDS.map((b) => `${b.brand} ${b.model.replace(/ \(.*/, '')}`)),
    'KeebMonkey WK870',
    'BYGG CSB-ICL01',
    HIVE.model,
  ].join(', '),
  supportedFirmware: 'EVision second-generation keyboard firmware (usage page FF1C)',
  requiredUsagePages: [USAGE_PAGE],
  requiredReports: ['FF1C output and input id 4 63B'],
  evidence: [SOURCE, ENDORFY_SOURCE, KREO_SOURCE],
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF1C',
        reportId: REPORT_ID,
        payloadPrefix: '0A 00 03 07',
        purpose: 'Read the capabilities (command 03): marker AA 55 and the number of LEDs.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF1C',
        reportId: REPORT_ID,
        payloadPrefix: '',
        purpose: 'Read the answer.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent: (g) =>
      listed(g)
        ? {
            auto: true,
            reason: 'OpenRGB or the maker’s program sends the same read to this USB identity',
          }
        : { auto: false, reason: 'not a listed second-generation EVision identity' },
  },
  match(group) {
    const rejections = [
      ...(channel(group) ? [] : ['no FF1C collection with output report 4 (63 B)']),
      ...(listed(group) ? [] : ['USB identity not in the second-generation EVision list']),
    ];
    const ok = !rejections.length;
    return {
      applicable: ok,
      score: ok ? 60 : 0,
      reasons: ok ? ['FF1C output report 4 (63 B)', 'USB identity listed'] : [],
      rejections,
    };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const iface = channel(ctx.group);
    const board = listed(ctx.group);
    const none = { confidence: Evidence.HYPOTHESIS, steps: [], facts: {} };
    if (!iface || !board)
      return { ...none, status: 'fail', summary: 'Not a second-generation EVision keyboard' };
    if (ctx.level !== 'handshake')
      return { ...none, status: 'skipped', summary: `Listed as ${board.model}; not asked yet` };
    const t = await ctx.open(iface);
    try {
      const slots = await new V2Session(t, board.dialect).identify();
      return {
        status: 'pass',
        confidence: Evidence.INFERRED,
        summary: `${board.model}: answered the capability read (${slots} LED slots)`,
        steps: [{ name: 'capabilities (0x03)', status: 'pass', detail: `AA 55, ${slots} LEDs` }],
        facts: { model: board.model, ledSlots: slots },
        identified: true,
      };
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      return {
        ...none,
        status: 'fail',
        summary: board.receiver
          ? 'The receiver is there, but the keyboard did not answer. It may be asleep or switched off: press a key and connect again, or use the cable'
          : 'No valid answer to the capability read',
        steps: [{ name: 'capabilities (0x03)', status: 'fail', detail }],
      };
    } finally {
      await t.close().catch(() => undefined);
    }
  },
  async createDriver(group, opts) {
    const iface = channel(group);
    const board = listed(group);
    if (!iface || !board) throw new Error('Not a second-generation EVision keyboard');
    return board.create(group, iface, opts);
  },
};
