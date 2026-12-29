import {
  PermissionError,
  TransportError,
  WebHidUnavailableError,
  isTypingOnly,
} from '@openkey/core';
import type { TransportMode } from '@openkey/core';
import { InputQueue } from './input-queue.js';
import type {
  HidCollection,
  HidDeviceGroup,
  HidInterfaceInfo,
  HidReportInfo,
  HidTransport,
} from './types.js';
import { interfaceLabel, maxReportSize } from './types.js';

/** Minimal structural view of the WebHID API so this module compiles without DOM lib quirks. */
type HidApi = HID;

export function getWebHid(): HidApi | undefined {
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  return nav && 'hid' in nav ? (nav as Navigator & { hid: HidApi }).hid : undefined;
}

export interface WebHidSupport {
  available: boolean;
  secureContext: boolean;
  reason?: string;
}

export function webHidSupport(): WebHidSupport {
  const secure =
    typeof globalThis.isSecureContext === 'boolean' ? globalThis.isSecureContext : false;
  if (!getWebHid()) {
    return {
      available: false,
      secureContext: secure,
      reason: secure
        ? 'This browser does not implement WebHID. Use Chrome, Edge, Opera or another Chromium-based browser.'
        : 'WebHID requires a secure context (HTTPS or http://localhost).',
    };
  }
  return { available: true, secureContext: secure };
}

function toReports(list: readonly HIDReportInfo[] | undefined): HidReportInfo[] {
  return (list ?? []).map((r) => ({
    reportId: r.reportId ?? 0,
    size: Math.ceil(
      (r.items ?? []).reduce((bits, it) => bits + (it.reportSize ?? 0) * (it.reportCount ?? 0), 0) /
        8,
    ),
  }));
}

function toCollection(c: HIDCollectionInfo): HidCollection {
  const out: HidCollection = {
    usagePage: c.usagePage ?? 0,
    usage: c.usage ?? 0,
    inputReports: toReports(c.inputReports),
    outputReports: toReports(c.outputReports),
    featureReports: toReports(c.featureReports),
  };
  const children = flattenChildren(c.children);
  if (children.length) out.children = children;
  return out;
}

/** Nested collections in descriptor order, flattened; each keeps only its own reports. */
function flattenChildren(list: readonly HIDCollectionInfo[] | undefined): HidCollection[] {
  return (list ?? []).flatMap((c) => {
    const { children, ...own } = toCollection(c);
    return [own, ...(children ?? [])];
  });
}

export function collectionsOf(device: HIDDevice): HidCollection[] {
  return (device.collections ?? []).map(toCollection);
}

export class WebHidTransport implements HidTransport {
  readonly info: HidInterfaceInfo;
  readonly label: string;
  private readonly queue = new InputQueue();
  private readonly onInput = (e: HIDInputReportEvent): void => {
    this.queue.push(
      new Uint8Array(e.data.buffer.slice(e.data.byteOffset, e.data.byteOffset + e.data.byteLength)),
    );
  };

  constructor(readonly device: HIDDevice) {
    this.info = { collections: collectionsOf(device) };
    this.label = interfaceLabel(this.info);
  }

  get opened(): boolean {
    return this.device.opened;
  }

