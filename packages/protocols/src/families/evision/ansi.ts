import { ProtocolError } from '@openkey/core';
import type { KeyAction, KeymapState, LayerId } from '@openkey/core';
import { frame } from './protocol.js';

export const profiles: readonly LayerId[] = ['base', 'layer2', 'layer3'];

// ANSI matrix in wire order. Single bytes are keyboard usages. Longer entries
// are fixed three-byte records, including row markers and factory modifiers.
// prettier-ignore
const matrix = [
  0x05a2a2, 41, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 0x03b600, 0x03cd00, 0x03b500,
  0x05a201, 53, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 83, 84, 85,
  0x05a202, 43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 95, 96, 97,
  0x05a203, 57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 49, 92, 93, 94,
  0x05a204, 0x020102, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 0x020120, 40, 89, 90, 91,
  0x05a205, 0x020101, 0x020108, 0x020104, 44, 0x020140, 0x050202, 101, 0x020110,
  80, 81, 82, 79, 42, 98, 99, 88,
  145, 144, 0x020180, 100, 70, 71, 72, 56, 73, 74, 75, 76, 77, 78, 86, 87, 0x03e200,
];
const factory = Uint8Array.from(
  matrix.flatMap((n) => (n < 256 ? [2, 2, n] : [n >>> 16, n >>> 8, n])),
);

export function ansiSlot(usage: number): number {
  if (usage === 0) return 91;
  return matrix.indexOf(usage >= 224 ? 0x020100 | (1 << (usage - 224)) : usage);
}

const media = new Set([
  0x183, 0xcd, 0xb7, 0xb6, 0xb5, 0xea, 0xe9, 0xe2, 0x223, 0x227, 0x226, 0x224, 0x225, 0x22a, 0x221,
  0x194, 0x192, 0x18a,
]);

export function encodeAnsi(action: KeyAction): number[] {
  if (action.kind === 'consumer' && media.has(action.usage))
    return [3, action.usage & 255, action.usage >>> 8];
  if (action.kind === 'keyboard' && action.modifiers === 0) {
    const u = action.usage;
    // The function table gives Space the Tab code. Only the factory record is unambiguous.
    if (u === 0x2c) throw new ProtocolError('Space is available only through factory keys.');
    if (Number.isInteger(u) && ((u >= 4 && u <= 129) || (u >= 224 && u <= 231))) return [2, 2, u];
  }
  throw new ProtocolError('Choose a single keyboard key or a supported media key.');
}

export function ansiPackets(profile: number, slots: KeymapState['slots'], valid: Set<number>) {
  if (![0, 1, 2].includes(profile) || factory.length !== 357 || valid.size !== 104)
    throw new ProtocolError('Unexpected ANSI profile or matrix.');
  // The packets carry the whole profile, so anything but a plain table would reset every key.
  const proto: unknown = slots && Object.getPrototypeOf(slots);
  if (typeof slots !== 'object' || !slots || (proto !== Object.prototype && proto !== null))
    throw new ProtocolError('Unreadable key map.');
  const bytes = factory.slice();
  for (const [id, action] of Object.entries(slots)) {
    const slot = Number(id);
    if (String(slot) !== id || !valid.has(slot)) throw new ProtocolError('Unknown ANSI key.');
    if (!action || typeof action.kind !== 'string') throw new ProtocolError('Unreadable key.');
    if (action.kind !== 'default') bytes.set(encodeAnsi(action), slot * 3);
  }

  const packets = [frame(10, 16, 0, [0xaa, 0x55, 16, 0, 0, 0, 1])];
  for (let at = 0; at < bytes.length; at += 56) {
    const chunk = bytes.slice(at, at + 56);
    // The short final report retains the previous factory packet's tail in its checksum.
    const data = factory.slice(280, 336);
    data.set(chunk);
    packets.push(frame(8, chunk.length, profile * 512 + at, data));
  }
  return packets;
}
