import { Evidence, ProtocolError } from '@openkey/core';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { ANNEPRO2_PROTOCOL_ID, INTERFACE, MODEL, PAYLOAD_BYTES, SOURCE } from './constants.js';
import { AnnePro2Driver } from './driver.js';
import { ANNEPRO2_MODELS } from './models.js';

export function findAnnePro2Channel(group: HidDeviceGroupInfo) {
  const { vendorId, productId } = group.identity;
  if (!ANNEPRO2_MODELS.some((m) => m.vendorId === vendorId && m.productId === productId))
    return undefined;
  const matches = group.interfaces.filter(
    (i) =>
      i.interfaceNumber === INTERFACE &&
      (i.sizesKnown === false ||
        i.collections.some((c) =>
          c.outputReports.some((r) => r.reportId === 0 && r.size >= PAYLOAD_BYTES),
        )),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export const annePro2Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: ANNEPRO2_PROTOCOL_ID,
  family: ANNEPRO2_PROTOCOL_ID,
  name: MODEL,
  priority: 50,
  supportedDevices: MODEL,
  supportedFirmware: 'Stock Obins firmware',
  requiredUsagePages: [],
  requiredReports: ['USB interface 1, output report 0 (63-byte payload)'],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Based on public protocol research. Hardware verification is pending.',
    safety: 'Detection sends nothing. Only temporary lighting frames are sent.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: [
      'The keyboard cannot report colours.',
      'The host must report the USB interface number.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: [],
    identifiedBy: 'vendor-model-list',
    autoConsent: (group) => ({
      auto: !!findAnnePro2Channel(group),
      reason: 'Detection uses USB descriptors only.',
    }),
  },
  match(group) {
    const ok = !!findAnnePro2Channel(group);
    return {
      applicable: ok,
      score: ok ? 95 : 0,
      reasons: ok ? [MODEL, 'Lighting output on USB interface 1'] : [],
      rejections: ok ? [] : ['Missing Anne Pro 2 USB identity or lighting interface'],
    };
  },
  async probe({ group }) {
    const ok = !!findAnnePro2Channel(group);
    return {
      status: ok ? 'pass' : 'fail',
      identified: ok,
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok ? 'Anne Pro 2 USB identity and interface match.' : 'No Anne Pro 2 interface.',
      steps: [],
      facts: ok ? { model: MODEL } : {},
    };
  },
  async createDriver(group, opts) {
    const iface = findAnnePro2Channel(group);
    if (!iface) throw new ProtocolError('Missing Anne Pro 2 lighting interface.');
    return new AnnePro2Driver(group, iface, opts);
  },
};
