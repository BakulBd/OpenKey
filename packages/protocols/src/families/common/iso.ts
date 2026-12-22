import type { KeyboardLayout } from '@openkey/core';

/**
 * Turns a standard ANSI layout into the ISO one: a tall Enter, a short left Shift and the two extra
 * keys (`ISO#` next to Enter, `ISO\` next to Shift). `light` gives the LED index of those two.
 */
export function toIso(layout: KeyboardLayout, light: (id: string) => number | null): void {
  const row = (id: string) => layout.keys.find((k) => k.id === id)!.y;
  layout.keys = layout.keys.filter((k) => k.id !== '\\');
  for (const key of layout.keys) {
    if (key.id === 'Enter') Object.assign(key, { x: 13.75, y: row('Q'), w: 1.25, h: 2 });
    if (key.id === 'LShift') key.w = 1.25;
  }
  const add = (id: string, label: string, usage: number, x: number, y: number) => {
    const i = light(id);
    layout.keys.push({ id, label, usage, x, y, w: 1, h: 1, light: i, slot: i ?? -1 });
  };
  add('ISO#', '#', 0x32, 12.75, row('A'));
  add('ISO\\', '\\', 0x64, 1.25, row('Z'));
}
