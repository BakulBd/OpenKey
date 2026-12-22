import { capUsageName } from '../hid-usages.js';
import { capAction } from './keymap.js';
import type { KeyAction, KeymapState } from './keymap.js';
import type { KeyboardLayout } from './layout.js';

/**
 * Split and custom boards describe where their keys are, not what is printed on them. Some still
 * name a knob or a few special keys, so the majority decides.
 */
export const hasPrintedLegends = (layout: KeyboardLayout): boolean =>
  layout.keys.filter((k) => k.label).length * 2 > layout.keys.length;

/** The usage a key sends by itself; a lone modifier is stored as a modifier bit. */
function usageOf(a: KeyAction): number {
  if (a.kind !== 'keyboard') return 0;
  if (a.usage) return a.modifiers ? 0 : a.usage;
  const bit = Math.log2(a.modifiers);
  return Number.isInteger(bit) ? 0xe0 + bit : 0;
}

/** Names the keys of a layout without printed legends by what they do on one layer. */
export function nameKeys(layout: KeyboardLayout, keymap: KeymapState): KeyboardLayout {
  if (hasPrintedLegends(layout)) return layout;
  return {
    ...layout,
    keys: layout.keys.map((k) => {
      const action = keymap.slots[k.slot];
      if (k.label || !action) return k;
      const usage = usageOf(action);
      return {
        ...k,
        // By usage first: `capAction` shortens a modifier to its name and drops left or right.
        label: (usage ? capUsageName(0x07, usage) : capAction(action, capUsageName)) ?? '',
        usage: k.usage || usage,
      };
    }),
  };
}
