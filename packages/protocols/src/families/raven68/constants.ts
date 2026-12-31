import type { EffectCatalog } from '@openkey/core';

export const OPEN = 1;
export const CLOSE = 2;
export const STRIDE = 512;
export const MATRIX = 384;
export const POSITIONS = MATRIX / 3;
export const CHUNK = 56;
export const SOURCE =
  'italobeckman/openraven (facts only): USB captures of a Raven68 HE, writes read back by its author';

// Commands are selected by bank. A missing write opcode makes a bank read-only.
export const banks = {
  firmware: [3, null, 35],
  settings: [5, 6, 32],
  factory: [7, null, MATRIX],
  keys: [8, 9, MATRIX],
  colors: [10, 11, MATRIX],
  macros: [12, 13, 2048],
  travel: [0xa0, 0xa1, 1024],
  dynamic: [0xa2, 0xa3, 1008],
  pairs: [0xa4, 0xa5, 256],
  toggle: [0xa6, 0xa7, 128],
} as const;
export type Bank = keyof typeof banks | 'identity';
export const HE_SOURCE =
  'OpenHelity HE30 (MIT). Zuoya FD50 tested by the source. EPOMAKER FB27, FB4C and GT60 FB79 untested.';
export const rates = [8000, 4000, 2000, 1000];
const names = [
  'Per-key',
  'Spectrum',
  'Staircase',
  'Static',
  'Breathing',
  'Hundred flowers',
  'Wave',
  'Vertical wave',
  'Fountain',
  'Galaxy',
  'Rotation',
  'Tide',
  'Sea wave',
  'Ripple',
  'Constant ripple',
  'Single point',
  'Grid',
  'Piano',
  'Flowing light',
  'Falling rain',
  'Starlight',
  'Fireworks',
  'Wave band',
];

export function lighting(rgb = false): EffectCatalog {
  const effects = names.map((name, id) => ({ name, id }));
  effects.push({ name: 'Music rhythm', id: 128 }, { name: 'Off', id: 255 });
  return {
    customEffect: 0,
    offEffect: 255,
    brightness: { min: 0, max: 100 },
    speed: { min: 0, max: 4 },
    effects: effects.map((e) => ({
      ...e,
      controls: {
        color: rgb && e.id > 0 && e.id <= 22,
        colorful: rgb && e.id > 0 && e.id <= 22,
        direction: [],
        brightness: e.id !== 255,
        speed: ![0, 3, 255].includes(e.id),
      },
    })),
  };
}

export const ravenMemory = {
  banks,
  profiles: 1,
  factoryLayers: 2,
  records: 42,
  macros: 10,
  rates,
  rateBase: 1,
  effects: () => lighting(),
  travel: { full: 4, min: 0.1, max: 2.86, step: 0.02, rtMax: 2 },
};

export const heMemory = {
  banks: {
    ...banks,
    firmware: [3, null, 32],
    identity: [4, null, 32],
    factory: [7, null, 512],
    settings: [5, 6, 64],
    dynamic: [0xa2, 0xa3, 1024],
  } as const,
  profiles: 3,
  factoryLayers: 1,
  records: 32,
  macros: 32,
  rates,
  rateBase: 0,
  effects: () => lighting(true),
  // Match the editor ceiling. The maker gives no separate RT bounds.
  travel: { full: 3.8, min: 0.02, max: 2.86, step: 0.02, rtMax: 2.86 },
};

export type Memory = typeof ravenMemory | typeof heMemory;

export function region(memory: Memory, bank: Bank) {
  const entry = Object.hasOwn(memory.banks, bank)
    ? (memory.banks as Partial<Record<Bank, readonly [number, number | null, number]>>)[bank]
    : undefined;
  if (!entry) return;
  const [get, set, size] = entry;
  const layers = bank === 'keys' ? 4 : bank === 'factory' ? memory.factoryLayers : 1;
  const profiles =
    bank === 'identity' || bank === 'firmware' || bank === 'factory' ? 1 : memory.profiles;
  const stride = layers > 1 || (bank === 'colors' && profiles > 1) ? STRIDE * layers : size;
  return { get, set, size, layers, profiles, stride };
}
