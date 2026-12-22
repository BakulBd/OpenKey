import { ProtocolError } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import layouts from '../../../../devices/src/layouts/kaleidoscope-boards.json' with { type: 'json' };

export interface FocusIdentity {
  vendorId: number;
  productId: number;
}

type LayoutId = Exclude<keyof typeof layouts, '$comment'>;
type Board = [number, number, string, LayoutId, LayoutId?];

export const boards: readonly Board[] = [
  [0x1209, 0x2301, 'Keyboardio Model 01', 'keyboardio-model-100'],
  [0x3496, 0x0006, 'Keyboardio Model 100', 'keyboardio-model-100'],
  [0x1209, 0x2303, 'Keyboardio Atreus', 'keyboardio-atreus'],
  [0x1209, 0x2201, 'Dygma Raise', 'dygma-raise-ansi', 'dygma-raise-iso'],
  [0x35ef, 0x0021, 'Dygma Raise 2', 'dygma-raise2-ansi', 'dygma-raise2-iso'],
  [0x35ef, 0x0010, 'Dygma Defy wired', 'dygma-defy'],
  [0x35ef, 0x0012, 'Dygma Defy wireless', 'dygma-defy'],
];

export const bootloaders = [
  [0x1209, 0x2300],
  [0x1209, 0x2302],
  [0x3496, 0x0005],
  [0x1209, 0x2200],
  [0x35ef, 0x0011],
  [0x35ef, 0x0013],
  [0x35ef, 0x0020],
  [0x35ef, 0x0022],
] as const;

/** Whether a serial port belongs to a Kaleidoscope keyboard (its bootloaders included). */
export function isFocusPort({ vendorId, productId }: FocusIdentity): boolean {
  return (
    boards.some(([v, p]) => v === vendorId && p === productId) ||
    bootloaders.some(([v, p]) => v === vendorId && p === productId)
  );
}

export function resolveBoard({ vendorId, productId }: FocusIdentity, answer = '') {
  if (bootloaders.some(([v, p]) => v === vendorId && p === productId))
    throw new ProtocolError('Keyboard in bootloader mode. Reconnect in application mode.');
  const board = boards.find(([v, p]) => v === vendorId && p === productId);
  if (!board) throw new ProtocolError('Unknown Focus keyboard USB identity.');
  const [, , model, standard, iso] = board;
  const id = iso && /ISO/i.test(answer) ? iso : standard;
  const data = layouts[id];
  const keys = data.keys.map(([slot, x, y, w, h]) => ({
    id: 'k' + slot,
    slot: slot!,
    label: '',
    usage: 0,
    light: null,
    x: x!,
    y: y!,
    w: w!,
    h: h!,
  }));
  let source = 'OpenKey schematic from the USB identity';
  if (iso)
    source += /ISO|ANSI/i.test(answer) ? ' and hardware.layout' : ' (layout unknown, assumed ANSI)';
  const layout: KeyboardLayout = {
    id,
    name: data.name,
    keys,
    width: Math.max(...keys.map((k) => k.x + k.w)),
    height: Math.max(...keys.map((k) => k.y + k.h)),
    source,
  };
  return { model, layout, keysPerLayer: data.keysPerLayer, hasVariants: !!iso };
}
