import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo, HidReportInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { ARBITER_PROTOCOL_ID, FRAME_BYTES, SOURCE } from './constants.js';
import { ArbiterDriver } from './driver.js';
import { ARBITER_MODELS } from './models.js';
import { ArbiterSession } from './session.js';

export function findArbiterChannel(group: HidDeviceGroupInfo) {
  if (!['usb', 'unknown'].includes(group.transportHint)) return;
  const { vendorId, productId } = group.identity;
  const fits = (reports: HidReportInfo[]) =>
    reports.some((r) => r.reportId === 0 && r.size === FRAME_BYTES);
  for (const model of ARBITER_MODELS) {
    if (model.vendorId !== vendorId || model.productId !== productId) continue;
    const iface = group.interfaces.find((i) =>
      i.collections.some(
        (c) =>
          c.usagePage === model.page &&
          c.usage === 1 &&
          (i.sizesKnown === false || (fits(c.inputReports) && fits(c.outputReports))),
      ),
    );
    if (iface) return { model, iface };
  }
}

export const arbiterProtocol: ProtocolDefinition = {
  id: ARBITER_PROTOCOL_ID,
  family: ARBITER_PROTOCOL_ID,
  name: 'Arbiter Studio',
  apiVersion: ADAPTER_API_VERSION,
  priority: 50,
  supportedDevices: [...new Set(ARBITER_MODELS.map((m) => m.name))].join(', '),
  supportedFirmware: 'Wired versions supported by the Arbiter web app',
  requiredUsagePages: [0xff01, 0xff02],
  requiredReports: ['64-byte input and output, report ID 0'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Simulator only.',
    safety: 'Only listed commands are sent. Each change is read back.',
    provenance: [{ source: 'official-driver', reference: SOURCE, status: Evidence.INFERRED }],
    limitations: ['Only the active profile can be edited.', 'SuperTap read size is uncertain.'],
    fixtures: [],
    verifiedIdentities: [],
  },
  match(group) {
    const ch = findArbiterChannel(group);
    return ch
      ? { applicable: true, score: 95, reasons: [ch.model.name], rejections: [] }
      : {
          applicable: false,
          score: 0,
          reasons: [],
          rejections: ['No matching Arbiter collection.'],
        };
  },
  probePlan: {
    operations: (['output', 'input-read'] as const).map((op) => ({
      op,
      level: 'handshake',
      collection: 'FF01 or FF02, usage 1',
      reportId: 0,
      payloadPrefix: op === 'output' ? '00 02 00 00' : '',
      purpose: 'Read firmware version.',
      effect: 'none',
      evidence: Evidence.INFERRED,
    })),
    autoConsent(group) {
      const auto = !!findArbiterChannel(group);
      return { auto, reason: auto ? 'Listed Arbiter USB ID and collection.' : 'No exact match.' };
    },
  },
  async probe(ctx) {
    const ch = findArbiterChannel(ctx.group);
    const fail = {
      status: 'fail' as const,
      identified: false,
      confidence: Evidence.HYPOTHESIS,
      steps: [],
      facts: {},
      summary: 'No valid Arbiter firmware reply.',
    };
    if (!ch) return fail;
    const model = ch.model.name;
    if (ctx.level !== 'handshake')
      return { ...fail, status: 'skipped', confidence: Evidence.INFERRED, summary: model };
    const t = await ctx.open(ch.iface);
    try {
      const firmware = await new ArbiterSession(t, ch.model).firmware();
      return {
        status: 'pass',
        identified: true,
        summary: model + ' ' + firmware,
        confidence: Evidence.OBSERVED,
        facts: { model, firmware },
        steps: [{ name: 'Firmware', status: 'pass', detail: firmware }],
      };
    } catch {
      return fail;
    } finally {
      await t.close().catch(() => undefined);
    }
  },
  async createDriver(group, opts) {
    const ch = findArbiterChannel(group);
    if (!ch) throw new ProtocolError('No Arbiter channel.');
    return new ArbiterDriver(
      group,
      ch.model,
      async () => new LoggingTransport(await group.openInterface(ch.iface), opts.log),
    );
  },
};
