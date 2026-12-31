import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidCollection, HidDeviceGroupInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { NIZ_PAGE, NIZ_PROTOCOL_ID, NIZ_SOURCE, NIZ_VENDOR } from './constants.js';
import { NizDriver } from './driver.js';
import { NIZ_MODELS } from './models.js';
import { NizSession } from './session.js';

function tree(c: HidCollection): HidCollection[] {
  return [c, ...(c.children ?? []).flatMap(tree)];
}

function locate(group: HidDeviceGroupInfo) {
  const { vendorId, productId } = group.identity;
  if (vendorId !== NIZ_VENDOR || group.transportHint === 'bluetooth') return;
  const model = NIZ_MODELS.find((m) => m.products.includes(productId));
  if (!model) return;
  const iface = group.interfaces.find((i) =>
    i.collections.some((c) => {
      if (c.usagePage !== NIZ_PAGE || c.usage !== 1) return false;
      const all = tree(c);
      return (['inputReports', 'outputReports'] as const).every((kind) =>
        all.some((node) => node[kind].some((r) => !r.reportId && r.size === 64)),
      );
    }),
  );
  if (iface) return { model, iface };
}

export const nizProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: NIZ_PROTOCOL_ID,
  family: NIZ_PROTOCOL_ID,
  name: 'NiZ EC',
  priority: 50,
  supportedDevices: NIZ_MODELS.map((m) => 'NiZ ' + m.model).join(', '),
  supportedFirmware: 'Original EC variants with matching model replies',
  requiredUsagePages: [NIZ_PAGE],
  requiredReports: ['64-byte input and output, ID 0'],
  evidence: [NIZ_SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'experimental',
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Simulator only. Hardware validation pending.',
    provenance: [
      { source: 'public-reverse-engineering', reference: NIZ_SOURCE, status: Evidence.INFERRED },
    ],
    safety: 'Reads and checks complete tables before and after changes.',
    limitations: [
      'Extra groups are preserved.',
      'Macros occupy keys. Only counted taps are editable.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  match(group) {
    const hit = locate(group);
    return {
      applicable: !!hit,
      score: hit ? 95 : 0,
      reasons: hit ? ['NiZ ' + hit.model.model + ' configuration interface'] : [],
      rejections: hit ? [] : ['Missing NiZ USB ID or configuration interface'],
    };
  },
  probePlan: {
    operations: (['output', 'input-read'] as const).map((op) => ({
      op,
      level: 'handshake',
      collection: '008C:0001',
      reportId: 0,
      payloadPrefix: '00 F9',
      purpose: 'Check the NiZ model string.',
      effect: 'none',
      evidence: Evidence.INFERRED,
    })),
    autoConsent: (group) => ({ auto: !!locate(group), reason: 'Requires NiZ USB ID and reports' }),
  },
  async probe(ctx) {
    const hit = locate(ctx.group);
    if (hit && ctx.level !== 'handshake')
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'NiZ candidate',
        facts: {},
        steps: [],
      };
    if (hit) {
      const io = await ctx.open(hit.iface);
      try {
        const { version } = await new NizSession(io, hit.model).identify();
        return {
          status: 'pass',
          identified: true,
          confidence: Evidence.OBSERVED,
          summary: 'NiZ ' + hit.model.model,
          facts: { version },
          steps: [{ name: 'NiZ model', status: 'pass', detail: version }],
        };
      } catch {
        // A matching descriptor alone cannot confirm the model.
      } finally {
        await io.close();
      }
    }
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No matching NiZ reply',
      facts: {},
      steps: [],
    };
  },
  async createDriver(group, opts) {
    const hit = locate(group);
    if (!hit) throw new ProtocolError('Missing NiZ interface.');
    return new NizDriver(
      group,
      hit.model,
      async () => new LoggingTransport(await group.openInterface(hit.iface), opts.log),
      opts.sleep,
    );
  },
};
