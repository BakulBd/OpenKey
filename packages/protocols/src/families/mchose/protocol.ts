import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo, HidReportInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { source } from './constants.js';
import { glwSource } from './glw.js';
import { GlwDriver } from './glw-driver.js';
import { allBoards, identify } from './models.js';
import { MchoseSession } from './session.js';
import { MchoseDriver } from './driver.js';

function channel(g: HidDeviceGroupInfo) {
  const board = allBoards.find(
    (b) => b.vendorId === g.identity.vendorId && b.productId === g.identity.productId,
  );
  if (!board) return;
  const extended = 'picture' in board;
  const fits = (rs: HidReportInfo[]) => rs.some((r) => r.reportId === 0 && r.size === 64);
  const iface = g.interfaces.find(
    (i) =>
      (extended || i.interfaceNumber === undefined || i.interfaceNumber === 1) &&
      i.collections.some(
        (c) =>
          ((c.usagePage === 1 && c.usage === 0) ||
            (extended && c.usagePage === 0xff00 && c.usage === 1)) &&
          ((!extended && i.sizesKnown === false) ||
            (fits(c.inputReports) && fits(c.outputReports))),
      ),
  );
  if (board && iface && ['unknown', 'usb'].includes(g.transportHint)) return { board, iface };
}

const checks = [
  'Jet 75 II V116 hardware tests confirmed factory positions, remapping, actuation and stored colours. Sources disagree on the USB ID.',
  'OpenMouse tested Air III firmware 116 on Windows. It restored changes to travel, polling, locks, lighting, colours, profiles, names, maps, macros, DKS, toggle, tap-hold and pairs.',
  'V2 III firmware 116 on Linux passed reads and restored brightness and key colours.',
  'Mix 87 III firmware 1.22 on Windows supplied identity, profiles, settings, travel, names and factory keys. Writes were untested.',
];

export const mchoseProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: 'mchose',
  family: 'mchose',
  name: 'MCHOSE',
  priority: 50,
  supportedDevices: allBoards.map((b) => b.model).join(', '),
  supportedFirmware: 'M HUB GLW',
  requiredUsagePages: [1, 0xff00],
  requiredReports: ['0001:0000 or FF00:0001 input and output 0, 64 bytes'],
  evidence: [source, glwSource, ...checks],
  manifest: {
    version: '1.0.0',
    status: 'community',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: checks.join(' '),
    safety: 'Experimental writes require an echo and a separate read.',
    provenance: [
      { source: 'public-reverse-engineering', reference: source, status: Evidence.INFERRED },
      { source: 'public-reverse-engineering', reference: glwSource, status: Evidence.INFERRED },
    ],
    limitations: ['USB only. Macro playback and advanced key behaviour need hardware testing.'],
    fixtures: [],
    verifiedIdentities: [],
  },
  match(group) {
    const found = channel(group);
    return found
      ? { applicable: true, score: 95, reasons: [found.board.model], rejections: [] }
      : { applicable: false, score: 0, reasons: [], rejections: ['No matching MCHOSE interface.'] };
  },
  probePlan: {
    autoConsent: (group) => ({
      auto: !!channel(group),
      reason: 'Requires a listed USB ID and settings interface.',
    }),
    operations: ['0001:0000', 'FF00:0001'].flatMap((collection) =>
      ['55 03', '55 07'].flatMap(
        (prefix) =>
          [
            {
              level: 'handshake',
              op: 'output',
              collection,
              reportId: 0,
              payloadPrefix: prefix,
              purpose: 'Read firmware or factory keys.',
              effect: 'none',
              evidence: Evidence.INFERRED,
            },
            {
              level: 'handshake',
              op: 'input-read',
              collection,
              reportId: 0,
              payloadPrefix: '',
              purpose: 'Check reply and checksum.',
              effect: 'none',
              evidence: Evidence.INFERRED,
            },
          ] as const,
      ),
    ),
  },
  async probe(ctx) {
    const found = channel(ctx.group);
    const failure = {
      status: 'fail' as const,
      confidence: Evidence.HYPOTHESIS,
      steps: [],
      summary: 'No valid MCHOSE identification.',
      facts: {},
      identified: false,
    };
    if (!found) return failure;
    if (ctx.level !== 'handshake')
      return { ...failure, status: 'skipped', summary: found.board.model };
    const io = await ctx.open(found.iface);
    try {
      const { version, shape } = await identify(new MchoseSession(io), found.board);
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.OBSERVED,
        summary: shape.name,
        facts: { version, model: shape.name, keys: shape.keys.length },
        steps: [],
      };
    } catch {
      return failure;
    } finally {
      await io.close();
    }
  },
  async createDriver(group, opts) {
    const found = channel(group);
    if (!found) throw new ProtocolError('Unsupported MCHOSE keyboard.');
    const open = async () => new LoggingTransport(await group.openInterface(found.iface), opts.log);
    return 'picture' in found.board
      ? new GlwDriver(group.identity, found.board, open)
      : new MchoseDriver(group.identity, found.board, open);
  },
};
