import { Evidence, ProtocolError } from '@openkey/core';
import type { Rgb, StateStore } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { DirectLightingDriver } from '../common/direct-lighting.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type {
  ProbeContext,
  ProbeOperation,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import {
  CORSAIR_BRAGI_LED_MAP,
  CORSAIR_BRAGI_MODELS,
  CORSAIR_BRAGI_USAGE_PAGE,
  CORSAIR_VID,
  corsairBragiModel,
  ledArrayFromMap,
} from './models.js';
import type { CorsairBragiModel } from './models.js';

export const CORSAIR_BRAGI_PROTOCOL_ID = 'corsair-bragi';
export const BRAGI_WRITE_WIRED = 0x08;
export const BRAGI_LED_SLOTS = 128;

export const BragiCmd = {
  SET: 0x01,
  GET: 0x02,
  STOP_TX: 0x05,
  BLK_W1: 0x06,
  BLK_WN: 0x07,
  START_TX: 0x0d,
} as const;

export const BragiReg = {
  MODE: 0x03,
  PID: 0x12,
  LAYOUT: 0x41,
} as const;

const SOURCE = 'OpenRGB CorsairPeripheralV2Controller (GPL-2.0, facts only)';

export function findCorsairBragiChannel(
  group: HidDeviceGroup,
): { iface: HidInterfaceInfo; payloadBytes: number } | undefined {
  const m = corsairBragiModel(group.identity.vendorId, group.identity.productId);
  for (const iface of group.interfaces) {
    for (const c of iface.collections) {
      if (c.usagePage !== CORSAIR_BRAGI_USAGE_PAGE) continue;
      if (iface.sizesKnown === false) {
        if (m) return { iface, payloadBytes: m.payloadBytes };
        continue;
      }
      const out = c.outputReports.find(
        (r) => r.reportId === 0 && (r.size === 64 || r.size === 128 || r.size === 1024),
      );
      if (out) return { iface, payloadBytes: out.size };
    }
  }
  return undefined;
}

export function bragiPacket(size: number, bytes: readonly number[]): Uint8Array {
  const out = new Uint8Array(size);
  out.set(bytes.slice(0, size));
  return out;
}

/**
 * Corsair V2 Bragi / AXON direct per-key RGB driver (K100, K70 RGB PRO / Core / TKL / Mini,
 * K65 Mini, K60 RGB PRO, K95 Platinum XT, K55 PRO, K57).
 * Includes a 25 s keep-alive so Bragi firmware does not revert to hardware lighting, and always
 * restores hardware render mode (`0x01`) on disconnect so onboard knobs/controls keep working.
 */
export class CorsairBragiDriver extends DirectLightingDriver {
  private readonly writeCmd: number;
  private lastFrameData: Rgb[] | null = null;
  private keepAlive: ReturnType<typeof setInterval> | null = null;

  constructor(
    group: HidDeviceGroup,
    iface: HidInterfaceInfo,
    private readonly model: CorsairBragiModel,
    private readonly payloadBytes: number,
    opts: { store: StateStore; open: (i: HidInterfaceInfo) => Promise<HidTransport> },
  ) {
    super(
      group,
      iface,
      {
        protocolId: CORSAIR_BRAGI_PROTOCOL_ID,
        protocolName: 'Corsair Bragi V2 / AXON (0xFF42)',
        model: `Corsair ${model.model}`,
        leds: ledArrayFromMap(CORSAIR_BRAGI_LED_MAP, BRAGI_LED_SLOTS),
        size: model.size,
        rightMods: 'fn',
        source: SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: true,
      },
      opts,
    );
    this.writeCmd = model.writeCmd ?? BRAGI_WRITE_WIRED;
  }

  private async send(
    bytes: readonly number[],
    expectReply = !this.model.skipReads,
  ): Promise<Uint8Array | null> {
    const t = this.tr();
    t.drainInput();
    await t.sendOutputReport(0, bragiPacket(this.payloadBytes, bytes));
    if (!expectReply) return null;
    return await t.readInputReport(150);
  }

  private stopKeepAlive(): void {
    if (this.keepAlive !== null) {
      clearInterval(this.keepAlive);
      this.keepAlive = null;
    }
  }

