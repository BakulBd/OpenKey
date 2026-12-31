import { ProtocolError } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import { ALLOWED } from './constants.js';
import type { FunctionModel } from './models.js';

// Byte offsets of each RGB triple in the four output payloads.
const offsets = [
  [22, 44],
  [5, 27, 49],
  [10, 32, 54],
  [15, 37],
];

export function checkColor({ r, g, b }: Rgb): void {
  if (![r, g, b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
    throw new ProtocolError('Expected RGB bytes.');
}

export function reportsFor({ variant }: FunctionModel, frame?: readonly Rgb[]): Uint8Array[] {
  const reports = ALLOWED.map((prefix, i) => {
    const data = new Uint8Array(i < 2 ? 9 : 64);
    data.set(prefix);
    return data;
  });
  const [, , a, b, c, d] = reports;
  const iso = variant === 'iso';
  const mini = variant === 'mini';
  // Preserve the complete fixed masks, including fields split across reports.
  a!.set([1, 0, 3, 0, 3, 0, 3, 0, iso ? 3 : 1, 0, 3], 4);
  a!.set([1, 6, 0, 12, 0, 12, 0, 12, 0, 12, 0, 4], 25);
  a!.set([1, 96, 0, 192, 0, 192, 0, 192, 0, 192, 0, 32], 47);
  b!.set([1, 128, 1, 0, 3, 0, 3, 0, 3, 0, 3], 8);
  b![30] = 1;
  b!.set([0xc0, 0, 0x46, 0x0e], 43);
  b![52] = 1;
  c!.set([0x32, 4, 0xb0, 0x11], 4);
  c!.set([1, 0, 64], 13);
  c!.set([64, 0, 64, 8, 67, 8, 64], 23);
  c!.set([1, 0, mini ? 240 : 48, 0, 64, 0, mini ? 224 : 96, 0, iso ? 112 : 96, 0, 32, 0, 52], 35);
  c!.set([1, 0, 14, 0, 28], 57);
  d!.set([12, 0, 12, 0, 10], 4);
  d!.set([1, 24, 0, 48, 0, 48, 0, 48, 0, 48], 18);

  if (frame) {
    if (frame.length !== 10) throw new ProtocolError('Expected ten colour slots.');
    let slot = 0;
    offsets.forEach((positions, i) => {
      for (const at of positions) {
        const color = frame[slot++]!;
        checkColor(color);
        reports[i + 2]!.set([color.r, color.g, color.b], at);
      }
    });
  }
  return reports;
}
