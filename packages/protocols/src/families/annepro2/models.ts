import { ansiLayout } from '@openkey/devices';
import { ANNEPRO2_PROTOCOL_ID, MODEL, SOURCE } from './constants.js';

export const ANNEPRO2_MODELS = [
  { vendorId: 0x04d9, productId: 0x8008 },
  { vendorId: 0x04d9, productId: 0xa292 },
  { vendorId: 0x04d9, productId: 0xa293 },
  { vendorId: 0x3311, productId: 0xa297 },
] as const;

export const leds = [
  'Esc 1 2 3 4 5 6 7 8 9 0 - = Backspace',
  'Tab Q W E R T Y U I O P [ ] \\',
  "Caps A S D F G H J K L ; ' Enter _",
  'LShift _ Z X C V B N M , . / RShift _',
  'LCtrl _ LWin LAlt _ _ Space _ _ RAlt Fn Menu RCtrl _',
].flatMap((row) => row.split(' ').map((key) => (key === '_' ? '' : key)));

export function annePro2Layout() {
  // Fn occupies the right Windows position, before Menu and right Ctrl.
  const layout = ansiLayout({
    id: ANNEPRO2_PROTOCOL_ID,
    name: MODEL,
    size: '60',
    rightMods: 'win',
    source: SOURCE,
    light: (name) => leds.indexOf(name === 'RWin' ? 'Fn' : name),
  });
  const fn = layout.keys.find((key) => key.id === 'RWin')!;
  Object.assign(fn, { id: 'Fn', label: 'Fn', usage: 0 });
  return layout;
}
