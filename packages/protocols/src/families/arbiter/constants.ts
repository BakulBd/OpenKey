export const ARBITER_PROTOCOL_ID = 'arbiter';
export const SOURCE = 'Arbiter Studio web configurator (arbiter-support.md)';
export const FRAME_BYTES = 64;
export const PAGE_BYTES = 58;

export const Op = {
  version: 2,
  distances: 0x41,
  saveDistances: 0x40,
  bindings: 0x5b,
  saveBindings: 0x5a,
  lighting: 25,
  saveLighting: 24,
} as const;

export const ALLOWED: readonly number[] = Object.freeze(Object.values(Op));

export const effects = [
  'Spectral cycle',
  'Static',
  'Side surf',
  'Breathing',
  'Snake',
  'Magnetic',
  'Rotate',
  'Middle surf',
  'Colour fountain',
  'Laser',
  'Cross surf',
  'Traffic',
  'Ripples',
  'Dance macabre',
  'Random fountain',
  'Love',
];
