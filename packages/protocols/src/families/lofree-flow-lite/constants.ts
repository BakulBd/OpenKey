export const ID = 'lofree-flow-lite';
export const MODEL = 'Lofree Flow Lite 84';
export const SOURCE = 'Flow Lite 84 report 8 research, wired v1.66';
export const REPORT = 8;
export const ALLOWED = [1, 0x12, 8, 7] as const;
export const MAPS = { base: 0, fn: 512, layer2: 1536, layer3: 2048 };
export const MODES = new Map([
  [0, 'Always On'],
  [1, 'Breathing'],
  [2, 'Rainbow Cycle'],
  [3, 'Seven-color Change'],
  [4, 'Snow Trace'],
  [6, 'Sine Wave'],
  [7, 'Touch Effect'],
  [8, 'Ripple'],
  [9, 'Snake'],
]);
export const MACRO_SLOTS = 15;
export const header = (mode: number) => 8544 + 32 * mode;
export const bank = (slot: number) => 10064 + 384 * slot;
export const OPTIONS = {
  sleepTime: { at: 8500, values: [0, 1, 3, 6, 12, 30, 60] },
  fnSwitch: { at: 9416, values: [0, 1] },
  fnLock: { at: 9418, values: [0, 1] },
  fullKeyLock: { at: 9420, values: [0, 1] },
  pollingRateHz: { at: 9408, values: [125, 250, 500, 1000] },
};

export function checkByte(bytes: Uint8Array, seed = 0): number {
  return bytes.reduce((left, b) => left - b, 0x55 - seed) & 255;
}

export function record(...fields: number[]): Uint8Array {
  const bytes = Uint8Array.from(fields);
  return Uint8Array.of(...bytes, checkByte(bytes));
}
