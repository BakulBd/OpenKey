import { Evidence, ProtocolError } from '@openkey/core';
import type { DeviceInfo, Rgb, StateStore } from '@openkey/core';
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
  CORSAIR_CUE_LED_MAP,
  CORSAIR_CUE_MODELS,
  CORSAIR_CUE_USAGE_PAGE,
  CORSAIR_VID,
  corsairCueModel,
  ledArrayFromMap,
} from './models.js';
import type { CorsairCueModel } from './models.js';

export const CORSAIR_CUE_PROTOCOL_ID = 'corsair-cue';
export const CORSAIR_CUE_BYTES = 64;

export const CueCmd = {
  WRITE: 0x07,
  READ: 0x0e,
  STREAM: 0x7f,
} as const;

export const CueProp = {
  FW_INFO: 0x01,
  SPECIAL_FUNC: 0x04,
  LIGHTING_CTRL: 0x05,
  SUBMIT_ZONES_24: 0x25,
  SUBMIT_KB_24: 0x28,
} as const;

const SOURCE = 'ckb-next and OpenRGB CorsairPeripheralController (GPL-2.0, facts only)';

export function findCorsairCueChannel(group: HidDeviceGroup): HidInterfaceInfo | undefined {
  const listed = !!corsairCueModel(group.identity.vendorId, group.identity.productId);
  return group.interfaces.find((iface) =>
    iface.collections.some((c) => {
      if (c.usagePage !== CORSAIR_CUE_USAGE_PAGE) return false;
      if (iface.sizesKnown === false) return listed;
      return c.outputReports.some((r) => r.reportId === 0 && r.size === CORSAIR_CUE_BYTES);
    }),
  );
}

/** Builds a 64-byte Corsair legacy CUE command payload (sent on report ID 0). */
export function cuePacket(bytes: readonly number[]): Uint8Array {
  const out = new Uint8Array(CORSAIR_CUE_BYTES);
  out.set(bytes.slice(0, CORSAIR_CUE_BYTES));
  return out;
}

/**
 * Corsair Legacy CUE direct per-key RGB driver (K70, K70 MK.2, K95, K65, K68, Strafe, K55).
 * Streams 24-bit per-channel R/G/B buffers (`0x7F` + `0x07 0x28`) and releases cleanly back to
 * onboard firmware lighting on disconnect or when "Keyboard's own lighting" is selected.
 */
export class CorsairCueDriver extends DirectLightingDriver {
  private firmware: string | null = null;

  constructor(
    group: HidDeviceGroup,
    iface: HidInterfaceInfo,
    private readonly model: CorsairCueModel,
    opts: { store: StateStore; open: (i: HidInterfaceInfo) => Promise<HidTransport> },
  ) {
    super(
      group,
      iface,
      {
        protocolId: CORSAIR_CUE_PROTOCOL_ID,
        protocolName: 'Corsair Legacy CUE (0xFFC2)',
        model: `Corsair ${model.model}`,
        leds: ledArrayFromMap(
          CORSAIR_CUE_LED_MAP,
          model.kind === 'k95-plat' || model.kind === 'k95' ? 168 : 144,
        ),
        size: model.size,
        rightMods: 'win',
        source: SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: true,
      },
      opts,
    );
  }

  override async connect(): Promise<void> {
    await super.connect();
    const t = this.tr();
    try {
      t.drainInput();
      await t.sendOutputReport(0, cuePacket([CueCmd.READ, CueProp.FW_INFO]));
      const reply = await t.readInputReport(500);
      if (reply && reply.length >= 21 && reply[0x14] === 0xc0) {
        this.firmware = `${reply[0x09]}.${reply[0x08]}`;
      }
    } catch {
      this.firmware = null;
    }
  }

  override async disconnect(): Promise<void> {
    if (this.t) await this.releaseControl().catch(() => undefined);
    await super.disconnect();
  }

