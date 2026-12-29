import { Evidence, ProtocolError } from '@openkey/core';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeOperation, ProtocolDefinition } from '../../registry.js';
import { PAGES, SOURCE, WUQUE_PROTOCOL_ID } from './constants.js';
import { channel, WUQUE_MODELS } from './models.js';
import { WuqueDriver } from './driver.js';
import { WuqueSession } from './session.js';

const verification = 'The research includes BABAO60 HE and AE64 hardware results.';
const operations: ProbeOperation[] = [];
for (const collection of ['FFB0:0001', 'FF80:0001']) {
  for (const payloadPrefix of ['01 01', '01 02', '01 03', '']) {
    operations.push({
      collection,
      payloadPrefix,
      reportId: 0,
      level: 'handshake',
      effect: 'none',
      op: payloadPrefix ? 'output' : 'input-read',
      evidence: Evidence.INFERRED,
      purpose: payloadPrefix ? 'Check board, revision or flags.' : 'Check the response.',
    });
  }
}

export const wuqueProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: WUQUE_PROTOCOL_ID,
  family: WUQUE_PROTOCOL_ID,
  name: 'Wuque Studio',
  priority: 50,
  supportedDevices: WUQUE_MODELS.map((m) => m.model).join(', '),
  supportedFirmware: 'Wuque 1.2.1.0 and AE64 application firmware',
  requiredUsagePages: PAGES,
  requiredReports: ['64-byte input and output, ID 0'],
  evidence: [SOURCE, verification],
  manifest: {
    version: '1.0.0',
    status: 'community',
    verification,
    license: 'MIT',
    transports: { input: ['usb'], configuration: ['usb'] },
    safety: 'Experimental changes require a separate readback.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    limitations: [
      'BABAO80 and ZOOM TIGA are read-only until their board numbers are known.',
      'Wuque uses mode zero from the capture. The written description conflicts.',
      'Wuque sliders need a reported switch range. Trigger mode stays unchanged.',
      'Brightness and speed are raw bytes. The effective bounds are unknown.',
      'AE64 polling changes are omitted because the save group is unclear.',
      'Macro events are read in device units. Lighting keeps the current effect.',
      'Trigger mode and advanced key timing units are undocumented.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations,
    autoConsent(group) {
      return { auto: !!channel(group), reason: 'Only listed Wuque USB interfaces qualify.' };
    },
  },
  match(group) {
    const found = channel(group);
    return found
      ? { applicable: true, score: 95, reasons: [found.model.model], rejections: [] }
      : { applicable: false, score: 0, reasons: [], rejections: ['No matching Wuque interface.'] };
  },
  async probe(ctx) {
    const found = channel(ctx.group);
    const empty = { confidence: Evidence.HYPOTHESIS, facts: {}, steps: [], identified: false };
    if (!found) return { ...empty, status: 'fail', summary: 'Unknown interface.' };
    if (ctx.level !== 'handshake')
      return { ...empty, status: 'skipped', summary: 'No reports sent.' };
    try {
      // Board information contains private bytes. Keep it out of the shared log.
      const t = await ctx.group.openInterface(found.iface);
      try {
        await new WuqueSession(t, undefined, found.model).identify();
        const model = found.model.model;
        return {
          status: 'pass',
          identified: true,
          confidence: Evidence.OBSERVED,
          summary: model,
          facts: { model },
          steps: [{ name: 'Wuque', status: 'pass', detail: 'Magnetic USB keyboard' }],
        };
      } finally {
        await t.close();
      }
    } catch {
      return { ...empty, status: 'fail', summary: 'No matching Wuque response.' };
    }
  },
  async createDriver(group, opts) {
    const found = channel(group);
    if (!found) throw new ProtocolError('Unknown Wuque interface.');
    return new WuqueDriver(group, found.iface, found.model, opts);
  },
};
