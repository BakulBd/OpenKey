import { ProtocolError } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import {
  ALLOWED_COMMAND,
  ALLOWED_PREFIX,
  CELLS,
  PART_BYTES,
  PARTS,
  PAYLOAD_BYTES,
} from './constants.js';
import { leds } from './models.js';

export function encodeFrame(frame: readonly Rgb[]): Uint8Array[] {
  if (frame.length !== CELLS) throw new ProtocolError('Expected a 5 × 14 lighting matrix.');
  const pixels = new Uint8Array(CELLS * 3);
  for (const [i, key] of leds.entries()) {
    if (!key) continue;
    const { r, g, b } = frame[i]!;
    const channels = [r, g, b];
    if (!channels.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
      throw new ProtocolError('Colour channels must be whole numbers from 0 to 255.');
    pixels.set(channels, i * 3);
  }
  return Array.from({ length: PARTS }, (_, i) => {
    const start = i * PART_BYTES;
    const chunk = pixels.subarray(start, start + PART_BYTES);
    const data = new Uint8Array(PAYLOAD_BYTES);
    data.set([...ALLOWED_PREFIX, (PARTS << 4) | i, chunk.length + 4, ...ALLOWED_COMMAND]);
    data.set(chunk, 12);
    return data;
  });
}
