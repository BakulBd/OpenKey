import { ProtocolError } from '@openkey/core';
import type { EffectCatalog, Rgb, RgbConfig } from '@openkey/core';

const names = [
  'Off',
  'Static',
  'Breathing',
  'Rainbow',
  'Flash away',
  'Raindrops',
  'Rainbow wheel',
  'Ripples',
  'Stars twinkle',
  'Shadow disappear',
  'Retro snake',
  'Neon stream',
  'Reaction',
  'Sine wave',
  'Retinue scanning',
  'Rotating windmill',
  'Colourful waterfall',
  'Blossoming',
  'Rotating storm',
  'Collision',
  'Flashing',
  'Per-key colours',
];
export const CUSTOM = 0x15;

export function inspect(b: Uint8Array): number {
  if (b.length !== 1032 || b[14] !== 0x5a || b[15] !== 0xa5)
    throw new ProtocolError('Missing settings marker.');
  const end = b.findIndex((v, i) => i >= 36 && i % 2 === 0 && v === 0x5a);
  const count = (end - 36) / 2;
  const effect = b[21]!;
  if (
    count < 2 ||
    b[20] !== Number(effect === CUSTOM) ||
    (effect !== CUSTOM && effect >= Math.min(count, CUSTOM))
  )
    throw new ProtocolError('Unknown lighting mode or table.');
  return Math.min(count, CUSTOM);
}

export function catalog(count: number, custom: boolean, stream: boolean): EffectCatalog {
  const ids = stream ? [1] : Array.from({ length: count }, (_, i) => i);
  if (custom) ids.push(CUSTOM);
  return {
    effects: ids.map((id) => {
      const color = id > 0 && id < CUSTOM;
      const levels = color && !stream;
      return {
        id,
        name: names[id]!,
        controls: { color, colorful: levels, brightness: levels, speed: levels, direction: [] },
      };
    }),
    brightness: { min: 0, max: 4 },
    speed: { min: 1, max: 4 },
    offEffect: stream ? undefined : 0,
    customEffect: custom ? CUSTOM : undefined,
  };
}

export function checkColor({ r, g, b }: Rgb): void {
  if (![r, g, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 255))
    throw new ProtocolError('Invalid RGB colour.');
}

// Required editor fields for modes without levels. These defaults never go on the wire.
export function config(effect: number, color = { r: 0, g: 0, b: 0 }): RgbConfig {
  return { effect, color, colorful: false, brightness: 0, speed: 1, direction: 'left' };
}

export function decode(b: Uint8Array, palette?: Uint8Array): RgbConfig {
  const effect = b[21]!;
  const out = config(effect);
  if (!effect || effect === CUSTOM) return out;
  const at = 36 + 2 * effect;
  const slot = b[at]! & 7;
  out.speed = b[at + 1]! >> 4;
  out.brightness = b[at + 1]! & 15;
  out.colorful = slot === 7;
  if (palette && !out.colorful) {
    const p = 8 + 21 * effect + 3 * slot;
    out.color = { r: palette[p]!, g: palette[p + 1]!, b: palette[p + 2]! };
  }
  return out;
}

export function select(b: Uint8Array, c: RgbConfig, palette?: Uint8Array): void {
  const { effect, colorful, color, speed, brightness } = c;
  const count = inspect(b);
  b[20] = Number(effect === CUSTOM);
  b[21] = effect;
  if (!effect || effect === CUSTOM) return;
  if (
    !Number.isInteger(speed) ||
    speed < 1 ||
    speed > 4 ||
    !Number.isInteger(brightness) ||
    brightness < 0 ||
    brightness > 4 ||
    typeof colorful !== 'boolean'
  )
    throw new ProtocolError('Invalid lighting controls.');
  const at = 36 + 2 * effect;
  const old = b[at]! & 7;
  let slot = 7;
  if (!colorful) {
    checkColor(color);
    if (!palette) throw new ProtocolError('Missing colour table.');
    // Reuse a matching swatch before changing a stored colour.
    const base = 8 + effect * 21;
    const rgb = [color.r, color.g, color.b];
    const match = [0, 1, 2, 3, 4, 5, 6].find((n) =>
      rgb.every((v, i) => palette[base + n * 3 + i] === v),
    );
    slot = match ?? (old === 7 ? 0 : old);
    palette.set(rgb, base + slot * 3);
  }
  b[at] = (b[at]! & 0xf8) | slot;
  b[at + 1] = (speed << 4) | brightness;
  if (inspect(b) !== count) throw new ProtocolError('Colour slot conflicts with table marker.');
}
