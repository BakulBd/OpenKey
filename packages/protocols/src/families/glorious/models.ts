import type { ALLOWED, CHANNELS } from './constants.js';

export interface Board {
  vendorId: number;
  productId: number;
  name: string;
  channel: keyof typeof CHANNELS;
}

// Each row pairs the ANSI and ISO product numbers for one hardware revision.
const boards: Board[] = [];
function pair(
  vendorId: number,
  ansi: number,
  iso: number,
  name: string,
  channel: Board['channel'],
) {
  boards.push(
    { vendorId, productId: ansi, name: `Glorious ${name} ANSI`, channel },
    { vendorId, productId: iso, name: `Glorious ${name} ISO`, channel },
  );
}

pair(0x320f, 0x5044, 0x5046, 'GMMK Pro', 'standard');
pair(0x320f, 0x5092, 0x5093, 'GMMK Pro', 'standard');
pair(0x320f, 0x5045, 0x504a, 'GMMK 2 65%', 'standard');
pair(0x320f, 0x504b, 0x505a, 'GMMK 2 96%', 'standard');
boards.push({
  vendorId: 0x320f,
  productId: 0x5088,
  name: 'Glorious GMMK Numpad',
  channel: 'standard',
});
pair(0x3794, 0xb000, 0xb001, 'GMBK 75%', 'standard');
pair(0x3794, 0xb010, 0xb011, 'GMMK Eternal 96%', 'eternal');

for (const [i, size] of ['100%', '75%', '65%'].entries()) {
  pair(0x342d, 0xe3c5 + i, 0xe3ce + i, `GMMK 3 Pro ${size}`, 'standard');
  pair(0x342d, 0xe3c8 + i, 0xe3d1 + i, `GMMK 3 ${size}`, 'standard');
  pair(0x342d, 0xe3cb + i, 0xe3d4 + i, `GMMK 3 Pro Wireless ${size}`, 'standard');
}

export function series({ vendorId, productId, channel }: Board): keyof typeof ALLOWED {
  if (channel === 'eternal') return 'eternal';
  if (vendorId === 0x3794) return 'pairs';
  if (vendorId === 0x342d) return 'third';
  if (productId === 0x5088) return 'pad';
  return [0x5044, 0x5046, 0x5092, 0x5093].includes(productId) ? 'pro' : 'second';
}

export const GLORIOUS_MODELS: readonly Board[] = boards;
export function gloriousModel(vid: number, pid: number) {
  return boards.find((b) => b.vendorId === vid && b.productId === pid);
}
