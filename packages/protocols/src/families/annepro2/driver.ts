import { Evidence, ProtocolError } from '@openkey/core';
import type { Capabilities, PerKeyRgb, Rgb } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import type { DriverOptions } from '../../registry.js';
import { DirectLightingDriver } from '../common/direct-lighting.js';
import { encodeFrame } from './codec.js';
import { ANNEPRO2_PROTOCOL_ID, MODEL, SOURCE } from './constants.js';
import { annePro2Layout, leds } from './models.js';
import { AnnePro2Session } from './session.js';

export class AnnePro2Driver extends DirectLightingDriver {
  private readonly session: AnnePro2Session;

  constructor(group: HidDeviceGroup, iface: HidInterfaceInfo, opts: DriverOptions) {
    super(
      group,
      iface,
      {
        protocolId: ANNEPRO2_PROTOCOL_ID,
        protocolName: MODEL,
        model: MODEL,
        size: '60',
        layout: annePro2Layout(),
        leds,
        source: SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: false,
      },
      {
        store: opts.store,
        open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
      },
    );
    this.session = new AnnePro2Session(() => this.tr(), opts.sleep);
  }

  override getCapabilities(): Capabilities {
    const caps = super.getCapabilities();
    for (const cap of [caps.rgb, caps.perKeyRgb]) {
      cap.acknowledged = false;
      cap.note = 'The keyboard cannot report colours. OpenKey shows the last colours sent.';
    }
    return caps;
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    for (const index of Object.keys(colors)) {
      if (String(Number(index)) !== index || !leds[Number(index)])
        throw new ProtocolError('No LED at that position.');
    }
    // The frame takes a quarter of a second: what is remembered must be what was sent.
    await super.setPerKeyRgb(structuredClone(colors));
  }

  protected takeControl(): Promise<void> {
    // The frame itself selects direct lighting.
    return Promise.resolve();
  }

  protected sendFrame(frame: Rgb[]): Promise<void> {
    return this.session.send(encodeFrame(frame));
  }
}
