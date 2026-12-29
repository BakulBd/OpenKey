import { expect, it, vi } from 'vitest';
import {
  MemoryStateStore,
  collectBackup,
  compareDiagnostics,
  planRestore,
  restoreBackup,
  validateMacro,
} from '@openkey/core';
import { groupHidDevices } from '@openkey/hid';
import { connectKeyboard, createDefaultRegistry, sonixFeature } from '@openkey/protocols';
import { IdbStateStore, clearAll, listRecords, saveRecord } from '../../apps/web/src/state/db.js';
import { watchDisconnect } from '../../apps/web/src/state/disconnect.js';
import { noSleep } from '../helpers.js';

async function keyboard() {
  const sim = new sonixFeature.SonixFeatureSimulator();
  const { driver } = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  return driver;
}

it('rejects an old restore selection before writing to a different target', async () => {
  const driver = await keyboard();
  const backup = await collectBackup(driver);
  const info = await driver.getDeviceInfo();
  const plan = planRestore(backup, info, driver.getCapabilities());
  expect(plan.sections).toContain('perKeyRgb');
  plan.sections = ['perKeyRgb'];
  vi.spyOn(driver, 'getDeviceInfo').mockResolvedValue({ ...info, profileId: 'other' });
  const write = vi.spyOn(driver, 'setPerKeyRgb');
  await expect(restoreBackup(driver, backup, plan)).rejects.toThrow(/not compatible/);
  expect(write).not.toHaveBeenCalled();
});

it('recognises unplugged interfaces only in their own WebHID group', () => {
  const hid = (productName: string) => ({ vendorId: 1, productId: 2, productName }) as HIDDevice;
  const device = hid('One');
  const sibling = hid('One');
  const other = hid('Two');
  const [group] = groupHidDevices([device, sibling, other]);
  expect(group!.hasDevice?.(other)).toBe(false);
  expect(group!.hasDevice?.(sibling)).toBe(true);
});

it('ends only the session owning the disconnected port or HID handle', () => {
  const device = { vendorId: 1, productId: 2, productName: 'Board' } as HIDDevice;
  const [group] = groupHidDevices([device]);
  const port = new EventTarget();
  const hidSession = { group: group! };
  const serialSession = { group: { ...group!, hasDevice: undefined }, serialPort: port };
  type Active = typeof hidSession & { serialPort?: object };
  const ref: { current: Active | null } = { current: serialSession };
  const unplug = vi.fn(() => {
    ref.current = null;
  });
  let disconnect!: (device: HIDDevice) => void;
  const remove = vi.fn();
  const hid = {
    onDisconnect(callback: typeof disconnect) {
      disconnect = callback;
      return remove;
    },
  };
  const off = watchDisconnect(hid, port, ref, vi.fn(), unplug);
  ref.current = { ...serialSession, serialPort: new EventTarget() };
  port.dispatchEvent(new Event('disconnect'));
  expect(unplug).not.toHaveBeenCalled();
  ref.current = serialSession;
  disconnect(device);
  expect(ref.current).toBe(serialSession);
  port.dispatchEvent(new Event('disconnect'));
  expect(ref.current).toBeNull();

  ref.current = hidSession;
  port.dispatchEvent(new Event('disconnect'));
  disconnect({ ...device } as HIDDevice);
  expect(ref.current).toBe(hidSession);
  disconnect(device);
  expect(ref.current).toBeNull();
  expect(unplug).toHaveBeenCalledTimes(2);

  off();
  expect(remove).toHaveBeenCalledOnce();
  ref.current = serialSession;
  port.dispatchEvent(new Event('disconnect'));
  expect(ref.current).toBe(serialSession);
});

it('keeps saved mirrors and records independent of drafts with storage blocked', async () => {
  await clearAll();
  const store = new IdbStateStore();
  const data = { text: 'saved' };
  await store.set('key', data);
  await saveRecord({ id: 'a', name: 'note', kind: 'research-note', data });
  data.text = 'edit';
  const read = () => store.get<typeof data>('key');
  const list = () => listRecords<typeof data>('research-note');
  expect((await read())!.text).toBe('saved');
  expect((await list())[0]!.data.text).toBe('saved');
  (await read())!.text = 'another edit';
  (await list())[0]!.data.text = 'another edit';
  expect((await read())!.text).toBe('saved');
  expect((await list())[0]!.data.text).toBe('saved');
});

it('rejects a release followed by a press that leaves a key held', () => {
  const events = [false, true].map((down) => ({ type: 'key' as const, usage: 4, down }));
  const limits = { slots: 1, storageBytes: 100, minDelayMs: 1, maxDelayMs: 255 };
  expect(validateMacro({ index: 0, events }, limits)).not.toEqual([]);
  expect(validateMacro({ index: 0, events: events.reverse() }, limits)).toEqual([]);
});

it('detects a missing copy of a repeated diagnostic collection', () => {
  const c = {
    usagePage: '0xFF00',
    usage: null,
    inputReports: [],
    outputReports: [],
    featureReports: [],
  };
  const id = { vendorId: '0x0001', productId: '0x0002', productName: 'Board' };
  const a = { ...id, interfaces: [{ collections: [c, c] }] };
  const b = { ...id, interfaces: [{ collections: [c] }] };
  const diff = compareDiagnostics(a, b);
  expect(diff.sameDescriptors).toBe(false);
  expect(diff.collections.map((x) => x.side)).toEqual(['both', 'a']);
  expect(new Set(diff.collections.map((x) => x.signature)).size).toBe(2);
  expect(compareDiagnostics(b, a).collections.map((x) => x.side)).toEqual(['both', 'b']);
});
