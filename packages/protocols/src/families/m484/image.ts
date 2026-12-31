import type { KeyAction, KeymapState, Macro } from '@openkey/core';
import { check, integer } from './constants.js';
import { layout, protectedFn } from './models.js';
import type { Board } from './models.js';

export interface HostImage {
  base: KeymapState['slots'];
  fn: KeymapState['slots'];
  macros: Macro[];
}

function usage(n: number) {
  return n >= 224 ? integer(n, 224, 231) : integer(n, 4, 164);
}

function sequence(m: Macro) {
  const held = new Set<number>();
  const bytes: number[] = [];
  let delay = 0;
  for (const e of m.events) {
    if (e.type === 'delay') {
      check(bytes.length);
      delay = integer(delay + integer(e.ms, 0, 65535), 0, 65535);
      bytes[bytes.length - 2] = delay >> 8;
      bytes[bytes.length - 1] = delay & 255;
    } else {
      check(e.type === 'key' && typeof e.down === 'boolean' && held.has(e.usage) !== e.down);
      if (e.down) held.add(e.usage);
      else held.delete(e.usage);
      bytes.push(usage(e.usage), e.down ? 16 : 0, 0, 0);
      delay = 0;
    }
  }
  // Nothing comes after the last key that could wait.
  bytes.fill(0, -2);
  check(!held.size && bytes.length >= 8, 'Invalid macro.');
  check(bytes.length <= 248, 'A macro of this keyboard holds 62 presses and releases.');
  const block = new Uint8Array(256);
  block.set([m.index, 0, 0, bytes.length, 0, 1, 0, 0, ...bytes]);
  return block;
}

type Advanced = Extract<KeyAction, { kind: 'tap-hold' | 'dynamic' | 'key-toggle' }>;

function advanced(a: Advanced, min: number) {
  const block = new Uint8Array(50);
  if (a.kind === 'key-toggle') block.set([3, 0, usage(a.usage)]);
  else if (a.kind === 'tap-hold') {
    check(typeof a.ms === 'number');
    block.set([2, 0, usage(a.hold), 0, 0, 0, usage(a.tap), 0, 0, integer(a.ms / 10, 1, 255)]);
  } else {
    const d = a.depths;
    check(d.length === 4 && d[0] <= d[1] && d[2] >= d[3]);
    block.set([
      1,
      ...Array.from(d, (mm) => {
        const steps = Math.round(mm * 10);
        check(Math.abs(mm * 10 - steps) < 1e-6);
        return integer(steps, min, 40);
      }),
    ]);
    integer(a.keys.length, 1, 4);
    for (const [i, key] of a.keys.entries()) {
      check(key.stages.length === 4 && key.stages.includes('tap'));
      const taps = Array.from(key.stages, (stage) => {
        check(stage === 'tap' || stage === 'none', 'Only DKS taps are supported.');
        return Number(stage === 'tap');
      });
      block.set([0, usage(key.usage), 0, 0, ...taps], 5 + 8 * i);
    }
  }
  return block;
}

/** An assignment that fits into the key's own record. */
export function plainRecord(a: KeyAction): number[] {
  switch (a.kind) {
    case 'disabled':
      return [0, 0, 0, 0];
    case 'keyboard': {
      if (a.modifiers === 0) return [0, usage(a.usage), 0, 0];
      const bit = integer(Math.log2(integer(a.modifiers, 1, 128)), 0, 7);
      return [19, 224 + bit, integer(a.usage, 4, 164), 0];
    }
    case 'special':
      return [7, integer(a.code, 16, 22), 0, 0];
    case 'mouse': {
      if (a.action === 'wheel-up' || a.action === 'wheel-down')
        return [18, 1, a.action === 'wheel-up' ? 1 : 255, 0];
      const i = ['left', 'right', 'middle', 'back', 'forward'].indexOf(a.action);
      return [18, 0, 1 << integer(i, 0, 4), 0];
    }
    default:
      throw new RangeError('Unsupported M484 assignment.');
  }
}

export function compile(board: Board, image: HostImage, mask: Uint8Array, min: number) {
  const frames: number[][] = [];
  const split = (op: number, bank: number, block: Uint8Array, width: number) => {
    for (let i = 0; i < block.length; i += width) {
      const part = block.slice(i, i + width);
      frames.push([op, bank, 0, i / width, part.length, ...part]);
    }
  };
  const physical = new Map(layout(board).keys.map((k) => [k.slot, k.usage]));
  const staged = new Map<number, Uint8Array>();
  for (const macro of image.macros) {
    const i = integer(macro.index, 0, 9);
    check(!staged.has(i));
    if (macro.events.length) staged.set(i, sequence(macro));
  }
  const used = new Set<number>();
  const records: Uint8Array[] = [];
  function encode(a: KeyAction, original: number | undefined): number[] {
    switch (a.kind) {
      case 'disabled':
        check(original);
        return [0, 0, 0, 0];
      case 'macro':
        check(
          original && a.mode === 'once' && staged.has(a.index) && !used.has(a.index),
          'Choose a separate play-once macro for each key.',
        );
        used.add(a.index);
        return [16, original, a.index, 0];
      case 'dynamic':
      case 'tap-hold':
      case 'key-toggle': {
        check(original && records.length < 40);
        const index = records.push(advanced(a, min)) - 1;
        return [23, index, index, 0];
      }
      default:
        return plainRecord(a);
    }
  }

  for (const layer of ['base', 'fn'] as const) {
    const plane = new Uint8Array(528);
    const base = layer === 'base';
    if (base) {
      for (const [slot, code] of physical) plane.set(code ? [0, code] : [1, 0], slot * 4);
      if (board === 'redragon') {
        plane.set([7, 18, 0, 0, 7, 17, 0, 0, 7, 16, 0, 0, 2, 2, 0, 0, 3, 1, 0, 0, 3, 0, 0, 0], 64);
      }
    }
    for (const [key, action] of Object.entries(image[layer])) {
      const slot = Number(key);
      const rotary = base && board === 'redragon' && [16, 17, 18].includes(slot);
      check(String(slot) === key && (physical.has(slot) || rotary));
      if (action.kind === 'default') continue;
      check(slot !== 121 && (base || !protectedFn(mask, slot)), 'Protected key.');
      plane.set(encode(action, physical.get(slot)), slot * 4);
    }
    split(24, base ? 0 : 2, plane, 56);
  }
  // Unassigned drafts stay on the host. Every unused bank entry must be empty.
  for (let i = 0; i < 10; i++) split(25, i, used.has(i) ? staged.get(i)! : new Uint8Array(256), 58);
  for (let i = 0; i < 40; i++) split(34, i, records[i] ?? new Uint8Array(50), 50);
  return frames;
}
