import { maxReportSize } from '@openkey/hid';
import type { HidCollection, HidDeviceGroupInfo, HidInterfaceInfo } from '@openkey/hid';
import { CONFIG_USAGE_PAGES } from './constants.js';

/** Largest command frame OpenKey will send to an AA/55 command pipe. */
export const MAX_COMMAND_PACKET = 64;

/** QMK/VIA raw HID uses the same usage, so it counts only for keyboards AJAZZ's web driver lists. */
const isRawHid = (c: HidCollection) => c.usagePage === 0xff60 && c.usage === 0x61;

/**
 * A command pipe: one of the official usage pages with a small output report and an input report.
 * 4096-byte data pipes such as the AK820 MAX's FF68 are excluded: the official online driver has no
 * configuration for them.
 */
export function isAa55CommandCollection(c: HidCollection, listed = false): boolean {
  if (!CONFIG_USAGE_PAGES.includes(c.usagePage)) return false;
  if (isRawHid(c) && !listed) return false;
  // Every documented AA/55 device uses unnumbered reports (report ID 0, docs/protocol/sonix-aa55.md).
  // A numbered collection is a different protocol; framing AA/55 under its report ID would be a guess.
  if ([...c.outputReports, ...c.inputReports].some((r) => r.reportId !== 0)) return false;
  const out = maxReportSize(c.outputReports);
  return out > 8 && out <= MAX_COMMAND_PACKET && maxReportSize(c.inputReports) > 8;
}

export interface CommandChannel {
  iface: HidInterfaceInfo;
  collection: HidCollection;
}

/**
 * The interface to talk to. The official driver uses `collections[0]` of the chosen HIDDevice; a
 * listed keyboard may also have the channel further down, or on the raw-HID usage.
 */
export function commandChannel(
  group: Pick<HidDeviceGroupInfo, 'interfaces'>,
  listed = false,
): CommandChannel | undefined {
  const found: CommandChannel[] = [];
  for (const iface of group.interfaces)
    for (const [n, collection] of iface.collections.entries())
      if ((n === 0 || listed) && isAa55CommandCollection(collection, listed))
        found.push({ iface, collection });
  return found.find((c) => !isRawHid(c.collection)) ?? found[0];
}
