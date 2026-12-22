import type { FinderState } from './search.js';

/** Pill colour for a guide level or a catalogue status. */
export const LEVEL_CLASS: Record<FinderState, string> = {
  verified: 'cs-verified',
  adapter: 'cs-community',
  via: 'cs-experimental',
  depends: 'cs-research',
  'vendor-only': 'cs-unsupported',
  'nothing-to-configure': 'cs-planned',
  experimental: 'cs-experimental',
  community: 'cs-community',
  research: 'cs-research',
  unsupported: 'cs-unsupported',
};
