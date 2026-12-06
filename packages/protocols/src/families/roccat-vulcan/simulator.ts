import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { ROCCAT_VID } from './constants.js';
import { roccatVulcanModel } from './models.js';

export class RoccatVulcanSimulator {
  readonly device: MockHidDevice;
  readonly ctrlReports: { reportId: number; data: Uint8Array }[] = [];
  readonly ledPackets: Uint8Array[] = [];
  directEnabled = false;
  lastModeReport: Uint8Array | null = null;
  firmwareCode = 122; // v1.22
  layoutCode = 0x01; // DE ISO

  constructor(
    identity: DeviceIdentity = {
      vendorId: ROCCAT_VID,
      productId: 0x2f4e,
      productName: 'ROCCAT Vulcan II',
    },
  ) {
    const m = roccatVulcanModel(identity.vendorId, identity.productId);
    const v2 = (m?.protocolVersion ?? 2) === 2;
    const ctrlUp = m?.ctrlUsagePage ?? 0xff01;
    const ledUp = m?.ledUsagePage ?? 0xff00;
    const infoReportId = v2 ? 0x09 : 0x0f;
    const directReportId = v2 ? 0x0e : 0x15;
    const modeReportId = v2 ? 0x11 : 0x0d;

    this.device = new MockHidDevice(identity, [
      {
        info: {
          interfaceNumber: 1,
          collections: [
            {
              usagePage: ctrlUp,
              usage: 0x01,
              inputReports: [],
              outputReports: [],
              featureReports: [
                { reportId: 0x04, size: v2 ? 3 : 2 },
                { reportId: infoReportId, size: v2 ? 8 : 7 },
                { reportId: directReportId, size: v2 ? 4 : 2 },
                { reportId: modeReportId, size: (m?.modePacketLength ?? 377) - 1 },
              ],
            },
          ],
        },
        behavior: {
          onFeatureGet: (id) => {
            if (id === 0x04) return new Uint8Array([0x01, 0x00, 0x00]);
            if (id === infoReportId) {
              const r = new Uint8Array(v2 ? 8 : 7);
              r[1] = this.firmwareCode;
              r[5] = this.layoutCode;
              return r;
            }
            return new Uint8Array(8);
          },
          onFeatureSet: (id, d) => {
            this.ctrlReports.push({ reportId: id, data: d.slice() });
            if (id === directReportId) this.directEnabled = (v2 ? d[1] : d[1]) === 1;
            if (id === modeReportId) this.lastModeReport = d.slice();
          },
        },
      },
      {
        info: {
          interfaceNumber: 3,
          collections: [
            {
              usagePage: ledUp,
              usage: 0x01,
              inputReports: [{ reportId: 0, size: 64 }],
              outputReports: [{ reportId: 0, size: 64 }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, d) => {
            this.ledPackets.push(d.slice());
          },
        },
      },
    ]);
  }
}
