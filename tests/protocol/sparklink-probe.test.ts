import { describe, expect, it } from 'vitest';
import { PacketLog, PermissionError } from '@openkey/core';
import { sparkLink } from '@openkey/protocols';

describe('SparkLink probe errors', () => {
  it('keeps access-failure codes so Linux hidraw guidance shows', async () => {
    const sim = new sparkLink.SparkLinkSimulator({
      vendorId: 0x1ca2,
      productId: 0x1616,
      productName: 'RK-C68HEV2',
      manufacturer: 'Royal Kludge',
    });
    const group = sim.device.group();
    const denied = {
      ...group,
      openInterface: async () => {
        throw new PermissionError('HID device cannot be opened: /dev/hidraw3 (EACCES)');
      },
    };
    const probe = await sparkLink.sparkLinkProtocol.probe({
      group: denied,
      level: 'handshake',
      log: new PacketLog(),
      open: denied.openInterface,
    });
    expect(probe.status).toBe('error');
    expect(probe.facts.errorCode).toBe('PERMISSION');
  });
});
