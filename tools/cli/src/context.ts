import { createInterface } from 'node:readline/promises';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  DeviceNotFoundError,
  PacketLog,
  formatPacket,
  guardWrites,
  isDebugEnabled,
} from '@openkey/core';
import type { KeyboardDriver, StateStore } from '@openkey/core';
import {
  FileStateStore,
  defaultStateDir,
  enumerateLinux,
  enumerateNodeHid,
} from '@openkey/hid-node';
import type { HidDeviceGroup } from '@openkey/hid';
import { CATALOG } from '@openkey/devices/catalog';
import { connectKeyboard, createDefaultRegistry } from '@openkey/protocols';
import type { DetectionReport, ProbeLevel } from '@openkey/protocols';

/**
 * Vendor IDs of every catalogued keyboard and receiver. 0x05AC is Apple's; see BORROWED_APPLE_IDS.
 * Boards running QMK/VIA or Vial are found by their raw HID page (FF60), whatever their vendor ID.
 */
export const FAMILY_VENDOR_IDS = [...new Set(CATALOG.map((e) => e.vendorId))];
/** Product IDs keyboard makers use with Apple's vendor ID. */
const BORROWED_APPLE_IDS = new Set(
  CATALOG.filter((e) => e.vendorId === 0x05ac).map((e) => e.productId),
);
const VIA_PAGE = 0xff60;

export interface GlobalFlags {
  device?: string;
  protocol?: string;
  profile?: string;
  level?: ProbeLevel;
  /** Adapter ids whose identification handshake the user allowed (--allow-probe). */
  consent: string[];
  json: boolean;
  verbose: boolean;
  yes: boolean;
  experimental: boolean;
  debug: boolean;
}

/**
 * AK820-family devices on this machine. Linux reads sysfs (interface numbers, endpoints, report
 * sizes, bcdDevice); macOS and Windows use hidapi's enumeration through node-hid, which reports
 * usage pages but not report sizes, so identification relies on the documented handshake there.
 */
export async function listGroups(): Promise<HidDeviceGroup[]> {
  const groups: HidDeviceGroup[] =
    process.platform === 'linux' ? await enumerateLinux() : await enumerateNodeHid();
  return groups.filter((g) => {
    const via = g.interfaces.some((i) => i.collections.some((c) => c.usagePage === VIA_PAGE));
    if (via) return true;
    if (!FAMILY_VENDOR_IDS.includes(g.identity.vendorId)) return false;
    // Real Apple products are left alone; these are the product IDs other makers use with its VID.
    return g.identity.vendorId !== 0x05ac || BORROWED_APPLE_IDS.has(g.identity.productId);
  });
}

export async function pickGroup(flags: GlobalFlags): Promise<HidDeviceGroup> {
  const groups = await listGroups();
  if (groups.length === 0) throw new DeviceNotFoundError();
  if (!flags.device) {
    // Prefer a group whose descriptors look configurable (has a vendor page with feature/output).
    return (
      groups.find((g) =>
        g.interfaces.some((i) =>
          i.collections.some((c) => c.usagePage >= 0xff00 && c.usagePage !== 0xffff),
        ),
      ) ?? groups[0]!
    );
  }
  const byIndex = Number(flags.device);
  if (Number.isInteger(byIndex) && groups[byIndex]) return groups[byIndex]!;
  const g = groups.find(
    (x) => x.key.includes(flags.device!) || x.identity.productName === flags.device,
  );
  if (!g) throw new DeviceNotFoundError(`No device matches "${flags.device}"`);
  return g;
}

export function makeLog(flags: GlobalFlags): PacketLog {
  const log = new PacketLog();
  if (flags.debug || isDebugEnabled())
    log.subscribe((r) => process.stderr.write(`${formatPacket(r)}\n`));
  return log;
}

export function stateStore(): StateStore {
  return new FileStateStore();
}

export async function connect(flags: GlobalFlags): Promise<{
  driver: KeyboardDriver;
  detection: DetectionReport;
  log: PacketLog;
  group: HidDeviceGroup;
}> {
  const group = await pickGroup(flags);
  const log = makeLog(flags);
  const res = await connectKeyboard(group, {
    registry: createDefaultRegistry(),
    level: flags.level ?? 'handshake',
    log,
    store: stateStore(),
    ...(flags.protocol ? { protocolId: flags.protocol } : {}),
    consent: flags.consent,
    allowExperimental: flags.experimental,
  });
  if (flags.profile) {
    try {
      if (res.driver.confirmProfile) res.driver.confirmProfile(flags.profile);
      else if (res.driver.chooseModel)
        await res.driver.chooseModel(flags.profile === 'none' ? null : flags.profile);
      else throw new Error('This keyboard does not offer a profile choice.');
    } catch (e) {
      await res.driver.disconnect().catch(() => undefined);
      throw e;
    }
  }
  // The CLI applies the same write policy as the web app: unverified writes need --experimental.
  const driver = guardWrites(res.driver, () => ({
    simulated: false,
    experimentalEnabled: flags.experimental,
  }));
  return { ...res, driver, group };
}

export async function confirm(flags: GlobalFlags, question: string): Promise<boolean> {
  if (flags.yes) return true;
  if (!process.stdin.isTTY) {
    console.error(`${question}\nRefusing to write without confirmation; pass --yes.`);
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question(`${question} [y/N] `);
  rl.close();
  return /^y(es)?$/i.test(a.trim());
}

export async function writeJsonFile(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function backupDir(): string {
  return path.join(defaultStateDir(), 'backups');
}