  override async getDeviceInfo(): Promise<DeviceInfo> {
    const base = await super.getDeviceInfo();
    return {
      ...base,
      firmware: {
        version: this.firmware,
        source: this.firmware ? 'CUE GET_FW_INFO (0x0E 0x01)' : base.firmware.source,
        confidence: this.firmware ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
    };
  }

  protected async takeControl(): Promise<void> {
    const t = this.tr();
    if (
      this.model.kind === 'k55' ||
      this.model.kind === 'k95-plat' ||
      this.model.kind === 'k70-mk2' ||
      this.model.kind === 'k68'
    ) {
      await t.sendOutputReport(0, cuePacket([CueCmd.WRITE, CueProp.SPECIAL_FUNC, 0x02]));
    }
    await t.sendOutputReport(0, cuePacket([CueCmd.WRITE, CueProp.LIGHTING_CTRL, 0x02, 0x00, 0x03]));
  }

  protected override async releaseControl(): Promise<void> {
    const t = this.tr();
    await t.sendOutputReport(0, cuePacket([CueCmd.WRITE, CueProp.SPECIAL_FUNC, 0x01]));
    await t.sendOutputReport(0, cuePacket([CueCmd.WRITE, CueProp.LIGHTING_CTRL, 0x01]));
  }

  protected async sendFrame(frame: Rgb[]): Promise<void> {
    const t = this.tr();
    if (this.model.kind === 'k55') {
      const z0 = frame[CORSAIR_CUE_LED_MAP['A']!] ?? { r: 0, g: 0, b: 0 };
      const z1 = frame[CORSAIR_CUE_LED_MAP['H']!] ?? z0;
      const z2 = frame[CORSAIR_CUE_LED_MAP['Enter']!] ?? z0;
      await t.sendOutputReport(
        0,
        cuePacket([
          CueCmd.WRITE,
          CueProp.SUBMIT_ZONES_24,
          0x00,
          0x00,
          z0.r,
          z0.g,
          z0.b,
          z1.r,
          z1.g,
          z1.b,
          z2.r,
          z2.g,
          z2.b,
        ]),
      );
      return;
    }

    const total = this.model.kind === 'k95-plat' || this.model.kind === 'k95' ? 168 : 144;
    const tailLen = total - 120;
    const red = new Uint8Array(total);
    const grn = new Uint8Array(total);
    const blu = new Uint8Array(total);
    for (let i = 0; i < Math.min(frame.length, total); i++) {
      red[i] = frame[i]!.r;
      grn[i] = frame[i]!.g;
      blu[i] = frame[i]!.b;
    }

    const channels: readonly [number, Uint8Array, number][] = [
      [1, red, 1],
      [2, grn, 1],
      [3, blu, 2],
    ];
    for (const [ch, buf, finish] of channels) {
      await t.sendOutputReport(0, cuePacket([CueCmd.STREAM, 1, 60, 0, ...buf.subarray(0, 60)]));
      await t.sendOutputReport(0, cuePacket([CueCmd.STREAM, 2, 60, 0, ...buf.subarray(60, 120)]));
      await t.sendOutputReport(
        0,
        cuePacket([CueCmd.STREAM, 3, tailLen, 0, ...buf.subarray(120, 120 + tailLen)]),
      );
      await t.sendOutputReport(0, cuePacket([CueCmd.WRITE, CueProp.SUBMIT_KB_24, ch, 3, finish]));
    }
  }
}

const PROBE_OPS: ProbeOperation[] = [
  {
    level: 'handshake',
    op: 'output',
    collection: 'vendor 0xFFC2',
    reportId: 0,
    payloadPrefix: '0E 01',
    purpose: 'Read Corsair CUE firmware info (0x0E 0x01); read-only.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
  {
    level: 'handshake',
    op: 'input-read',
    collection: 'vendor 0xFFC2',
    reportId: 0,
    payloadPrefix: '',
    purpose: 'Read reply and verify keyboard device type 0xC0 at byte 0x14.',
    effect: 'none',
    evidence: Evidence.INFERRED,
  },
];

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  const ch = findCorsairCueChannel(ctx.group);
  const m = corsairCueModel(ctx.group.identity.vendorId, ctx.group.identity.productId);
  if (!ch || !m) {
    return {
      status: 'fail',
      confidence: Evidence.HYPOTHESIS,
      summary: 'No Corsair CUE channel',
      steps: [],
      facts: {},
    };
  }
  if (ctx.level !== 'handshake') {
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: 'Descriptor matches Corsair CUE (handshake skipped in passive mode).',
      steps: [],
      facts: { model: m.model },
    };
  }
  const t = await ctx.open(ch);
  try {
    t.drainInput();
    await t.sendOutputReport(0, cuePacket([CueCmd.READ, CueProp.FW_INFO]));
    const reply = await t.readInputReport(800);
    if (!reply || reply.length < 21 || reply[0x14] !== 0xc0) {
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'Did not answer Corsair CUE GET_FW_INFO with keyboard type 0xC0.',
        steps: [
          {
            name: 'GET_FW_INFO (0x0E 0x01)',
            status: 'fail',
            detail: reply
              ? `Device type byte 0x${(reply[0x14] ?? 0).toString(16)} != 0xC0`
              : 'Timeout',
          },
        ],
        facts: {},
      };
    }
    const fw = `${reply[0x09]}.${reply[0x08]}`;
    return {
      status: 'pass',
      confidence: Evidence.OBSERVED,
      summary: `Identified Corsair ${m.model} (CUE fw ${fw}).`,
      steps: [{ name: 'GET_FW_INFO (0x0E 0x01)', status: 'pass', detail: `type 0xC0, fw ${fw}` }],
      facts: { model: m.model, firmware: fw },
      identified: true,
    };
  } finally {
    await t.close().catch(() => undefined);
  }
}

