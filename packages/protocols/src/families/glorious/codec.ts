import type { HidCollection, HidDeviceGroupInfo } from '@openkey/hid';
import { CHANNELS } from './constants.js';
import { gloriousModel } from './models.js';
import type { Board } from './models.js';

function accepts(c: HidCollection, channel: Board['channel']) {
  const spec = CHANNELS[channel];
  if (c.usagePage !== spec.page || c.usage !== spec.usage) return false;
  const reports = c[spec.kind].filter((r) => r.reportId === spec.report);
  if (reports.length !== 1) return false;
  const { size } = reports[0]!;
  if (channel === 'eternal') return size === 63;
  return Number.isInteger(size) && size >= 63 && size <= 1023;
}

export function identify(group: HidDeviceGroupInfo) {
  const { vendorId, productId } = group.identity;
  const board = gloriousModel(vendorId, productId);
  if (!board || group.transportHint === 'bluetooth' || group.transportHint === '2.4ghz')
    return undefined;

  const channels = group.interfaces.flatMap((iface) =>
    iface.collections.flatMap((root) =>
      [root, ...(root.children ?? [])].map((c) => ({ iface, c })),
    ),
  );
  // The Numpad shares a USB number with the GMK87 receiver. Leave FF1C to existing drivers.
  if (vendorId === 0x320f && channels.some(({ c }) => c.usagePage === 0xff1c)) return undefined;
  const matches = channels.filter(
    ({ iface, c }) => iface.sizesKnown !== false && accepts(c, board.channel),
  );
  if (matches.length === 1) {
    const { iface, c } = matches[0]!;
    const spec = CHANNELS[board.channel];
    return { board, iface, size: c[spec.kind].find((r) => r.reportId === spec.report)!.size };
  }
  return undefined;
}
