import { ProtocolError } from '@openkey/core';
import type { KeyAction, MouseAction } from '@openkey/core';

export const word = (b: Uint8Array, i: number) => b[i]! + 256 * b[i + 1]!;
export const pair = (v: number) => [v & 255, v >>> 8];
export const basic = (n: number) =>
  Number.isInteger(n) && ((n >= 4 && n <= 0x73) || (n >= 0xe0 && n <= 0xe7));
const media = [0x6f, 0x70, 0xb5, 0xb6, 0xb7, 0xcd, 0xe2, 0xe9, 0xea];
const buttons: MouseAction[] = ['left', 'right', 'middle', 'forward', 'back'];
export const specials = [
  ...Array.from({ length: 4 }, (_, i) => ({ code: 0xf100 + i, label: 'Fn' + i })),
  ...[
    'Effect',
    'Colour',
    'Brighter',
    'Dimmer',
    'Faster',
    'Slower',
    'Previous effect',
    'Lights on/off',
    'Direction',
  ].map((label, i) => ({ code: 0xf300 + i, label })),
];

export function action(code: number): KeyAction {
  if (basic(code)) return { kind: 'keyboard', usage: code, modifiers: 0 };
  if (media.includes(code - 0x2000)) return { kind: 'consumer', usage: code - 0x2000 };
  const button = buttons[code / 256 - 0x41];
  if (button) return { kind: 'mouse', action: button };
  const item = specials.find((s) => s.code === code);
  return item ? { kind: 'special', ...item } : { kind: 'raw', bytes: pair(code) };
}

export function encode(a: KeyAction): number {
  if (a.kind === 'keyboard' && a.modifiers === 0 && basic(a.usage)) return a.usage;
  if (a.kind === 'consumer' && media.includes(a.usage)) return 0x2000 + a.usage;
  if (a.kind === 'mouse' && buttons.includes(a.action))
    return (65 + buttons.indexOf(a.action)) * 256;
  if (a.kind === 'special' && specials.some((s) => s.code === a.code)) return a.code;
  throw new ProtocolError('Unsupported Wuque assignment.');
}

const offsets = {
  press: 5,
  release: 7,
  firstTouch: 9,
  rtDown: 11,
  rtUp: 13,
  pressDead: 15,
  releaseDead: 17,
};
export type Distances = Record<keyof typeof offsets, number>;

export function distances(b: Uint8Array): Distances {
  return Object.fromEntries(
    Object.entries(offsets).map(([k, i]) => [k, word(b, i) / 1000]),
  ) as Distances;
}

export function update(b: Uint8Array, changes: Partial<Distances>, minimum?: number) {
  for (const [key, value] of Object.entries(changes)) {
    const raw = Math.round(value * 1000);
    const rapid = ['firstTouch', 'rtDown', 'rtUp'].includes(key);
    if (
      !Object.hasOwn(offsets, key) ||
      raw < 0 ||
      raw > 65535 ||
      value !== raw / 1000 ||
      (rapid && (minimum === undefined || raw < minimum))
    )
      throw new ProtocolError('Unsupported switch distance.');
    b.set(pair(raw), offsets[key as keyof Distances]);
  }
}
