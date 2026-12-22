import { Evidence } from '@openkey/core';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProtocolDefinition } from '../../registry.js';
import { KALEIDOSCOPE_PROTOCOL_ID } from './driver.js';

export const kaleidoscopeProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: KALEIDOSCOPE_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from the public Focus documentation and firmware source facts, simulator-tested, not run on hardware by OpenKey.',
    safety:
      'Only keymap.custom accepts writes. OpenKey reads the entire map before and after each change and refuses bootloader ports.',
    provenance: [
      {
        source: 'public-specification',
        reference: 'Keyboardio Focus documentation, Kaleidoscope and Dygma firmware facts',
        status: Evidence.OBSERVED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Requires Web Serial and firmware with Focus custom keymaps.',
      'Only custom layers are editable. Macros and lighting require Chrysalis or Bazecor.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Kaleidoscope Focus (USB serial)',
  family: KALEIDOSCOPE_PROTOCOL_ID,
  priority: 10,
  supportedDevices: 'Keyboardio Model 01, Model 100, Atreus and Dygma Raise, Raise 2, Defy',
  supportedFirmware: 'Kaleidoscope Focus',
  requiredUsagePages: [],
  requiredReports: [],
  evidence: ['Focus documentation'],
  probePlan: {
    operations: [],
    autoConsent: () => ({ auto: false, reason: 'Focus requires USB serial.' }),
  },
  match: () => ({
    applicable: false,
    score: 0,
    reasons: [],
    rejections: ['Focus requires USB serial.'],
  }),
  probe: async () => ({
    status: 'skipped',
    confidence: Evidence.UNKNOWN,
    summary: 'Focus requires USB serial.',
    steps: [],
    facts: {},
  }),
  createDriver() {
    throw new Error('Open a serial channel and construct KaleidoscopeDriver.');
  },
};
