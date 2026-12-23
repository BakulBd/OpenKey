import { usageName } from '@openkey/core';
import { Page } from '../common/key-slot.js';
import { codeSlot, isFunctionSlot, slotCode } from './codecs.js';

/**
 * Functions the keyboard runs itself (Bluetooth, lights, screen …), numbered by the online driver.
 * Older firmware uses the FUNC page with one number. Newer firmware (`frameVersion` 1) uses pages
 * from 0x80 with two: one for holding the key, one for tapping it. Names are OpenKey's own.
 */
const FUNCTIONS: Record<number, string> = {
  1: 'Factory reset',
  2: 'Bluetooth 1',
  3: 'Bluetooth 2',
  4: 'Bluetooth 3',
  5: 'Wireless (2.4 GHz)',
  6: 'Swap F keys and media keys',
  7: 'Show battery level',
  8: 'Windows mode',
  9: 'Mac mode',
  10: 'Android mode',
  11: 'Next light effect',
  12: 'Next light colour',
  13: 'Lights brighter',
  14: 'Lights dimmer',
  15: 'Lights faster',
  16: 'Lights slower',
  17: 'Lights off',
  18: 'Alt + Tab',
  19: 'Win + E',
  20: 'Win + Tab',
  21: 'Win + H',
  22: 'Lock the Win key',
  23: 'Next side light effect',
  24: 'Next side light colour',
  25: 'Side light brightness',
  26: 'Side light speed',
  30: 'Ctrl + Up',
  31: 'USB mode',
  32: 'Light effect direction',
  33: 'Alt + Esc',
  35: 'Screen: left',
  36: 'Screen: right',
  37: 'Screen: confirm',
  39: 'Screen off',
  40: 'Next matrix effect',
  41: 'Matrix brighter',
  42: 'Matrix dimmer',
  43: 'Matrix slower',
  44: 'Matrix faster',
  46: 'Knob mode',
  47: 'Win + X',
  48: 'Swap Ctrl and Caps Lock',
  50: 'Ctrl + Down',
  51: 'Next light effect',
  52: 'Previous light effect',
  53: 'Win + D',
  57: 'Home',
  58: 'iOS mode',
  62: 'Matrix on/off',
  63: 'GIF lighting mode',
  69: 'Bluetooth 4',
  70: 'Bluetooth 5',
  71: 'Per-key colours 1',
  72: 'Per-key colours 2',
  73: 'Power saving on/off',
  74: 'Side light block colour',
  77: 'Upper and lower lights on/off',
  78: 'Light effect direction',
  79: 'Arrow keys on/off',
  80: 'Light brightness, step through',
  81: 'Light speed, step through',
  83: 'Side lights off',
  84: 'Screen in Chinese',
  85: 'Screen in English',
  89: 'Logo light on/off',
  92: 'Alt + Space',
  93: 'White light',
  94: 'Screenshot (Win + Shift + S)',
  96: 'Power saving on/off',
  97: 'Show the animation',
  98: 'Per-key colours 3',
  99: 'Record per-key colours',
  100: 'Next logo light',
  103: 'Light effect defaults',
  110: 'Side light brighter',
  111: 'Side light dimmer',
  116: 'WASD as arrow keys',
  121: 'Game mode',
  122: 'Light box brighter',
  123: 'Light box dimmer',
  124: 'Light box faster',
  125: 'Light box slower',
  126: 'Next logo effect',
  128: 'Next light box effect',
  129: 'Next light box colour',
  138: 'Lights below the screen',
  144: 'Lock all keys',
  145: 'Win + I',
  146: 'Win + L',
  147: 'Side light faster',
  148: 'Side light slower',
  149: 'Side light direction',
  150: 'Next polling rate',
  154: '12/24-hour clock',
  155: 'Next per-key colours',
  156: 'Windows / Mac',
  161: 'Screen: home page',
  166: 'Next light colour',
  167: 'Previous light colour',
  168: 'Knob light on/off',
  176: 'Side lights on/off',
  191: 'Light box on/off',
  192: 'Screen: your animation',
  193: 'Light effect to the left',
  194: 'Light effect to the right',
  253: 'All lights off',
  254: 'Next per-key colours',
  276: 'Cable / wireless',
  284: 'Next screen animation',
  285: 'Next sleep time',
  290: 'Previous light effect',
  292: 'Light effect defaults',
  294: '12/24-hour clock',
  295: 'Next knob light effect',
  296: 'Next knob light colour',
  297: 'Knob light brightness',
  298: 'Knob light speed',
  310: 'Previous side light effect',
  311: 'Lights off',
  312: 'Side lights off',
  314: 'Next light effect',
  315: 'Next side light effect',
  // Newer firmware
  4096: 'Factory reset',
  4097: 'Windows mode',
  4098: 'Mac mode',
  4099: 'Android mode',
  4100: 'iOS mode',
  4101: 'Windows / Mac',
  4102: 'WASD as arrow keys',
  4103: 'Show battery level',
  4104: 'Lock the Win key',
  8192: 'Bluetooth 1',
  8193: 'Bluetooth 2',
  8194: 'Bluetooth 3',
  8195: 'Bluetooth 4',
  8196: 'Bluetooth 5',
  8197: 'Pair Bluetooth 1',
  8198: 'Pair Bluetooth 2',
  8199: 'Pair Bluetooth 3',
  8200: 'Pair Bluetooth 4',
  8201: 'Pair Bluetooth 5',
  8202: 'Wireless (2.4 GHz)',
  8203: 'Pair the receiver',
  8204: 'USB mode',
  12288: 'Next light effect',
  12289: 'Next light colour',
  12290: 'Lights brighter',
  12291: 'Lights dimmer',
  12292: 'Lights faster',
  12293: 'Lights slower',
  12294: 'Lights off',
  12295: 'Lights on',
  12296: 'Next side light effect',
  12297: 'Next side light colour',
  12298: 'Side light brighter',
  12299: 'Side light dimmer',
  12300: 'Side light faster',
  12301: 'Side light slower',
  12302: 'Side lights off',
  12303: 'Side lights on',
  12304: 'Light effect direction',
  12305: 'Lights on/off',
  12306: 'Next ambient light',
  12307: 'Next ambient colour',
  12308: 'Ambient light brightness',
  12309: 'Ambient light speed',
  12310: 'Side light block colour',
  12311: 'Power saving on/off',
  12312: 'Matrix on/off',
  12313: 'Next GIF lighting',
  12314: 'Next knob light effect',
  12315: 'Next knob light colour',
  12316: 'Knob light brightness',
  12317: 'Knob light speed',
  12318: 'White light',
  12319: 'Upper lights on/off',
  12320: 'Lower lights on/off',
  12321: 'All lights on/off',
  16384: 'Screen: previous page',
  16385: 'Screen: next page',
  16386: 'Screen: confirm',
  16387: 'Screen on/off',
  28673: 'Screen brightness down (computer)',
  28674: 'Screen brightness up (computer)',
  28675: 'Task view',
  28676: 'Home screen',
  28677: 'Previous track',
  28678: 'Play / pause',
  28679: 'Next track',
  28680: 'Mute',
  28681: 'Volume down',
  28682: 'Volume up',
};

