import type { PhysicalKey } from '@openkey/core';

export type CapTone = 'alpha' | 'mod' | 'esc';

/**
 * Which cap of a two-tone keyset a key gets: letters, digits and F1–F4/F9–F12 are light, everything
 * around them is a grey modifier, Esc is the accent. Boards that report no key names go by width.
 */
export function capTone(k: Pick<PhysicalKey, 'usage' | 'label' | 'w' | 'h'>): CapTone {
  const u = k.usage;
  if (u === 0x29 || k.label === 'Esc') return 'esc';
  if (!u) return k.label.length > 1 || k.w !== 1 || k.h !== 1 ? 'mod' : 'alpha';
  const typed = (u >= 0x04 && u <= 0x27) || (u >= 0x2c && u <= 0x38 && u !== 0x31);
  const pad = u >= 0x59 && u <= 0x63;
  const fRow = (u >= 0x3a && u <= 0x3d) || (u >= 0x42 && u <= 0x45);
  return typed || pad || fRow ? 'alpha' : 'mod';
}
