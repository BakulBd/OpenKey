import type { EffectCatalog, Rgb, RgbConfig } from '@openkey/core';
import { check, integer } from './constants.js';

export const effects = [2, 1, 3, 9, 4, 0, 14, 15, 6, 7, 11, 12, 16, 8];
const off = -1; // Editor only. Power has a separate byte.
export const selectors: Record<number, number[]> = {
  2: [0, 1, 2, 3, 4, 5],
  4: [6, 7],
  7: [4, 5],
  12: [2, 3],
  15: [6, 7],
};

export function catalog(r: Uint8Array): EffectCatalog {
  const body = r.slice(5, 5 + r[4]!);
  check(body.at(-4) === 165 && body.at(-3) === 90);
  const ids = [...body.slice(0, -4)].filter((id) => effects.includes(id));
  check(ids.length && new Set(ids).size === ids.length);
  return {
    brightness: { min: 0, max: body.at(-1)! },
    speed: { min: 0, max: body.at(-2)! },
    offEffect: off,
    effects: [off, ...ids].map((id) => ({
      id,
      name: id === off ? 'Off' : id === 0 ? 'Static' : id === 2 ? 'Wave' : 'Effect ' + id,
      controls: {
        color: id >= 0,
        color2: id > 0,
        colorful: id > 0,
        brightness: id >= 0,
        speed: id > 0 && id !== 12,
        direction: id === 2 ? ['right', 'left'] : [],
      },
    })),
  };
}

export function rgb(b: Uint8Array): RgbConfig {
  const color = (i: number) => ({ r: b[i]!, g: b[i + 1]!, b: b[i + 2]! });
  return {
    effect: b[11] ? off : b[0]!,
    brightness: b[1]!,
    speed: b[2]!,
    color: color(3),
    color2: color(6),
    colorful: b[10] === 1,
    direction: b[9] === 1 ? 'left' : 'right',
  };
}

export function changeLight(old: Uint8Array, c: RgbConfig, list: EffectCatalog, selector?: number) {
  const next = old.slice();
  const id = c.effect;
  const controls = list.effects.find((e) => e.id === id)?.controls;
  check(controls);
  next[11] = Number(id === off);
  if (id === off) return next;
  next[0] = id;
  next[1] = integer(c.brightness, 0, list.brightness.max);
  if (controls.speed) next[2] = integer(c.speed, 0, list.speed.max);
  const channels = ({ r, g, b }: Rgb) => [r, g, b].map((v) => integer(v, 0, 255));
  next.set(channels(c.color), 3);
  if (controls.color2 && c.color2) next.set(channels(c.color2), 6);
  if (controls.colorful) {
    check(typeof c.colorful === 'boolean');
    if (c.colorful !== rgb(old).colorful) next[10] = Number(c.colorful);
  }
  if (id !== old[0]) {
    next[9] = selectors[id]?.[0] ?? (old[9]! > 5 ? 0 : old[9]!);
    if (id === 0) next[10] = 0;
    if (id === 12) next[2] = 2;
  }
  if (selector !== undefined) {
    check(selectors[id]?.includes(selector));
    next[9] = selector;
  } else if (id === 2) {
    check(c.direction === 'right' || c.direction === 'left');
    if (old[0] !== id || c.direction !== rgb(old).direction)
      next[9] = Number(c.direction === 'left');
  }
  return next;
}

export function lightRequest(old: Uint8Array, target: Uint8Array) {
  const b = target.slice();
  const id = b[0]!;
  if ((id === 4 || id === 15) && [6, 7].includes(b[9]!)) b[9] = b[9]! - 6;
  if (old[0] !== id) {
    if (id === 0) b[10] = old[10]!;
    if (id === 12) b[2] = 3;
    if ((id === 7 && b[9] === 4) || (id === 12 && b[9] === 2)) b[9] = 0;
  }
  return [7, 0, 0, 0, 14, ...b, 0, 0];
}
