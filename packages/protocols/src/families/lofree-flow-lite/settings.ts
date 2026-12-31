import { ProtocolError, WIN_MAC } from '@openkey/core';
import type { SettingsSchema, SystemSettings } from '@openkey/core';
import { OPTIONS, checkByte, record } from './constants.js';
import type { FlowLiteSession } from './session.js';

export type Field = keyof typeof OPTIONS;
export const fields = Object.keys(OPTIONS) as Field[];

/** `sleep`: what the keyboard has now, which can be longer than anything OpenKey can write. */
export function schema(active: Set<Field>, sleep = 0): SettingsSchema {
  const out: SettingsSchema = {};
  if (active.has('sleepTime'))
    out.sleepTime = [...new Set([...OPTIONS.sleepTime.values, sleep])].map((value) => ({
      value,
      label: !value ? 'Never' : value < 6 ? value * 10 + ' s' : value / 6 + ' min',
    }));
  if (active.has('fnSwitch')) out.fnSwitch = WIN_MAC;
  if (active.has('pollingRateHz'))
    out.pollingRateHz = OPTIONS.pollingRateHz.values.map((value) => ({
      value,
      label: value + ' Hz',
    }));
  return out;
}

export async function setting(s: FlowLiteSession, field: Field): Promise<number> {
  const { at, values } = OPTIONS[field];
  const pair = await s.read(at, 2);
  const value = field === 'pollingRateHz' ? 1000 / pair[0]! : pair[0]!;
  // Accept a reported 90 despite the lower documented encoder limit.
  const readOnly = field === 'sleepTime' && value === 90;
  if (checkByte(pair) || (!readOnly && !values.includes(value)))
    throw new ProtocolError('Unknown ' + field);
  return value;
}

export async function settings(s: FlowLiteSession, active: Set<Field>, next?: SystemSettings) {
  const out: SystemSettings = {};
  const pending: [number, Uint8Array][] = [];
  if (
    next &&
    (Object.keys(next).some(
      (k) => !['extra', 'sleepTime', 'fnSwitch', 'pollingRateHz'].includes(k),
    ) ||
      Object.keys(next.extra ?? {}).some((k) => k !== 'fnLock' && k !== 'fullKeyLock'))
  )
    throw new ProtocolError('Unknown setting.');
  for (const field of fields) {
    const lock = field === 'fnLock' || field === 'fullKeyLock';
    const want = lock ? next?.extra?.[field] : next?.[field];
    const { at, values } = OPTIONS[field];
    if (want !== undefined && !active.has(field)) throw new ProtocolError('Unsupported ' + field);
    if (!active.has(field) || (next && want === undefined)) continue;
    const now = await setting(s, field);
    if (lock) (out.extra ??= {})[field] = now;
    else out[field] = now;
    if (want !== undefined && want !== now && !values.includes(want))
      throw new ProtocolError('Unsupported ' + field);
    if (want !== undefined && want !== now)
      pending.push([at, record(field === 'pollingRateHz' ? 1000 / want : want)]);
  }
  for (const [at, bytes] of pending) await s.save(at, bytes);
  return out;
}
