import type { KeyboardLayout } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import { toIso } from '../common/iso.js';
import { NZXT_FUNCTION_PROTOCOL_ID, SOURCE } from './constants.js';

export interface FunctionModel {
  productId: number;
  model: string;
  variant: 'full' | 'ansi' | 'iso' | 'mini';
}

export const NZXT_FUNCTION_MODELS: readonly FunctionModel[] = [
  { productId: 0x2103, model: 'NZXT Function', variant: 'full' },
  { productId: 0x2106, model: 'NZXT Function', variant: 'full' },
  { productId: 0x2104, model: 'NZXT Function TKL', variant: 'ansi' },
  { productId: 0x2107, model: 'NZXT Function TKL', variant: 'iso' },
  { productId: 0x2105, model: 'NZXT Function MiniTKL', variant: 'mini' },
  { productId: 0x2108, model: 'NZXT Function MiniTKL', variant: 'mini' },
];

// Wire slots from left to right. Only the full board uses slots 4 and 5.
export function zoneSlots(m: FunctionModel): number[] {
  return m.variant === 'full' ? [0, 1, 9, 2, 3, 8, 7, 6, 5, 4] : [0, 1, 9, 2, 3, 8, 7, 6];
}

export function zoneLayout(m: FunctionModel): KeyboardLayout {
  const slots = zoneSlots(m);
  const id = `${NZXT_FUNCTION_PROTOCOL_ID}-${m.productId.toString(16)}`;
  const base = { id, name: m.model, source: SOURCE };
  let layout: KeyboardLayout = { ...base, width: slots.length * 2, height: 0, keys: [] };
  // Only the TKL sources distinguish key shapes. No key has an individual address.
  if (m.variant === 'ansi' || m.variant === 'iso') {
    layout = ansiLayout({
      ...base,
      name: `${m.model} (${m.variant.toUpperCase()})`,
      size: 'tkl',
      light: () => null,
    });
    if (m.variant === 'iso') toIso(layout, () => null);
  }
  const w = layout.width / slots.length;
  slots.forEach((light, i) => {
    layout.keys.push({
      id: `zone-${i + 1}`,
      label: `Zone ${i + 1}`,
      slot: light,
      light,
      usage: 0,
      x: i * w,
      y: layout.height,
      w,
      h: 1,
    });
  });
  layout.height++;
  return layout;
}
