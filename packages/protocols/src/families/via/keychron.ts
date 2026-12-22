import { ProtocolError, ReadbackMismatchError } from '@openkey/core';
import type { ViaSession } from './session.js';

// Keychron common/keychron_raw_hid.c and common/wireless/wireless.c.
// Launcher protocol 2, QMK command set 2, misc protocol 2. All timers are LE seconds.
const MISC = 0xa7,
  GET_TIMERS = 0x0b,
  SET_TIMERS = 0x0c;

export function allowedLauncherCommand(bytes: readonly number[]): boolean {
  if (bytes.length === 1) return [0xa0, 0xa2, 0xa3].includes(bytes[0]!);
  if (bytes[0] !== MISC) return false;
  if (bytes.length === 2) return bytes[1] === 1 || bytes[1] === GET_TIMERS;
  return (
    bytes.length === 6 && bytes[1] === SET_TIMERS && le16(bytes, 2) >= 5 && le16(bytes, 4) >= 60
  );
}

function le16(data: ArrayLike<number>, i: number) {
  return data[i]! | (data[i + 1]! << 8);
}

export async function readTimers(session: ViaSession) {
  const reply = await session.command([MISC, GET_TIMERS]);
  if (!reply || reply[1] !== GET_TIMERS || reply[2] !== 0)
    throw new ProtocolError('Keychron did not return the wireless timers.');
  const backlight = le16(reply, 3),
    sleep = le16(reply, 5);
  if (backlight < 5 || sleep < 60) throw new ProtocolError('Invalid Keychron wireless timers.');
  return { backlight, sleep };
}

export async function inspectLauncher(session: ViaSession, layers: readonly string[]) {
  const protocol = await session.command([0xa0]);
  if (!protocol || protocol[1] !== 2 || protocol[2] !== 0 || protocol[3] !== 2) return null;
  const capabilities = await session.command([0xa2]);
  if (!capabilities || capabilities[1] !== 0 || (capabilities[2]! & 7) !== 7) return null;
  const base = await session.command([0xa3]);
  if (!base || !['Mac', 'Windows', 'Base'].includes(layers[base[1]!]!)) return null;
  const misc = await session.command([MISC, 1]);
  if (!misc || misc[1] !== 1 || misc[2] !== 0 || le16(misc, 3) !== 2 || !(misc[5]! & 0x10))
    return null;
  return { defaultLayer: base[1]!, timers: await readTimers(session) };
}

export const SLEEP_PRESETS = [60, 120, 300, 600, 900, 1800, 3600];

export async function setWirelessSleep(session: ViaSession, sleep: number) {
  const current = await readTimers(session);
  if (current.sleep === sleep) return current;
  if (!SLEEP_PRESETS.includes(sleep)) throw new ProtocolError('Unsupported wireless sleep time.');
  // The write begins at byte 2. Reads put status there and start their payload at byte 3.
  const reply = await session.command([
    MISC,
    SET_TIMERS,
    current.backlight & 255,
    current.backlight >> 8,
    sleep & 255,
    sleep >> 8,
  ]);
  if (!reply || reply[1] !== SET_TIMERS || reply[2] !== 0)
    throw new ProtocolError('Keychron rejected the wireless sleep time.');
  const back = await readTimers(session);
  if (back.sleep !== sleep || back.backlight !== current.backlight)
    throw new ReadbackMismatchError('The keyboard returned different wireless timers.');
  return back;
}
