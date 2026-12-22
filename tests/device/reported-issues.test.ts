import { describe, expect, it } from 'vitest';
import { MockHidDevice } from '@openkey/hid';
import type { HidCollection, HidReportInfo } from '@openkey/hid';
import { byTechV3, createDefaultRegistry } from '@openkey/protocols';

/**
 * The descriptors owners posted on GitHub, in the format of the issue text:
 * `usagePage:usage in[id:bytes] out[…] feature[…]`, one collection per line.
 */
const REPORTED: [issue: string, id: string, product: string, interfaces: string, family: string][] =
  [
    [
      '#13',
      '0416:C345',
      'Gaming Keyboard',
      `0x000C:0x0001 in[2:3B] out[] feature[]
       0x0001:0x0002 in[] out[] feature[]
       0xFF1B:0x0091 in[1:63B] out[1:63B] feature[]`,
      'winbond-lighting',
    ],
    [
      '#18',
      '3554:FA07',
      'AULA-F99 5.0',
      `0xFF02:0x0002 in[19:19B] out[19:19B] feature[]
       0x000C:0x0001 in[3:2B] out[] feature[]`,
      'aula-receiver',
    ],
    [
      '#19',
      '258A:010C',
      'Gaming Keyboard',
      `0x000C:0x0001 in[2:2B] out[] feature[]
       0xFF00:0x0001 in[3:3B] out[] feature[]
       0xFF00:0x0001 in[] out[] feature[5:5B]
       0xFF00:0x0001 in[6:7B] out[] feature[6:519B]`,
      'by-tech',
    ],
    [
      '#20',
      '1A2C:8FFF',
      '2.4 Wireless Device',
      `0x000C:0x0001 in[3:2B] out[] feature[]
       0xFF01:0xFF01 in[6:3B] out[] feature[]
       0xFF02:0x0002 in[0:64B] out[0:64B] feature[]`,
      'crs-aa55cc33',
    ],
    [
      '#22',
      '3434:0E80',
      'Keychron K8 HE',
      `0x0001:0x0004 in[0:8B] out[] feature[]
       0xFF60:0x0061 in[0:32B] out[0:32B] feature[]
       0x000C:0x0001 in[4:2B] out[] feature[]`,
      'qmk-via',
    ],
  ];

const reports = (text: string): HidReportInfo[] =>
  [...text.matchAll(/(\d+):(\d+)B/g)].map((m) => ({ reportId: Number(m[1]), size: Number(m[2]) }));

function collection(line: string): HidCollection {
  const m = /(0x\w+):(0x\w+) in\[(.*?)\] out\[(.*?)\] feature\[(.*?)\]/.exec(line)!;
  return {
    usagePage: Number(m[1]),
    usage: Number(m[2]),
    inputReports: reports(m[3]!),
    outputReports: reports(m[4]!),
    featureReports: reports(m[5]!),
  };
}

function reported(id: string, productName: string, text: string) {
  const [vendorId, productId] = id.split(':').map((h) => parseInt(h, 16)) as [number, number];
  return new MockHidDevice(
    { vendorId, productId, productName },
    text.split('\n').map((line) => ({ info: { collections: [collection(line)] }, behavior: {} })),
  );
}

describe('keyboards reported on GitHub', () => {
  it.each(REPORTED)('%s: %s "%s" finds its adapter', async (_issue, id, name, text, family) => {
    const device = reported(id, name, text);
    const found = await createDefaultRegistry().detect(device.group(), { level: 'descriptor' });
    expect(found.selected?.protocolId).toBe(family);
    expect(found.ambiguous).toBe(false);
    // Looking at descriptors sends nothing.
    expect(device.traffic).toEqual([]);
  });

  // Over 2.4 GHz macOS shows this receiver without a configuration channel, so no adapter may claim
  // it. OpenKey names the keyboard; its settings need the cable.
  it('#8: 05AC:024F "AULA-NOVA75-2" is named, not driven, on a link without a channel', async () => {
    const device = reported(
      '05AC:024F',
      'AULA-NOVA75-2',
      `0x0001:0x0002 in[] out[] feature[]
       0x000C:0x0001 in[8:2B] out[] feature[]
       0x000C:0x0001 in[17:1B] out[] feature[]
       0x0001:0x000E in[9:8B] out[] feature[]`,
    );
    const found = await createDefaultRegistry().detect(device.group(), { level: 'descriptor' });
    expect(found.selected ?? null).toBeNull();
    expect(found.catalog).toMatchObject({ brand: 'AULA' });
  });

  it('#16: Dareu COOL 68 (372E:1083) finds its adapter', () => {
    // The report has no descriptor; the identity and channel come from Dareu's own web driver.
    const device = new byTechV3.ByTechV3Simulator().device;
    expect(device.identity).toMatchObject({ vendorId: 0x372e, productId: 0x1083 });
    expect(byTechV3.byTechV3Protocol.match(device.group()).applicable).toBe(true);
  });
});
