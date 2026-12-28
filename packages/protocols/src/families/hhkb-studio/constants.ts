export const HHKB_STUDIO_PROTOCOL_ID = 'hhkb-studio';
export const SOURCE = 'PFU Studio Keymap Tool 1.1.2 and yuja/hhkb-studio-tools (USB facts)';
export const PAGE = 0xff60;
export const USAGE = 0x61;
export const SIZE = 32;
export const LAYER_BYTES = 8 * 15 * 2;
export const PROFILE_BYTES = 4 * LAYER_BYTES;
// The Linux tool transfers even chunks, keeping both bytes of a key together.
export const CHUNK = 26;

export const TYPE = [2, 0x10, 5, 2, 0] as const;
export const ACTIVE = [2, 0x11, 1] as const;
export const SELECT = [3, 0x11, 1] as const;
export const READ = 0x12;
export const WRITE = 0x13;

export function allowed(packet: readonly number[]): boolean {
  if (!packet.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) return false;
  const starts = (prefix: readonly number[]) => prefix.every((b, i) => packet[i] === b);
  if (starts(TYPE)) return packet.length === TYPE.length;
  if (starts(ACTIVE)) return packet.length === ACTIVE.length;
  if (starts(SELECT))
    return packet.length === 5 && packet[3] === 0 && [0, 1, 2, 3].includes(packet[4]!);
  const offset = packet[1]! * 256 + packet[2]!;
  const n = packet[3]!;
  return (
    offset % CHUNK === 0 &&
    n > 0 &&
    n === Math.min(CHUNK, PROFILE_BYTES - offset) &&
    ((packet[0] === READ && packet.length === 4) ||
      (packet[0] === WRITE && packet.length === 4 + n))
  );
}
