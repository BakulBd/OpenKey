import { describe, expect, it } from 'vitest';
import { groupHidDevices, transportHintFromIdentity } from '@openkey/hid';

const device = (productName: string, pages: number[], ids: [number, number] = [0x1234, 0x5678]) =>
  ({
    vendorId: ids[0],
    productId: ids[1],
    productName,
    collections: pages.map((usagePage) => ({
      usagePage,
      usage: 1,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [],
    })),
  }) as unknown as HIDDevice;

const TYPING = [0x01, 0x0c];
const hint = (name: string, pages = TYPING) =>
  groupHidDevices([device(name, pages)])[0]!.transportHint;

describe('how a keyboard is connected, as far as its name tells', () => {
  it('recognises the names keyboards use over Bluetooth', () => {
    for (const name of [
      'AK820 MAX BT5.0',
      'RK-R75 BT5.0',
      'K61 BLE',
      'Bluetooth Keyboard',
      'X75 BT',
    ])
      expect(hint(name), name).toBe('bluetooth');
    expect(hint('AULA-F99 5.0')).toBe('bluetooth');
  });

  it('never locks a keyboard with a settings channel out because of its name', () => {
    expect(hint('TH80 BT5.0', [0x01, 0xff60])).toBe('usb');
  });

  it('does not read Bluetooth into ordinary names', () => {
    for (const name of ['AK820 MAX', 'USB Keyboard', 'Subtle 75', 'Keychron K2'])
      expect(hint(name), name).toBe('usb');
  });

  it('tells the ASUS Omni receiver from the wired Endorfy Omnis', () => {
    expect(transportHintFromIdentity(0x0b05, 0x1ace, 'ROG OMNI RECEIVER')).toBe('2.4ghz');
    expect(transportHintFromIdentity(0x0b05, 0x1ace, 'ROG Omni')).toBe('2.4ghz');
    expect(transportHintFromIdentity(0x3299, 0x0012, 'Endorfy Omnis')).toBe('usb');
  });

  it('tells AJAZZ cables from the receivers that share their USB ID', () => {
    const at = (name: string, ids: [number, number], pages: number[]) =>
      groupHidDevices([device(name, pages, ids)])[0]!.transportHint;
    const APPLE: [number, number] = [0x05ac, 0x024f];
    expect(at('AK650', APPLE, TYPING)).toBe('usb');
    expect(at('AK832', APPLE, [...TYPING, 0xff13])).toBe('usb');
    expect(at('Keyboard', APPLE, [...TYPING, 0xff60])).toBe('2.4ghz');
    // The receivers of AJAZZ's web driver, and the Bluetooth link of its Windows driver.
    for (const pid of [0xfef8, 0xfefa, 0xfefc, 0xfefd])
      expect(at('AJAZZ AK820MAX', [0x0c45, pid], TYPING)).toBe('2.4ghz');
    expect(at('AJAZZ AK820MAX', [0x0c45, 0xfefe], TYPING)).toBe('2.4ghz');
    expect(at('AK980', [0x0c45, 0xfefe], [...TYPING, 0xff60])).toBe('2.4ghz');
    expect(at('AK820', [0x0c45, 0xfefe], TYPING)).toBe('bluetooth');
  });
});
