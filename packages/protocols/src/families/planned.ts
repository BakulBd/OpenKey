import { Evidence } from '@openkey/core';
import type { HidDeviceGroup } from '@openkey/hid';
import type { CandidateMatch, PlannedAdapter } from '../registry.js';

/**
 * Planned adapters for ecosystems tracked outside current WebHID support.
 * Vial is already implemented inside `qmk-via` (tap dance, combos, key overrides, QMK settings,
 * encoders, LZMA definitions, and security unlock), so only genuinely pending protocols stay here.
 */

function result(
  applicable: boolean,
  score: number,
  reasons: string[],
  rejections: string[],
): CandidateMatch {
  return { applicable, score, reasons, rejections };
}

/** Keyboardio Kaleidoscope Focus serial protocol (Model 01 1209:2301, Model 100 3496:0006). */
export const kaleidoscopePlanned: PlannedAdapter = {
  id: 'kaleidoscope-focus',
  name: 'Keyboardio Kaleidoscope Focus (Web Serial)',
  family: 'kaleidoscope-focus',
  manifest: {
    version: '0.0.0',
    status: 'planned',
    transports: { input: ['usb'], configuration: [] },
    verification:
      'Descriptor/identity recognition only. Keyboardio boards configure over CDC-ACM serial (Focus protocol), tracked for a future Web Serial adapter.',
    safety: 'No packets are sent.',
    provenance: [
      {
        source: 'public-specification',
        reference: 'keyboardio/Kaleidoscope & keyboardio/Chrysalis (GPL-3.0; facts only)',
        status: Evidence.OBSERVED,
      },
    ],
    license: 'MIT',
    limitations: ['Descriptor signature only: names a possible family, never selects it.'],
    fixtures: [],
    verifiedIdentities: [],
  },
  blockers: ['Web Serial Focus text-command adapter not yet implemented; use Chrysalis meanwhile.'],
  signature(g: HidDeviceGroup) {
    const hit =
      (g.identity.vendorId === 0x1209 && g.identity.productId === 0x2301) ||
      (g.identity.vendorId === 0x3496 && g.identity.productId === 0x0006);
    return hit
      ? result(true, 20, ['Keyboardio Kaleidoscope USB ID (Model 01 / Model 100)'], [])
      : result(false, 0, [], ['not a Keyboardio Kaleidoscope USB ID']);
  },
};

export const PLANNED_ADAPTERS: readonly PlannedAdapter[] = [kaleidoscopePlanned];