  async open(): Promise<void> {
    if (!this.device.opened) {
      try {
        await this.device.open();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/permission|denied|NotAllowed/i.test(msg))
          throw new PermissionError(`Cannot open ${this.label}: ${msg}`, {}, { cause: e });
        throw new TransportError(
          `Cannot open ${this.label}: ${msg}. Another program may be using the keyboard.`,
          {},
          { cause: e },
        );
      }
    }
    this.queue.clear();
    this.device.addEventListener('inputreport', this.onInput);
  }

  async close(): Promise<void> {
    this.device.removeEventListener('inputreport', this.onInput);
    this.queue.clear();
    this.queue.cancelAll();
    if (this.device.opened) await this.device.close().catch(() => undefined);
  }

  async sendOutputReport(reportId: number, data: Uint8Array): Promise<void> {
    try {
      await this.device.sendReport(reportId, data as Uint8Array<ArrayBuffer>);
    } catch (e) {
      throw new TransportError(
        `sendReport failed on ${this.label}: ${String(e)}`,
        { reportId, length: data.length },
        { cause: e },
      );
    }
  }

  async sendFeatureReport(reportId: number, data: Uint8Array): Promise<void> {
    try {
      await this.device.sendFeatureReport(reportId, data as Uint8Array<ArrayBuffer>);
    } catch (e) {
      throw new TransportError(
        `sendFeatureReport failed on ${this.label}: ${String(e)}`,
        { reportId, length: data.length },
        { cause: e },
      );
    }
  }

  async receiveFeatureReport(reportId: number, length: number): Promise<Uint8Array> {
    let view: DataView;
    try {
      view = await this.device.receiveFeatureReport(reportId);
    } catch (e) {
      throw new TransportError(
        `receiveFeatureReport failed on ${this.label}: ${String(e)}`,
        { reportId },
        { cause: e },
      );
    }
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice();
    return stripFeatureReportId(bytes, reportId, length);
  }

  readInputReport(timeoutMs: number): Promise<Uint8Array | null> {
    return this.queue.next(timeoutMs);
  }

  drainInput(): void {
    this.queue.clear();
  }

  featureSize(reportId = 0): number {
    return maxReportSize(
      this.info.collections.flatMap((c) => c.featureReports),
      reportId,
    );
  }
}

/**
 * Normalises a raw `receiveFeatureReport` buffer to payload bytes only (without the report ID).
 *
 * Per the WebHID spec, numbered feature reports (`reportId !== 0`) always carry `reportId` at
 * byte 0. On macOS (`IOHIDDeviceGetReport`) and some Linux devices, short control transfers return
 * fewer than `expectedLength + 1` bytes (e.g. BY Tech `GET_INFO` returns 14 B and `GET_LED`
 * returns 136 B on a 519 B feature report), so byte 0 must be stripped whenever `reportId !== 0`
 * and `bytes[0] === reportId`, regardless of total length.
 *
 * For unnumbered reports (`reportId === 0`), only strip a leading `0x00` when the platform
 * returned `expectedLength + 1` bytes (Windows/hidapi prefix); never strip when `bytes.length <=
 * expectedLength`, because payload byte 0 can legitimately be `0x00`.
 */
export function stripFeatureReportId(
  bytes: Uint8Array,
  reportId: number,
  expectedLength: number,
): Uint8Array {
  if (reportId !== 0 && bytes.length > 0 && bytes[0] === reportId) {
    return bytes.subarray(1);
  }
  if (reportId === 0 && bytes.length === expectedLength + 1 && bytes[0] === 0) {
    return bytes.subarray(1);
  }
  return bytes;
}

/** Names keyboards give themselves over Bluetooth: "AK820 MAX BT5.0", "… BLE", "AULA-F99 5.0". */
const BLUETOOTH_NAME = /bluetooth|\bBLE\b|\bBT(?:[\s_-]?\d|$)|[\s_-][345]\.\d$/i;

/** Control pipe of the AJAZZ Windows-driver keyboards: their receivers do not have it. */
const CABLE_PAGE = 0xff13;

/**
 * Known identity hints. Bus type is authoritative when the platform reports it (Linux). The
 * interfaces, when given, settle identities a keyboard shares with a receiver. A name that only
 * sounds like Bluetooth counts when the device offers nothing but typing: there is no settings
 * channel to lose then, while a wired keyboard with an odd name stays configurable.
 */
export function transportHintFromIdentity(
  vendorId: number,
  productId: number,
  productName: string,
  interfaces: readonly HidInterfaceInfo[] = [],
): TransportMode {
  const name = productName.trim();
  const has = (page: (usagePage: number) => boolean) =>
    interfaces.some((i) => i.collections.some((c) => page(c.usagePage)));
  if (/dongle|receiver|2\.4g?|slipstream|\bomni\b/i.test(name)) return '2.4ghz';
  if (vendorId === 0x1a2c && productId === 0x8fff) return '2.4ghz';
  if (vendorId === 0x1a2c && productId === 0xa036 && /MAX\s*5\.0|bluetooth/i.test(name))
    return 'bluetooth';
  if (vendorId === 0x0c45 && (productId === 0xfdfd || (productId >= 0xfef8 && productId <= 0xfefd)))
    return '2.4ghz';
  // Several brands use this ID for receivers; the AJAZZ AK650 and AK832 Pro have it on the cable.
  if (vendorId === 0x05ac && productId === 0x024f)
    return name === 'AK650' || has((p) => p === CABLE_PAGE) ? 'usb' : '2.4ghz';
  // Bluetooth in the AJAZZ Windows driver, a receiver (with a settings channel) in the web driver.
  if (vendorId === 0x0c45 && productId === 0xfefe)
    return name === 'AJAZZ AK820MAX' || has((p) => p >= 0xff00) ? '2.4ghz' : 'bluetooth';
  if (vendorId === 0x3554 && productId === 0xfa09) return '2.4ghz';
  if (vendorId === 0x3554 && (productId === 0xfa07 || productId === 0xfa08)) return 'bluetooth';
  if (isTypingOnly(interfaces) && BLUETOOTH_NAME.test(name)) return 'bluetooth';
  return 'usb';
}

