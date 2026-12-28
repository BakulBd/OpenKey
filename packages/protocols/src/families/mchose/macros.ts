import { modifierBitForUsage, validateMacro } from '@openkey/core';
import type { Macro } from '@openkey/core';
import { check, integer } from './constants.js';

export const limits = { slots: 16, storageBytes: 8192, minDelayMs: 5, maxDelayMs: 65535 };
const buttons = ['left', 'right', 'middle'] as const;

export function unpack(bank: Uint8Array) {
  const list: Macro[] = [];
  for (let index = 0; index < 16; index++) {
    const macro: Macro = { index, events: [] };
    let p = bank[index * 2]! + bank[index * 2 + 1]! * 256;
    if (!p || p === 65535) continue;
    check(p >= 64 && !(p % 4));
    for (;;) {
      check(p + 4 <= bank.length);
      const flags = bank[p + 2]!;
      const code = bank[p + 3]!;
      const delay = bank[p]! + 256 * bank[p + 1]!;
      const down = !!(flags & 64);
      const type = flags & 63;
      if (type === 3) {
        const button = buttons[Math.log2(code)];
        check(button);
        macro.events.push({ type: 'mouse', down, button });
      } else if (type === 1 || type === 2) {
        const usage = type === 1 ? 224 + integer(Math.log2(code), 7) : code;
        if (usage) macro.events.push({ type: 'key', down, usage });
      } else check(flags === 128 && !code && !delay);
      if (delay >= 5) macro.events.push({ type: 'delay', ms: delay });
      if (flags & 128) break;
      p += 4;
    }
    if (macro.events.length) list.push(macro);
  }
  return list;
}

export function pack(bank: Uint8Array, list: Macro[]) {
  unpack(bank);
  const out = bank.slice();
  check(new Set(list.map((m) => m.index)).size === list.length);
  check(bank[32] === 129 && bank[33] === 126, 'Unknown macro header.');
  out.set([0, 0, 128, 0], 64);
  let pos = 68;
  for (const m of list) {
    integer(m.index, 15);
    check(!validateMacro(m, limits).length, 'Invalid macro.');
  }
  for (let i = 0; i < 16; i++) {
    const events = list.find((m) => m.index === i)?.events ?? [];
    const start = events.length ? pos : 64;
    out.set([start & 255, start >> 8], i * 2);
    for (let j = 0; j < events.length; j++) {
      const e = events[j]!;
      check(e.type !== 'delay' && pos + 4 <= out.length);
      const following = events[j + 1];
      const ms = following?.type === 'delay' ? integer(following.ms, 65535, 5) : 4;
      if (following?.type === 'delay') j++;
      const mod = e.type === 'key' ? modifierBitForUsage(integer(e.usage, 255, 1)) : 0;
      const code = e.type === 'key' ? mod || e.usage : 1 << integer(buttons.indexOf(e.button), 2);
      const flags = (e.type === 'mouse' ? 3 : mod ? 1 : 2) | (e.down ? 64 : 0);
      out.set([ms & 255, ms >> 8, flags | (j === events.length - 1 ? 128 : 0), code], pos);
      pos += 4;
    }
  }
  return out;
}