/** Functions OpenKey names but never puts on a key: they erase settings or start a pairing. */
const NEVER = new Set([1, 4096, 8197, 8198, 8199, 8200, 8201, 8203]);

const first = (b: ArrayLike<number>) => ((b[0]! & 0x7f) << 8) | b[1]!;
const second = (b: ArrayLike<number>) => (b[2]! << 8) | b[3]!;
/** Below 4096 the newer pages hold a plain key instead of a function. */
const nameOf = (n: number) => (n > 0 && n <= 0xe7 ? usageName(0x07, n) : FUNCTIONS[n]);

/** The function numbers in a slot: [tap, hold] (hold is 0 on older firmware). */
function numbers(b: ArrayLike<number>): [number, number] {
  return b[0] === Page.FUNC ? [(b[1]! << 16) | (b[2]! << 8) | b[3]!, 0] : [second(b), first(b)];
}

export function functionName(code: number): string | undefined {
  const b = codeSlot(code);
  if (!isFunctionSlot(b)) return undefined;
  if (b[0] === Page.FUNC) return FUNCTIONS[numbers(b)[0]];
  const [tap, hold] = numbers(b);
  const [t, h] = [nameOf(tap), nameOf(hold)];
  if (tap && !hold) return t;
  if (hold && !tap) return h && `Hold: ${h}`;
  return t && h && `${t}, hold: ${h}`;
}

/**
 * The functions to offer for assignment, like the web driver does: those the board's factory Fn
 * layer uses plus the ones listed for the board, without resets, pairing and unnamed ones.
 */
export function offeredFunctions(
  factoryFn: Uint8Array | null,
  listed: readonly number[],
  frameVersion: number,
): { code: number; label: string }[] {
  const found = new Set<number>(listed);
  for (let i = 0; factoryFn && i + 4 <= factoryFn.length; i += 4) {
    const b = factoryFn.subarray(i, i + 4);
    if (isFunctionSlot(b)) for (const n of numbers(b)) found.add(n);
  }
  const newer = frameVersion === 1;
  const out: { code: number; label: string }[] = [];
  for (const n of [...found].sort((a, b) => a - b)) {
    // Each firmware generation has its own numbers; a number of the other one means nothing to it.
    if (NEVER.has(n) || !FUNCTIONS[n] || newer !== n >= 4096) continue;
    const code = newer
      ? slotCode([0x80, 0, n >> 8, n & 0xff])
      : slotCode([Page.FUNC, n >> 16, (n >> 8) & 0xff, n & 0xff]);
    out.push({ code, label: FUNCTIONS[n]! });
  }
  return out;
}