  override async disconnect(): Promise<void> {
    this.stopKeepAlive();
    this.lastFrameData = null;
    if (this.t) await this.releaseControl().catch(() => undefined);
    await super.disconnect();
  }

  protected async takeControl(): Promise<void> {
    await this.send([this.writeCmd, BragiCmd.SET, BragiReg.MODE, 0x00, 0x02]);
    await this.send([this.writeCmd, BragiCmd.GET, this.model.lightCtrlReg, 0x00, 0x00]);
  }

  protected override async releaseControl(): Promise<void> {
    this.stopKeepAlive();
    this.lastFrameData = null;
    await this.send([this.writeCmd, BragiCmd.SET, BragiReg.MODE, 0x00, 0x01]);
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    this.lastFrameData = frame.map((c) => ({ ...c }));
    await this.transmitFrame(this.lastFrameData);
    if (this.keepAlive === null) {
      this.keepAlive = setInterval(() => {
        if (this.t && this.lastFrameData) {
          void this.transmitFrame(this.lastFrameData).catch(() => this.stopKeepAlive());
        }
      }, 25_000);
      if (typeof this.keepAlive === 'object' && 'unref' in this.keepAlive) {
        this.keepAlive.unref();
      }
    }
  }

  private async transmitFrame(frame: Rgb[]): Promise<void> {
    const count = BRAGI_LED_SLOTS;
    let payload: Uint8Array;
    if (this.model.lightCtrl === 0x22) {
      payload = new Uint8Array(2 + count * 3);
      payload[0] = 0x12;
      payload[1] = 0x00;
      for (let i = 0; i < count; i++) {
        const c = frame[i] ?? { r: 0, g: 0, b: 0 };
        payload[2 + i * 3] = c.r;
        payload[2 + i * 3 + 1] = c.g;
        payload[2 + i * 3 + 2] = c.b;
      }
    } else {
      payload = new Uint8Array(count * 3);
      for (let i = 0; i < count; i++) {
        const c = frame[i] ?? { r: 0, g: 0, b: 0 };
        payload[i] = c.r;
        payload[count + i] = c.g;
        payload[count * 2 + i] = c.b;
      }
    }

    await this.send([this.writeCmd, BragiCmd.START_TX, 0x01, this.model.lightCtrl]);

    const firstCap = this.payloadBytes - 7;
    const firstLen = Math.min(payload.length, firstCap);
    const pkt1 = new Uint8Array(this.payloadBytes);
    pkt1[0] = this.writeCmd;
    pkt1[1] = BragiCmd.BLK_W1;
    pkt1[2] = 0x01;
    pkt1[3] = payload.length & 0xff;
    pkt1[4] = (payload.length >> 8) & 0xff;
    pkt1.set(payload.subarray(0, firstLen), 7);
    await this.send(Array.from(pkt1));

    const nextCap = this.payloadBytes - 3;
    let offset = firstLen;
    while (offset < payload.length) {
      const n = Math.min(payload.length - offset, nextCap);
      const pktN = new Uint8Array(this.payloadBytes);
      pktN[0] = this.writeCmd;
      pktN[1] = BragiCmd.BLK_WN;
      pktN[2] = 0x01;
      pktN.set(payload.subarray(offset, offset + n), 3);
      await this.tr().sendOutputReport(0, pktN);
      offset += n;
    }

    await this.send([this.writeCmd, BragiCmd.STOP_TX, 0x01, 0x00]);
  }
}

