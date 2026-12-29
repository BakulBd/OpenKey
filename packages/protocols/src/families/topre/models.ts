import type { DeviceIdentity } from '@openkey/core';

const professional = 'HHKB Professional Hybrid';
export const TOPRE_MODELS = [
  { vendorId: 0x04fe, productId: 0x20, name: professional, tag: 'PD-KB8' },
  { vendorId: 0x04fe, productId: 0x21, name: professional, tag: 'PD-KB8' },
  { vendorId: 0x04fe, productId: 0x22, name: professional + ' JIS', tag: 'PD-KB820' },
  { vendorId: 0x0853, productId: 0x31a, name: 'Topre REALFORCE RC1 JIS', tag: 'C1HJ' },
  { vendorId: 0x0853, productId: 0x31b, name: 'Topre REALFORCE RC1 US', tag: 'C1HK' },
] as const;

export type TopreModel = (typeof TOPRE_MODELS)[number];

export function topreModel({ vendorId, productId }: DeviceIdentity) {
  return TOPRE_MODELS.find((m) => m.vendorId === vendorId && m.productId === productId);
}

export const isRc = (m: TopreModel) => m.vendorId === 0x0853;
export const hasChart = (m: TopreModel) => m.productId === 0x22;
