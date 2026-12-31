import { Evidence, ProtocolError } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { BEQUIET_PROTOCOL_ID, SOURCE, VERSION } from './constants.js';
import { BeQuietDriver } from './driver.js';
import { LIGHT_MOUNT, findBeQuietChannel } from './models.js';
import { BeQuietSession } from './session.js';

export const beQuietProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: BEQUIET_PROTOCOL_ID,
  family: BEQUIET_PROTOCOL_ID,
  name: 'be quiet! lighting',
  priority: 50,
  supportedDevices: LIGHT_MOUNT.productName,
  supportedFirmware: VERSION,
  requiredUsagePages: [0xff00, 0x59],
  requiredReports: ['FF00:0001 input and output 0 (64 B)', 'LampArray 0059:0001'],
  evidence: [SOURCE],
  manifest: {
    version: '1.0.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification: 'Based on community captures. OpenKey hardware checks are pending.',
    safety:
      'Checks the version and lighting mode. Sends lighting only: a stored solid colour, or temporary colours for single lights.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: ['Select ISO French or ANSI US manually.', 'Colours cannot be read back.'],
    fixtures: [],
    verifiedIdentities: [],
  },
  match(group) {
    return findBeQuietChannel(group)
      ? {
          applicable: true,
          score: 95,
          reasons: ['373F:0002 and both lighting interfaces'],
          rejections: [],
        }
      : {
          applicable: false,
          score: 0,
          reasons: [],
          rejections: ['Missing Light Mount identity or interfaces'],
        };
  },
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF00:0001',
        reportId: 0,
        payloadPrefix: '06 00 00 00',
        purpose: 'Request the version (03 01).',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF00:0001',
        reportId: 0,
        payloadPrefix: '',
        purpose: 'Check the version reply.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent(group) {
      return { auto: !!findBeQuietChannel(group), reason: 'Requires both Light Mount interfaces.' };
    },
  },
  async probe(ctx) {
    const channel = findBeQuietChannel(ctx.group);
    const fail = {
      status: 'fail' as const,
      confidence: Evidence.HYPOTHESIS,
      summary: 'Light Mount identity could not be confirmed.',
      steps: [],
      facts: {},
    };
    if (!channel) return fail;
    if (ctx.level !== 'handshake')
      return { ...fail, status: 'skipped', summary: 'Version check requires a handshake.' };
    const t = await ctx.open(channel);
    try {
      await new BeQuietSession(t).identify();
      return {
        status: 'pass',
        confidence: Evidence.OBSERVED,
        identified: true,
        summary: LIGHT_MOUNT.productName,
        steps: [{ name: 'Version', status: 'pass', detail: VERSION }],
        facts: { model: LIGHT_MOUNT.productName, firmware: VERSION },
      };
    } catch {
      return fail;
    } finally {
      await t.close();
    }
  },
  async createDriver(group, opts) {
    const channel = findBeQuietChannel(group);
    if (!channel) throw new ProtocolError('Missing Light Mount interfaces.');
    return new BeQuietDriver(
      group.identity,
      async () => new LoggingTransport(await group.openInterface(channel), opts.log),
      opts.sleep,
    );
  },
};
