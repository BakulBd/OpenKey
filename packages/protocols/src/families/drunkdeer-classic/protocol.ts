import { Evidence, ProtocolError } from '@openkey/core';
import type { DeviceIdentity } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { CLASSIC_MODELS, CLASSIC_USB, SHARED_USB, loadBoard } from './boards.js';
import { REPORT_BYTES, REPORT_ID } from './codec.js';
import { CLASSIC_PROTOCOL_ID, DrunkDeerClassicDriver } from './driver.js';
import { ClassicSession } from './session.js';

const SOURCE = 'DrunkDeer’s own web app (drunkdeer-antler.com), first series; facts only';

const isClassic = ({ vendorId, productId, productName }: DeviceIdentity): boolean =>
  CLASSIC_USB.some(([v, p]) => v === vendorId && p === productId) ||
  (vendorId === SHARED_USB[0] &&
    productId === SHARED_USB[1] &&
    /drunk\s*deer/i.test(productName ?? ''));

export function findClassicChannel(group: HidDeviceGroup): HidInterfaceInfo | undefined {
  const full = (reports: readonly { reportId: number; size: number }[]) =>
    reports.some((r) => r.reportId === REPORT_ID && r.size === REPORT_BYTES);
  return group.interfaces.find((iface) =>
    iface.collections.some(
      (c) =>
        c.usagePage === 0xff00 &&
        c.usage === 0 &&
        (iface.sizesKnown === false || (full(c.outputReports) && full(c.inputReports))),
    ),
  );
}

export const drunkDeerClassicProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: CLASSIC_PROTOCOL_ID,
  name: 'DrunkDeer, first series',
  family: CLASSIC_PROTOCOL_ID,
  priority: 50,
  supportedDevices: [
    ...new Set(Object.values(CLASSIC_MODELS).map((m) => `DrunkDeer ${m.name}`)),
  ].join(', '),
  supportedFirmware: 'All; older firmware has bigger steps and no colours for single keys',
  requiredUsagePages: [0xff00],
  requiredReports: ['output + input report 4 (63 B)'],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Written from the maker’s own web app. Tested with a simulated keyboard, not yet on a real one by OpenKey.',
    safety:
      'Only the commands the maker’s app uses for settings are sent. The commands that reset the keyboard or delete profiles are never sent, and no key can be given the reset function.',
    provenance: [{ source: 'official-driver', reference: SOURCE, status: Evidence.INFERRED }],
    license: 'MIT',
    limitations: [
      'The keyboard cannot report its keys and lighting; OpenKey shows what it last wrote.',
      'Rapid Trigger is one switch for the whole keyboard.',
      'Key pairs work on the A75 Ultra, A75 Master and X60; the older boards use another way that OpenKey does not write.',
      'There are no macros in these keyboards.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'vendor page FF00, usage 0',
        reportId: REPORT_ID,
        payloadPrefix: 'A0 02 00',
        purpose: 'Ask for model, firmware version and switches; read-only.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'vendor page FF00, usage 0',
        reportId: REPORT_ID,
        payloadPrefix: '',
        purpose: 'Read the answer (A0 02 00 …).',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent: (group) =>
      isClassic(group.identity)
        ? { auto: true, reason: 'listed DrunkDeer keyboard' }
        : { auto: false, reason: 'not a listed DrunkDeer keyboard' },
  },
  match(group) {
    const known = isClassic(group.identity);
    const ok = known && !!findClassicChannel(group);
    return {
      applicable: ok,
      score: ok ? 92 : 0,
      reasons: ok ? ['USB number and settings channel of DrunkDeer’s first series'] : [],
      rejections: ok
        ? []
        : [
            known
              ? 'no settings channel (page FF00, report 4 with 63 bytes)'
              : 'not a USB number of DrunkDeer’s first series',
          ],
    };
  },
  async probe(ctx) {
    const base = { steps: [], facts: {} };
    const ch = isClassic(ctx.group.identity) ? findClassicChannel(ctx.group) : undefined;
    if (!ch)
      return {
        ...base,
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'No DrunkDeer channel',
      };
    if (ctx.level !== 'handshake')
      return {
        ...base,
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'USB number and channel of a DrunkDeer keyboard; nothing was sent.',
      };
    const t = await ctx.open(ch);
    const name = 'Model and firmware (A0 02)';
    try {
      const id = await new ClassicSession(t, 800).identify();
      const model = CLASSIC_MODELS[id.model];
      if (!model)
        return {
          status: 'fail',
          confidence: Evidence.OBSERVED,
          summary: `The keyboard names a model OpenKey does not know: ${id.model}.`,
          steps: [{ name, status: 'fail', detail: `model ${id.model}` }],
          facts: { modelNumber: id.model },
        };
      return {
        status: 'pass',
        confidence: Evidence.OBSERVED,
        summary: `Identified DrunkDeer ${model.name} (firmware ${id.firmware}).`,
        steps: [{ name, status: 'pass', detail: `model ${id.model}, firmware ${id.firmware}` }],
        facts: { model: `DrunkDeer ${model.name}`, firmware: String(id.firmware) },
        identified: true,
      };
    } catch (e) {
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'The keyboard did not answer like a DrunkDeer.',
        steps: [{ name, status: 'fail', detail: e instanceof Error ? e.message : String(e) }],
        facts: {},
      };
    } finally {
      await t.close().catch(() => undefined);
    }
  },
  async createDriver(group, opts) {
    const ch = findClassicChannel(group);
    if (!ch) throw new ProtocolError('Not a supported DrunkDeer keyboard.');
    const open = async (iface: HidInterfaceInfo) =>
      new LoggingTransport(await group.openInterface(iface), opts.log);
    const t = await open(ch);
    const identity = await new ClassicSession(t)
      .identify()
      .finally(() => t.close().catch(() => undefined));
    const model = CLASSIC_MODELS[identity.model];
    if (!model) throw new ProtocolError(`Unknown DrunkDeer model ${identity.model}.`);
    return new DrunkDeerClassicDriver(group, ch, model, await loadBoard(model), identity, {
      store: opts.store,
      open,
    });
  },
};
