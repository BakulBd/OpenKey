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
export type Bank = keyof typeof banks;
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

export function lighting(): EffectCatalog {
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
        color: false,
        colorful: false,
        direction: [],
        brightness: e.id !== 255,
        speed: ![0, 3, 255].includes(e.id),
      },
    })),
  };
}