export const corsairCueProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: CORSAIR_CUE_PROTOCOL_ID,
  name: 'Corsair Legacy CUE (K70, K95, K65, K68, Strafe, K55)',
  family: CORSAIR_CUE_PROTOCOL_ID,
  priority: 45,
  supportedDevices: CORSAIR_CUE_MODELS.map((m) => m.model).join(', '),
  supportedFirmware: 'Corsair Legacy CUE firmware (0xFFC2, 64-byte reports)',
  requiredUsagePages: [CORSAIR_CUE_USAGE_PAGE],
  requiredReports: ['output + input report 0 (64 B)'],
  evidence: [SOURCE],
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from ckb-next and OpenRGB CorsairPeripheralController (facts only). Tested against a simulated Corsair K70 RGB MK.2; untested on real hardware by OpenKey.',
    safety:
      'Direct volatile lighting only; never writes firmware, profiles, or reset commands. Releases control back to the keyboard on disconnect.',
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
      const m = corsairCueModel(group.identity.vendorId, group.identity.productId);
      return m
        ? { auto: true, reason: `listed Corsair CUE keyboard (${m.model}) on 0xFFC2` }
        : { auto: false, reason: 'not a listed Corsair CUE keyboard USB ID' };
    },
  },
  match(group) {
    const ch = findCorsairCueChannel(group);
    const m = corsairCueModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) {
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: [
          !m
            ? 'USB ID is not a listed Corsair Legacy CUE keyboard'
            : 'no 0xFFC2 64-byte output channel found',
        ],
      };
    }
    return {
      applicable: true,
      score: 90,
      reasons: [
        `Corsair ${m.model} (${CORSAIR_VID.toString(16)}:${m.productId.toString(16)}) on 0xFFC2`,
      ],
      rejections: [],
    };
  },
  probe,
  async createDriver(group, opts) {
    const ch = findCorsairCueChannel(group);
    const m = corsairCueModel(group.identity.vendorId, group.identity.productId);
    if (!ch || !m) throw new ProtocolError('Not a supported Corsair Legacy CUE keyboard.');
    return new CorsairCueDriver(group, ch, m, {
      store: opts.store,
      open: async (iface) => new LoggingTransport(await group.openInterface(iface), opts.log),
    });
  },
};
