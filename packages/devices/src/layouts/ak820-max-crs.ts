import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { ansiKeys } from './ansi.js';

/**
 * The CRS board has a separate Delete above Home and serpentine LED wiring.
 * LED indices from the AK820 Max Plus protocol §5 and the vendor K600T map
 * documented by OpenRGBAK820Plugin. No key-remapping table is implied.
 */
export function ak820CrsLayout(): KeyboardLayout {
  const ansi = new Map(ansiKeys('tkl').map((key) => [key.name, key]));
  const keys: PhysicalKey[] = [];
  const add = (name: string, light: number, x: number, y: number, w = 1) => {
    const key = ansi.get(name)!;
    keys.push({ id: name, label: key.label, usage: key.usage, slot: light, light, x, y, w, h: 1 });
  };
  add('Esc', 15, 0, 0);
  for (let f = 1; f <= 12; f++) add('F' + f, 15 - f, f + Math.ceil(f / 4) * 0.25, 0);
  add('Del', 43, 14, 0);
  // Use ANSI geometry for the letters, with each row wired in the opposite direction.
  const row = (names: string[], first: number, step: number) => {
    names.forEach((name, i) => {
      const key = ansi.get(name)!;
      add(name, first + i * step, key.x, key.y, name === 'RShift' ? 1.75 : key.w);
    });
  };
  row([...'`1234567890-=', 'Backspace'], 16, 1);
  row(['Tab', ...'QWERTYUIOP[]', '\\'], 57, -1);
  row(['Caps', ..."ASDFGHJKL;'", 'Enter'], 58, 1);
  row(['LShift', ...'ZXCVBNM,./', 'RShift'], 90, -1);
  add('Home', 31, 15.25, 1.25);
  add('PgUp', 32, 15.25, 2.25);
  add('PgDn', 41, 15.25, 3.25);
  add('End', 42, 15.25, 4.25);
  add('Up', 78, 14.25, 4.25);
  add('LCtrl', 91, 0, 5.25, 1.25);
  add('LWin', 92, 1.25, 5.25, 1.25);
  add('LAlt', 93, 2.5, 5.25, 1.25);
  add('Space', 94, 3.75, 5.25, 6.25);
  add('RAlt', 95, 10, 5.25);
  add('Fn', 97, 11, 5.25);
  add('RCtrl', 98, 12, 5.25);
  add('Left', 99, 13.25, 5.25);
  add('Down', 100, 14.25, 5.25);
  add('Right', 101, 15.25, 5.25);
  return {
    id: 'ak820-max-crs',
    name: 'AK820 Max Plus (CRS, ANSI, 82 keys)',
    width: 16.25,
    height: 6.25,
    keys: keys.sort((a, b) => a.y - b.y || a.x - b.x),
    extras: [{ kind: 'knob', id: 'volume', x: 15.25, y: 0, w: 1, h: 1 }],
    source: 'armoredvortex/ajazz-ak820-max-plus PROTOCOL.md §5 and arafatamim/OpenRGBAK820Plugin',
  };
}