export class WebHidBackend {
  constructor(private readonly hid: HidApi = getWebHid() as HidApi) {
    if (!hid) throw new WebHidUnavailableError();
  }

  /** Opens the browser chooser. Filters are deliberately broad: detection happens afterwards. */
  async request(filters: HIDDeviceFilter[]): Promise<HidDeviceGroup[]> {
    let devices: HIDDevice[];
    try {
      devices = await this.hid.requestDevice({ filters });
    } catch (e) {
      throw new PermissionError(`Device request was rejected: ${String(e)}`, {}, { cause: e });
    }
    if (devices.length === 0) return [];
    // The chooser returns only one HID interface per pick on some platforms; include sibling
    // interfaces of the same physical device that were already granted.
    const granted = await this.hid.getDevices();
    return groupHidDevices(
      mergeUnique(
        devices,
        granted.filter((g) => devices.some((d) => sameDevice(d, g))),
      ),
    );
  }

  async granted(): Promise<HidDeviceGroup[]> {
    return groupHidDevices(await this.hid.getDevices());
  }

  onDisconnect(cb: (device: HIDDevice) => void): () => void {
    const h = (e: HIDConnectionEvent): void => cb(e.device);
    this.hid.addEventListener('disconnect', h);
    return () => this.hid.removeEventListener('disconnect', h);
  }

  onConnect(cb: (device: HIDDevice) => void): () => void {
    const h = (e: HIDConnectionEvent): void => cb(e.device);
    this.hid.addEventListener('connect', h);
    return () => this.hid.removeEventListener('connect', h);
  }
}

function sameDevice(a: HIDDevice, b: HIDDevice): boolean {
  return (
    a.vendorId === b.vendorId &&
    a.productId === b.productId &&
    a.productName.trim() === b.productName.trim()
  );
}

function mergeUnique(a: HIDDevice[], b: HIDDevice[]): HIDDevice[] {
  const out = [...a];
  for (const d of b) if (!out.includes(d)) out.push(d);
  return out;
}

export function groupHidDevices(devices: HIDDevice[]): HidDeviceGroup[] {
  const groups = new Map<string, HIDDevice[]>();
  for (const d of devices) {
    const cleanName = d.productName.trim();
    const key = `${d.vendorId}:${d.productId}:${cleanName}`;
    const list = groups.get(key) ?? [];
    if (!list.includes(d)) list.push(d);
    groups.set(key, list);
  }
  return [...groups.entries()].map(([key, list]) => {
    const first = list[0]!;
    const cleanName = first.productName.trim();
    const transports = new Map<HidInterfaceInfo, HIDDevice>();
    const interfaces = list.map((d) => {
      const info: HidInterfaceInfo = { collections: collectionsOf(d) };
      transports.set(info, d);
      return info;
    });
    return {
      key,
      identity: {
        vendorId: first.vendorId,
        productId: first.productId,
        productName: cleanName,
      },
      interfaces,
      backend: 'webhid' as const,
      hasDevice: (device: HIDDevice) => list.includes(device),
      transportHint: transportHintFromIdentity(
        first.vendorId,
        first.productId,
        cleanName,
        interfaces,
      ),
      async openInterface(iface: HidInterfaceInfo): Promise<HidTransport> {
        const dev = transports.get(iface);
        if (!dev) throw new TransportError('Interface does not belong to this device group');
        const t = new WebHidTransport(dev);
        await t.open();
        return t;
      },
    };
  });
}
