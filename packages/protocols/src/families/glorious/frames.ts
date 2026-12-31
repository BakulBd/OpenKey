import { ProtocolError, actionsEqual, validateMacro, withGaps } from '@openkey/core';
import type { KeyAction, KeymapState, Macro } from '@openkey/core';
import { eternalNames, factory, geometry } from './matrix.js';
import { series } from './models.js';
import type { Board } from './models.js';

export const limits = {
  slots: 10,
  storageBytes: 10 * 82 * 3,
  minDelayMs: 1,
  maxDelayMs: 32767,
  gapMs: 1,
  keysOnly: true,
};

function requireValue(ok: boolean) {
  if (!ok) throw new ProtocolError('Invalid Glorious assignment or macro.');
}

export function featureFrame(command: number, target = 0, layer = 0, length = 264) {
  const bytes = new Uint8Array(length);
  bytes.set([7, command, target, layer]);
  return bytes;
}

export function output(command: number, target: number, ...body: number[]) {
  const bytes = new Uint8Array(64);
  bytes.set([9, command, target, 0, 1, 0, body.length, ...body]);
  bytes[63] = 255 - bytes.reduce((sum, byte) => sum + byte, 0);
  return bytes;
}

export function steps(macro: Macro) {
  const normalized = withGaps(macro, limits.gapMs);
  const events = normalized.events;
  requireValue(
    !validateMacro(normalized, limits).length && events.length > 0 && events.length <= 164,
  );
  const bytes = featureFrame(5, macro.index + 1);
  for (let i = 0; i < events.length; i += 2) {
    const key = events[i];
    const wait = events[i + 1];
    if (key?.type !== 'key' || wait?.type !== 'delay')
      throw new ProtocolError('A macro must start with a key.');
    requireValue(
      Number.isInteger(key.usage) &&
        key.usage >= 4 &&
        key.usage <= 231 &&
        typeof key.down === 'boolean' &&
        Number.isInteger(wait.ms),
    );
    bytes.set([(key.down ? 128 : 0) | (wait.ms >> 8), wait.ms, key.usage], 8 + (i / 2) * 3);
  }
  return bytes;
}

const consumer = [0x183, 0xcd, 0xe2, 0xe9, 0xea, 0xb7, 0xb6, 0xb5];
const mouse = ['left', 'right', 'middle', 'back', 'forward', 'wheel-up', 'wheel-down'];

export function encode(board: Board, action: KeyAction, macros: Macro[], own = 0): number[] {
  const group = series(board);
  const single = group === 'eternal';
  switch (action.kind) {
    case 'default':
      return single ? [0, 0, 0, own] : [];
    case 'disabled':
      return single ? [0, 0, 0, 0] : [1, 0];
    case 'keyboard': {
      const { usage, modifiers } = action;
      requireValue(
        Number.isInteger(usage) &&
          usage >= 4 &&
          usage <= 231 &&
          Number.isInteger(modifiers) &&
          modifiers >= 0 &&
          modifiers <= 15,
      );
      if (usage >= 224) {
        requireValue(!single && !modifiers);
        return [2, usage];
      }
      if (single) return [0, modifiers, 0, usage];
      if (!modifiers) return [1, usage];
      const code = group === 'pairs' ? Math.log2(modifiers) : modifiers;
      requireValue(Number.isInteger(code));
      return [224 + code, usage];
    }
    case 'consumer': {
      const i = consumer.indexOf(action.usage);
      requireValue(i >= 0);
      return single ? [2, 0, action.usage >> 8, action.usage & 255] : [3, i];
    }
    case 'mouse': {
      const i = mouse.indexOf(action.action);
      requireValue(i >= 0);
      return single ? [1, [1, 2, 3, 5, 4, 8, 9][i]!, 0, 0] : [9, i + 1];
    }
    case 'macro':
      requireValue(
        group !== 'pad' && group !== 'pairs' && !single && ['once', 'toggle'].includes(action.mode),
      );
      if (!macros.some((m) => m.index === action.index))
        throw new ProtocolError(`Macro ${action.index + 1} is empty. Record and save it first.`);
      return [5, action.index + 1];
    default:
      throw new ProtocolError('Unsupported Glorious key action.');
  }
}

type Slots = KeymapState['slots'];

export function layerFrames(
  board: Board,
  layer: number,
  before: Slots,
  slots: Slots,
  macros: Macro[],
) {
  const group = series(board);
  const keys = geometry(board).keys;
  const changed: Uint8Array[] = [];
  const pairs = group === 'pairs';
  const map = featureFrame(3, 1, layer + 1, pairs ? 256 : 264);
  const modes = featureFrame(4, 1, layer + 1);
  const used = new Set<number>();
  const words = factory(board, layer);
  function put(i: number, type: number, value: number) {
    if (pairs) map.set([type, value], 4 + i * 2);
    else {
      map[8 + i] = type;
      map[8 + words.length + i] = value;
    }
  }
  if (group === 'third' && words.length === 126) map.fill(255, 260);
  words.forEach((word, i) => put(i, word && word < 256 ? 1 : word >> 8, word & 255));
  const names = [...new Set([...Object.keys(before), ...Object.keys(slots)])];
  if (group === 'eternal') {
    names.sort((a, b) => {
      const left = eternalNames[Number(a)]!;
      const right = eternalNames[Number(b)]!;
      return left < right ? -1 : left > right ? 1 : 0;
    });
  }
  for (const name of names) {
    const i = Number(name);
    const key = keys.find((k) => k.slot === i);
    if (!key || key.fnLocked || String(i) !== name)
      throw new ProtocolError('Invalid or locked key.');
    const action = slots[i] ?? { kind: 'default' };
    const code = encode(board, action, macros, key.usage);
    if (group === 'eternal') {
      if (!actionsEqual(before[i] ?? { kind: 'default' }, action))
        changed.push(output(3, layer, 0, i, ...code));
    } else if (code.length) {
      put(i, code[0]!, code[1]!);
      if (action.kind === 'macro') {
        used.add(action.index);
        const value = action.mode === 'once' ? 1 : 0;
        new DataView(modes.buffer).setUint16(8 + i * 2, value);
      }
    }
  }
  if (group === 'eternal') return changed;
  if (used.size) {
    changed.push(modes);
    for (const index of [...used].sort((a, b) => a - b))
      changed.push(steps(macros.find((m) => m.index === index)!));
  }
  changed.push(map);
  return changed;
}

/**
 * The Pro and the Numpad take a new layer when it is selected twice, which also switches to it. The
 * last frame goes back to layer 1, so that typing works as before.
 */
export function commitFrames(board: Board, layer: number) {
  const group = series(board);
  if (group !== 'pro' && group !== 'pad') return [];
  const select = (n: number) => featureFrame(1, 1, n + 1, 64);
  return [select(layer), select(layer), ...(layer ? [select(0)] : [])];
}
