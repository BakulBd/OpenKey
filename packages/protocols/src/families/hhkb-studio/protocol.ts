import { Evidence, ProtocolError, TimeoutError } from '@openkey/core';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeOperation, ProtocolDefinition } from '../../registry.js';
import { HHKB_STUDIO_PROTOCOL_ID, PAGE, SOURCE } from './constants.js';
import { HhkbStudioDriver } from './driver.js';
import { studioChannel } from './models.js';
import { StudioSession } from './session.js';

const query: ProbeOperation = {
  level: 'handshake',
  op: 'output',
  collection: 'FF60:0061',
  reportId: 0,
  payloadPrefix: '02 10 05 02 00',
  purpose: 'Read the Studio model number.',
  effect: 'none',
  evidence: Evidence.OBSERVED,
};

export const hhkbStudioProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: HHKB_STUDIO_PROTOCOL_ID,
  family: HHKB_STUDIO_PROTOCOL_ID,
  name: 'PFU HHKB Studio',
  priority: 90,
  supportedDevices: 'HHKB Studio US and Japanese',
  supportedFirmware: 'Stock Studio firmware',
  requiredUsagePages: [PAGE],
  requiredReports: ['32-byte input and output without report IDs'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    license: 'MIT',
    transports: { input: ['usb', 'bluetooth'], configuration: ['usb'] },
    verification: 'Simulator coverage only. Hardware verification is pending.',
    safety: 'Only the US map is editable. Changes are read back before restoring the profile.',
    provenance: [
      {
        source: 'official-driver',
        reference: 'PFU Studio Keymap Tool 1.1.2',
        status: Evidence.OBSERVED,
      },
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    limitations: [
      'Japanese keyboards support identification only.',
      'After a timeout, check the active profile and reconnect.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  match(group) {
    const channel = studioChannel(group);
    return channel
      ? { applicable: true, score: 98, reasons: [channel.model.name], rejections: [] }
      : { applicable: false, score: 0, reasons: [], rejections: ['No Studio settings interface'] };
  },
  probePlan: {
    operations: [
      query,
      { ...query, op: 'input-read', payloadPrefix: '', purpose: 'Check the model number.' },
    ],
    autoConsent(group) {
      const channel = studioChannel(group);
      return { auto: !!channel, reason: channel?.model.name ?? 'Unknown device or interface' };
    },
  },
  async probe(ctx) {
    const channel = studioChannel(ctx.group);
    const failure = {
      status: 'fail' as const,
      confidence: Evidence.HYPOTHESIS,
      summary: 'No matching Studio model reply.',
      steps: [],
      facts: {},
    };
    if (!channel) return failure;
    if (ctx.level !== 'handshake')
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: channel.model.name,
        steps: [],
        facts: {},
      };
    const s = new StudioSession(await ctx.open(channel.iface));
    try {
      const type = await s.identify(channel.model);
      return {
        status: 'pass',
        identified: true,
        confidence: Evidence.OBSERVED,
        summary: channel.model.name,
        facts: { type },
        steps: [{ name: 'Studio model', status: 'pass', detail: type }],
      };
    } catch (error) {
      if (!(error instanceof TimeoutError || error instanceof ProtocolError)) throw error;
      return {
        ...failure,
        steps: [{ name: 'Studio model', status: 'fail', detail: error.message }],
      };
    }
  },
  async createDriver(group, opts) {
    return new HhkbStudioDriver(group, opts);
  },
};
