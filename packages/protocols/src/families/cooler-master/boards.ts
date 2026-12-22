import type { KeyboardLayout } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import { toIso } from '../common/iso.js';
import { ledSlots } from '../common/led-table.js';
import facts from './boards.json';

export type Board = (typeof facts.boards)[number];
export const boards = facts.boards;
export const vendorId = Number(facts.vendorId);
export const source = 'OpenRGB Cooler Master keyboard protocol and LED maps (facts only)';

export function mapping(board: Board, iso: boolean) {
  const useIso = iso && !!board.iso;
  const table = useIso ? `${board.leds.replace(/ \\=\d+/, '')} ${board.iso}` : board.leds;
  const leds = ledSlots(table, board.gen === 1 ? 128 : 193);
  const light = (name: string) => {
    const i = leds.indexOf(name);
    return i < 0 ? null : i;
  };
  const size = board.size as '60' | 'tkl' | 'full';
  const layout = ansiLayout({
    id: 'cooler-master',
    name: board.model + (useIso ? ' (ISO)' : ' (ANSI)'),
    size: size === '60' ? '65' : size,
    source,
    light,
  });
  if (size === '60') compact(layout);
  if (useIso) toIso(layout, light);
  return { leds, size, layout };
}

// The SK boards tuck the arrows and Delete into the last two rows.
function compact(layout: KeyboardLayout) {
  layout.width = 15;
  layout.keys = layout.keys.filter((k) => !['Home', 'PgUp', 'PgDn', 'RCtrl'].includes(k.id));
  for (const key of layout.keys) {
    if (key.id === 'Del') Object.assign(key, { x: 14, y: 3 });
    else if (key.id === 'LShift') key.w = 2;
    else if (key.id === 'RShift') Object.assign(key, { x: 12, w: 1 });
    else if (key.id === 'Up' || (key.y === 4 && key.x >= 13)) key.x--;
    else if (key.y === 3) key.x -= 0.25;
  }
}
