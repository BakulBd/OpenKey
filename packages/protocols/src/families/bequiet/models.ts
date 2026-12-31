import { ProtocolError } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import { ansiKeys, ansiLayout } from '@openkey/devices';
import type { HidDeviceGroupInfo, HidReportInfo } from '@openkey/hid';
import { toIso } from '../common/iso.js';
import { REPORT_BYTES, SOURCE } from './constants.js';

export const LIGHT_MOUNT = {
  vendorId: 0x373f,
  productId: 0x0002,
  productName: 'be quiet! Light Mount',
};

export function findBeQuietChannel(group: HidDeviceGroupInfo) {
  const { vendorId, productId } = group.identity;
  if (vendorId !== LIGHT_MOUNT.vendorId || productId !== LIGHT_MOUNT.productId) return;
  const matches = (page: number, number: number) =>
    group.interfaces.filter(
      ({ interfaceNumber, collections: [c] }) =>
        (interfaceNumber === undefined || interfaceNumber === number) &&
        c?.usagePage === page &&
        c.usage === 1,
    );
  const channels = matches(0xff00, 2);
  if (channels.length !== 1 || matches(0x59, 3).length !== 1) return;
  const channel = channels[0]!;
  const c = channel.collections[0]!;
  const full = (reports: HidReportInfo[]) =>
    reports.some((r) => r.reportId === 0 && r.size === REPORT_BYTES);
  if (channel.sizesKnown === false || (full(c.inputReports) && full(c.outputReports)))
    return channel;
}

/** First light of each key row; the M keys come first in rows two to six. */
const ROWS = [0x2e, 0x3f, 0x55, 0x6b, 0x7d, 0x91];
/** Lights the ANSI board leaves out: they belong to the two extra keys of the ISO board. */
const ISO_ONLY = [0x77, 0x7e];
const [ISO_BACKSLASH, ISO_EXTRA] = ISO_ONLY as [number, number];
/** Numbers no light has, on either board. */
const UNUSED = 0x89;

// French legends by key position (HID usage).
const FRENCH: Record<number, string> = {
  0x35: '²', 0x2d: ')', 0x2e: '=', 0x14: 'A', 0x1a: 'Z', 0x2f: '^', 0x30: '$', 0x04: 'Q', 0x33: 'M',
  0x34: 'ù', 0x32: '*', 0x64: '<', 0x1d: 'W', 0x10: ',', 0x36: ';', 0x37: ':', 0x38: '!',
  0x63: ',',
}; // prettier-ignore

export function lightMountLayout(shape: string): KeyboardLayout {
  if (shape !== 'iso-fr' && shape !== 'ansi-us') throw new ProtocolError('Unknown layout.');
  const iso = shape === 'iso-fr';
  // Lights are numbered row by row, left to right.
  const lights = new Map<string, number>();
  const rows = [...new Set(ansiKeys('full').map((k) => k.y))].sort((a, b) => a - b);
  rows.forEach((y, row) => {
    let light = ROWS[row]!;
    for (const key of ansiKeys('full')
      .filter((k) => k.y === y)
      .sort((a, b) => a.x - b.x)) {
      while (light === UNUSED || ISO_ONLY.includes(light)) light++;
      lights.set(key.name, light++);
    }
  });
  const layout = ansiLayout({
    id: 'light-mount-' + shape,
    name: `${LIGHT_MOUNT.productName} ${iso ? 'ISO French' : 'ANSI US'}`,
    size: 'full',
    light: (name) => lights.get(name) ?? null,
    source: SOURCE,
  });
  if (iso) {
    toIso(layout, (id) => (id === 'ISO#' ? ISO_BACKSLASH : ISO_EXTRA));
    for (const key of layout.keys) key.label = FRENCH[key.usage] ?? key.label;
  }
  // Right of AltGr come the Windows key and Fn.
  Object.assign(
    layout.keys.find((k) => k.light === 0x96)!,
    { id: 'RWin', label: 'Win', usage: 0xe7 },
  );
  Object.assign(
    layout.keys.find((k) => k.light === 0x97)!,
    { id: 'Fn', label: 'Fn', usage: 0 },
  );
  // Room for the strips and the column with the knob and the M keys.
  for (const key of layout.keys) {
    key.x += 1.75;
    key.y += 0.75;
  }
  const right = layout.width + 2;
  const add = (light: number, label: string, x: number, y: number, w: number, h: number) =>
    layout.keys.push({ id: `led-${light}`, label, light, slot: light, usage: 0, x, y, w, h });
  const strip = right / 45;
  for (let i = 0; i < 45; i++) add(i, '', i * strip, 0, strip, 0.4);
  add(0x2d, 'Knob', 0.5, rows[0]! + 0.75, 1, 1);
  [0x3e, 0x54, 0x6a, 0x7c, 0x90].forEach((light, i) => {
    const y = rows[i + 1]! + 0.75;
    add(light, `M${i + 1}`, 0.5, y, 1, 1);
    add(0x9e + i, '', 0, y, 0.35, 1);
    add(0xa3 + i, '', right - 0.35, y, 0.35, 1);
  });
  return { ...layout, width: right, height: layout.height + 0.75 };
}
