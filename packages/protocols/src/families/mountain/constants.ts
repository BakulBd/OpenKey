import type { EffectDescriptor } from '@openkey/core';

export const MOUNTAIN_PROTOCOL_ID = 'mountain-everest';
export const MOUNTAIN_VID = 0x3282;
export const MOUNTAIN_REPORT_BYTES = 64;
export const MOUNTAIN_EVEREST_MAX_LEDS = 126;
export const MOUNTAIN_60_MAGIC = [0x46, 0x23, 0xea] as const;

export interface MountainModel {
  productId: number;
  model: string;
  generation: 'everest' | 'everest60';
  usagePage: number;
  usage: number;
  size: 'full' | '60';
}

export const MOUNTAIN_MODELS: readonly MountainModel[] = [
  {
    productId: 0x0001,
    model: 'Everest Core / Max',
    generation: 'everest',
    usagePage: 0xff00,
    usage: 0x01,
    size: 'full',
  },
  {
    productId: 0x0005,
    model: 'Everest 60 (ANSI)',
    generation: 'everest60',
    usagePage: 0xffff,
    usage: 0x01,
    size: '60',
  },
  {
    productId: 0x0006,
    model: 'Everest 60 (ISO)',
    generation: 'everest60',
    usagePage: 0xffff,
    usage: 0x01,
    size: '60',
  },
];

export function mountainModel(productId: number): MountainModel | undefined {
  return MOUNTAIN_MODELS.find((m) => m.productId === productId);
}

export const MountainEffectId = {
  STATIC: 0,
  WAVE: 1,
  TORNADO: 2,
  BREATHING: 3,
  REACTIVE: 4,
  MATRIX: 5,
  CUSTOM: 6,
  OFF: 8,
} as const;

export const MOUNTAIN_EFFECTS: readonly EffectDescriptor[] = [
  {
    id: MountainEffectId.STATIC,
    name: 'Static',
    controls: { color: true, colorful: false, brightness: true, speed: false, direction: [] },
  },
  {
    id: MountainEffectId.WAVE,
    name: 'Color Wave',
    controls: {
      color: true,
      color2: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: ['right', 'left', 'up', 'down'],
    },
  },
  {
    id: MountainEffectId.TORNADO,
    name: 'Tornado',
    controls: {
      color: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: ['clockwise', 'anticlockwise'],
    },
  },
  {
    id: MountainEffectId.BREATHING,
    name: 'Breathing',
    controls: {
      color: true,
      color2: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: [],
    },
  },
  {
    id: MountainEffectId.REACTIVE,
    name: 'Reactive',
    controls: {
      color: true,
      color2: true,
      colorful: false,
      brightness: true,
      speed: true,
      direction: [],
    },
  },
  {
    id: MountainEffectId.MATRIX,
    name: 'Matrix',
    controls: {
      color: true,
      color2: true,
      colorful: false,
      brightness: true,
      speed: true,
      direction: [],
    },
  },
  {
    id: MountainEffectId.CUSTOM,
    name: 'Custom (Per-key RGB)',
    controls: { color: false, colorful: false, brightness: true, speed: false, direction: [] },
  },
  {
    id: MountainEffectId.OFF,
    name: 'Off',
    controls: { color: false, colorful: false, brightness: false, speed: false, direction: [] },
  },
];

export const MOUNTAIN_DIR_CODES: Readonly<Record<string, number>> = {
  right: 0x00,
  down: 0x02,
  left: 0x04,
  up: 0x06,
  clockwise: 0x09,
  anticlockwise: 0x0a,
};