const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'vendor 0xFF42',
    reportId: 0,
    payloadPrefix: '08 02 41',
    purpose: 'Read Bragi physical layout register (0x41); read-only.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'vendor 0xFF42',
    reportId: 0,
    payloadPrefix: '',
    purpose: 'Read reply and verify status byte 0x00.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findCorsairBragiChannel(ctx.group);
  const m = corsairBragiModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
  if (!ch || !m) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No Corsair Bragi V2 channel',
      steps: [],
      facts: {},
    };
  }
  if (ctx.level !== 'handshake') {
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: 'Descriptor matches Corsair Bragi V2 (handshake skipped in passive mode).',
      steps: [],
      facts: { model: m.model },
    };
  }
  if (m.skipReads) {
    return {
      status: 'pass',
      confidence: Evidence.INFERRED,
      summary: `Identified Corsair ${m.model} (write-only Bragi variant).`,
      steps: [],
      facts: { model: m.model },
      identified: true,
    };
  }
  const t = await ctx.open(ch.iface);
  try {
    t.drainInput();
    await t.sendOutputReport(
      0,
      bragiPacket(ch.payloadBytes, [
        m.writeCmd ?? BRAGI_WRITE_WIRED,
        BragiCmd.GET,
        BragiReg.LAYOUT,
      ]),
    );
    const reply = await t.readInputReport(800);
    if (!reply || reply.length < 4 || reply[2] !== 0) {
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'Did not answer Bragi GET layout with status 0x00.',
        steps: [
          {
            name: 'Bragi GET layout (0x08 0x02 0x41)',
            status: 'fail',
            detail: reply ? `Status 0x${(reply[2] ?? 0xff).toString(16)}` : 'Timeout',
          },
        ],
        facts: {},
      };
    }
    return {
      status: 'pass',
      confidence: Evidence.OBSERVED,
      summary: `Identified Corsair ${m.model} (Bragi V2, layout ${reply[3]}).`,
      steps: [
        {
          name: 'Bragi GET layout (0x08 0x02 0x41)',
          status: 'pass',
          detail: `layout code ${reply[3]}`,
        },
      ],
      facts: { model: m.model, layoutCode: reply[3]! },
      identified: true,
    };
  } finally {
    await t.close().catch(() => undefined);
  }
}

export const corsairBragiProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: CORSAIR_BRAGI_PROTOCOL_ID,
  name: 'Corsair Bragi V2 / AXON (K100, K70 Pro/Core/Mini, K65 Mini, K60)',
  family: CORSAIR_BRAGI_PROTOCOL_ID,
  priority: 45,
  supportedDevices: CORSAIR_BRAGI_MODELS.map((m) => m.model).join(', '),
  supportedFirmware: 'Corsair Bragi V2 / AXON firmware (0xFF42, 64/128/1024-byte reports)',
  requiredUsagePages: [CORSAIR_BRAGI_USAGE_PAGE],
  requiredReports: ['output + input report 0 (64/128/1024 B)'],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from OpenRGB CorsairPeripheralV2Controller (facts only). Tested against a simulated Corsair K100 RGB Optical; untested on real hardware by OpenKey.',
    safety:
      'Volatile software direct lighting only; never flashes firmware or alters onboard profiles. Restores hardware render mode on disconnect so onboard knobs keep working.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: [
      'Volatile per-key and solid lighting only; colours are not saved to onboard flash.',
      'Keymaps and macros are not yet implemented.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  probePlan: {
    operations: PROBE_OPS,
    autoConsent(group) {
      const m = corsairBragiModel(group.identity.vendorId, group.identity.productId);
      return m
        ? { auto: true, reason: `listed Corsair Bragi V2 keyboard (${m.model}) on 0xFF42` }
        : { auto: false, reason: 'not a listed Corsair Bragi V2 keyboard USB ID' };
    },
  },
  match(group) {
    const ch = findCorsairBragiChannel(group);
    const m = corsairBragiModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [
          !m
            ? 'USB ID is not a listed Corsair Bragi V2 keyboard'
            : 'no 0xFF42 64/128/1024-byte output channel found',
        ],
      };
    }
    return {
      applicable: true,
      score: 90,
      reasons: [
        `Corsair ${m.model} (${CORSAIR_VID.toString(16)}:${m.productId.toString(16)}) on 0xFF42 (${ch.payloadBytes} B)`,
      ],
      rejections: [],
    };
  },
  probe,
  async createDriver(group, opts) {
    const ch = findCorsairBragiChannel(group);
    const m = corsairBragiModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) throw new ProtocolError('Not a supported Corsair Bragi V2 keyboard.');
    return new CorsairBragiDriver(group, ch.iface, m, ch.payloadBytes, {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    });
  },
};
