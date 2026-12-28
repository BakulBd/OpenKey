import { domCodeToUsage } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { LAYOUTS } from '@openkey/devices';
import { TYPING_CODES } from './keys.js';
import type { TypingLayout } from './keys.js';

const AROUND =
  'Tab CapsLock Enter Backspace ShiftLeft ShiftRight ControlLeft ControlRight AltLeft AltRight MetaLeft MetaRight Space'.split(
    ' ',
  );
const CODE_OF = new Map<number, string>();
for (const code of [...TYPING_CODES, ...AROUND]) {
  const usage = domCodeToUsage(code);
  if (usage !== undefined) CODE_OF.set(usage, code);
}
// Beside a tall Enter; browsers give it the name of the key above a wide one.
CODE_OF.set(0x32, 'Backslash');
export const codeOf = (k: PhysicalKey): string | undefined => CODE_OF.get(k.usage);

/** A letter as it is printed on a key. */
export const printed = (char: string): string => {
  const upper = char.toUpperCase();
  return upper.length === 1 ? upper : char;
};

/**
 * The part of a keyboard that ten fingers type on, with the characters of the layout set on the
 * computer. Falls back to a standard board when the connected one does not say which key is which.
 */
export function typingBoard(own: KeyboardLayout | undefined, chars: TypingLayout): KeyboardLayout {
  const complete = (l: KeyboardLayout) => {
    const codes = new Set(l.keys.map(codeOf));
    return ['KeyF', 'KeyJ', 'KeyQ', 'KeyP', 'Slash', 'Space'].every((c) => codes.has(c));
  };
  const source = own && complete(own) ? own : LAYOUTS['ak820-max']!;
  const main = source.keys.filter(codeOf);
  const x0 = Math.min(...main.map((k) => k.x));
  const y0 = Math.min(...main.map((k) => k.y));
  const x1 = Math.max(...main.map((k) => k.x + k.w));
  const y1 = Math.max(...main.map((k) => k.y + k.h));
  const pad = main.some((k) => k.angle) ? 0.4 : 0;
  // Fn and thumb keys between the typing keys stay; arrows and navigation keys only distract.
  const inside = (k: PhysicalKey) => {
    if (codeOf(k)) return true;
    const arrows = k.usage >= 0x46 && k.usage <= 0x65;
    return !arrows && k.x >= x0 && k.x + k.w <= x1 && k.y + k.h / 2 > y0 && k.y + k.h <= y1;
  };
  return {
    id: `${source.id}-typing`,
    name: source.name,
    source: source.source,
    width: x1 - x0 + 2 * pad,
    height: y1 - y0 + 2 * pad,
    keys: source.keys.filter(inside).map((k) => {
      const code = codeOf(k);
      const char = code && chars.plain.get(code);
      return {
        ...k,
        x: k.x - x0 + pad,
        y: k.y - y0 + pad,
        label: char ? printed(char) : k.label,
      };
    }),
  };
}
