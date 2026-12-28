import { ProtocolError } from '@openkey/core';

// Read, write (zero for read-only), block length, number of blocks.
export const regions = {
  info: [3, 0, 56, 1],
  profiles: [4, 14, 56, 1],
  config: [5, 6, 64, 4],
  original: [7, 0, 512, 4],
  map: [8, 9, 512, 16],
  colors: [10, 11, 512, 4],
  macros: [12, 13, 8192, 1],
  travel: [160, 161, 1024, 4],
  dynamic: [162, 163, 768, 4],
  hold: [164, 165, 256, 4],
  toggle: [166, 167, 128, 4],
  names: [241, 242, 280, 1],
} as const;
export type Region = keyof typeof regions;
export const rates = [8000, 4000, 2000, 1000];
export const source = 'OpenMouse hardware notes and M HUB protocol facts (mchose-support.md)';

export function check(ok: unknown, message = 'Invalid MCHOSE data.'): asserts ok {
  if (!ok) throw new ProtocolError(message);
}

export function integer(n: number, max = 255, min = 0) {
  check(Number.isInteger(n) && n >= min && n <= max, 'Value outside the supported range.');
  return n;
}
