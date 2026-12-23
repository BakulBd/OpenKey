import type { Direction, EffectCatalog, EffectDescriptor } from '@openkey/core';
import { SONIX_FEATURE_EFFECTS } from '../sonix-feature/codecs/lighting.js';

/** Effect number that shows the per-key colours. */
export const PER_KEY_EFFECT = 128;
export const LIGHTS_OFF = 0;

const SIDEWAYS: Direction[] = ['right', 'left'];
const UPRIGHT: Direction[] = ['down', 'up'];
/** Which effects have a direction, and which one, from the online driver's lighting page. */
const DIRECTIONS: Record<number, Direction[]> = {
  10: UPRIGHT,
  11: SIDEWAYS,
  12: SIDEWAYS,
  16: SIDEWAYS,
  18: SIDEWAYS,
  23: SIDEWAYS,
  25: SIDEWAYS,
};

type Lacks = 'color' | 'colorful' | 'speed';
const extra = (id: number, name: string, lacks: Lacks[] = []): EffectDescriptor => ({
  id,
  name,
  controls: {
    color: !lacks.includes('color'),
    colorful: !lacks.includes('color') && !lacks.includes('colorful'),
    brightness: true,
    speed: !lacks.includes('speed'),
    direction: DIRECTIONS[id] ?? [],
  },
});

/** Effects 1–19 are the same in both AJAZZ firmware families; the rest exist only on some boards. */
const COMMON = SONIX_FEATURE_EFFECTS.map((e) => ({
  ...e,
  controls: { ...e.controls, direction: DIRECTIONS[e.id] ?? [] },
}));
const EXTRA = [
  extra(23, 'Pinwheel', ['color']),
  extra(24, 'Gathering colours'),
  extra(25, 'Neon trails'),
  extra(26, 'Tide'),
  extra(27, 'Circuit breathing'),
  extra(28, 'Static gradient', ['speed']),
  extra(29, 'Breathing, one colour', ['colorful']),
  extra(30, 'Living static', ['speed']),
  extra(31, 'Crossing colours'),
  extra(32, 'RGB breathing'),
  extra(33, 'Crossing colours 2'),
  extra(254, 'Heartbeat', ['colorful']),
];

export interface Aa55LightingFacts {
  brightness?: [number, number];
  speed?: [number, number];
  extraEffects?: number[];
  hiddenEffects?: number[];
}

/** The effects, ranges and per-key mode the web driver offers for a board. */
export function aa55Effects(board: Aa55LightingFacts | null): EffectCatalog {
  const hidden = new Set(board?.hiddenEffects ?? []);
  const added = new Set(board?.extraEffects ?? []);
  // A minimum of 0 means "not set" in the web driver, which then uses 1–5.
  const range = (r?: [number, number]) => ({ min: r?.[0] || 1, max: r?.[1] || 5 });
  return {
    effects: [...COMMON.filter((e) => !hidden.has(e.id)), ...EXTRA.filter((e) => added.has(e.id))],
    brightness: range(board?.brightness),
    speed: range(board?.speed),
    offEffect: LIGHTS_OFF,
    ...(hidden.has(PER_KEY_EFFECT) ? {} : { customEffect: PER_KEY_EFFECT }),
  };
}
