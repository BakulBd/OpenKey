import type { EffectCatalog, Rgb, RgbConfig } from '@openkey/core';
import { check, integer } from './constants.js';

const names = [
  'Custom',
  'Rainbow cycle',
  'Gradient',
  'Solid',
  'Breathing',
  'Disco',
  'Horizontal wave',
  'Vertical wave',
  'Spread',
  'Stars',
  'Spin',
  'Rise',
  'Rebound',
  'Key ripple',
  'Ripple',
  'Trail',
  'Key fireworks',
  'Beam',
  'Diagonal flow',
  'Rain',
  'Twinkle',
  'Fireworks',
  'Bounce',
];

export function catalog(): EffectCatalog {
  return {
    customEffect: 0,
    offEffect: 255,
    brightness: { min: 0, max: 100 },
    speed: { min: 0, max: 4 },
    effects: [...names, 'Off'].map((name, i) => {
      const color = i < names.length && ![0, 1, 5].includes(i);
      return {
        name,
        id: i === names.length ? 255 : i,
        controls: {
          color,
          colorful: color,
          direction: [],
          brightness: i < names.length,
          speed: i < names.length && ![0, 2, 3].includes(i),
        },
      };
    }),
  };
}

export const rgb = (b: Uint8Array, i: number) => ({ r: b[i]!, g: b[i + 1]!, b: b[i + 2]! });
export const channels = (c: Rgb) => [integer(c.r), integer(c.g), integer(c.b)];

export function lights(b: Uint8Array, change?: RgbConfig): RgbConfig {
  if (change) {
    const effect = catalog().effects.find((e) => e.id === change.effect);
    check(effect && typeof change.colorful === 'boolean');
    b[8] = effect.id;
    if (effect.controls.brightness) b[9] = integer(change.brightness, 100);
    if (effect.controls.speed) b[10] = 4 - integer(change.speed, 4);
    if (effect.controls.color) {
      if (!!b[12] !== change.colorful) b[12] = Number(change.colorful);
      b.set(channels(change.color), 14);
    }
  }
  // Direction names have no documented mapping. Leave byte 11 alone.
  return {
    effect: b[8]!,
    brightness: b[9]!,
    speed: 4 - b[10]!,
    colorful: !!b[12],
    direction: 'left',
    color: rgb(b, 14),
  };
}
