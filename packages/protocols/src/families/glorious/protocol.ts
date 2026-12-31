import { Evidence, ProtocolError } from '@openkey/core';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { identify } from './codec.js';
import { GLORIOUS_PROTOCOL_ID, LIMIT, SOURCE } from './constants.js';
import { GloriousDriver } from './driver.js';
import { GloriousSession } from './session.js';

const mismatch = 'No matching Glorious USB model and settings report.';

export const gloriousProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: GLORIOUS_PROTOCOL_ID,
  family: GLORIOUS_PROTOCOL_ID,
  name: 'Glorious CORE',
  priority: 80,
  supportedDevices: 'GMMK Pro, 2, Numpad, 3, 3 Pro, GMBK and Eternal',
  supportedFirmware: 'Stock Glorious CORE',
  requiredUsagePages: [0xff01, 0xff60],
  requiredReports: ['FF01:01 feature 7 (63–1023 bytes)', 'FF60:61 output 9 (63 bytes)'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'experimental',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Based on published USB data. No hardware verification.',
    safety: 'Detection sends nothing. Settings are sent without acknowledgement.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: [LIMIT],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: [],
    identifiedBy: 'vendor-model-list',
    autoConsent: (group) => ({ auto: !!identify(group), reason: 'USB descriptors only' }),
  },
  match(group) {
    const match = identify(group);
    return match
      ? { applicable: true, score: 95, reasons: [match.board.name], rejections: [] }
      : { applicable: false, score: 0, reasons: [], rejections: [mismatch] };
  },
  async probe({ group }) {
    const match = identify(group);
    return {
      status: match ? 'pass' : 'fail',
      identified: !!match,
      confidence: match ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: match?.board.name ?? mismatch,
      facts: match ? { model: match.board.name } : {},
      steps: [],
    };
  },
  async createDriver(group, opts) {
    const match = identify(group);
    if (!match) throw new ProtocolError(mismatch);
    const session = new GloriousSession(group, match.board, opts.sleep, opts.cmdDelayMs);
    return new GloriousDriver(session, opts.store);
  },
};
