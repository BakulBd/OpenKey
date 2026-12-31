import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeResult, ProtocolDefinition } from '../../registry.js';
import { NZXT_FUNCTION_PROTOCOL_ID, OUTPUT, SOURCE, VENDOR } from './constants.js';
import { NzxtFunctionDriver } from './driver.js';
import { NZXT_FUNCTION_MODELS } from './models.js';

function identify(group: HidDeviceGroupInfo) {
  const { vendorId, productId } = group.identity;
  const model = NZXT_FUNCTION_MODELS.find((m) => m.productId === productId);
  if (vendorId !== VENDOR || !model) return;
  // WebHID omits interface numbers. Require a unique matching output in that case too.
  const channels = group.interfaces.filter(
    (i) =>
      (i.interfaceNumber === undefined || i.interfaceNumber === 1) &&
      i.sizesKnown !== false &&
      i.collections.some((c) =>
        c.outputReports.some((r) => r.reportId === OUTPUT && r.size === 64),
      ),
  );
  if (channels.length === 1) return { model, iface: channels[0]! };
}

const channel = 'Interface 1, output report 0x43 (64 bytes)';
export const nzxtFunctionProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: NZXT_FUNCTION_PROTOCOL_ID,
  family: NZXT_FUNCTION_PROTOCOL_ID,
  name: 'NZXT Function',
  priority: 42,
  supportedDevices: NZXT_FUNCTION_MODELS.map(
    (m) => `${m.model} (1E71:${m.productId.toString(16)})`,
  ).join(', '),
  supportedFirmware: 'Stock firmware with zone lighting',
  requiredUsagePages: [],
  requiredReports: [channel],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Based on community lighting plugins. Hardware verification is pending.',
    safety: 'Only lighting writes are available. Detection sends nothing.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: [
      'Only groups of keys can be coloured together.',
      'The keyboard cannot report colours. OpenKey shows what it last sent.',
      'There is no documented command to restore onboard lighting.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: [],
    identifiedBy: 'vendor-model-list',
    autoConsent: (group) => ({ auto: !!identify(group), reason: 'USB descriptors only' }),
  },
  match(group) {
    const found = identify(group);
    return found
      ? { applicable: true, score: 60, reasons: [found.model.model, channel], rejections: [] }
      : {
          applicable: false,
          score: 0,
          reasons: [],
          rejections: ['Unknown device or output interface'],
        };
  },
  async probe({ group }): Promise<ProbeResult> {
    const found = identify(group);
    const summary = found?.model.model ?? 'No matching NZXT Function interface';
    const status = found ? 'pass' : 'fail';
    return {
      status,
      summary,
      identified: !!found,
      confidence: found ? Evidence.INFERRED : Evidence.UNKNOWN,
      steps: [{ name: 'USB descriptors', status, detail: summary }],
      facts: found ? { model: summary } : {},
    };
  },
  async createDriver(group, opts) {
    const found = identify(group);
    if (!found) throw new ProtocolError('No matching NZXT Function interface.');
    return new NzxtFunctionDriver(group, found.iface, found.model, {
      store: opts.store,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
    });
  },
};
