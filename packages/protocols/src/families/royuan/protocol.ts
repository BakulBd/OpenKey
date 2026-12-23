import { Evidence, toHex } from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidCollection, HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import { Cmd, REPORT_BYTES, ROYUAN_PROTOCOL_ID, USAGES, USAGE_PAGE } from './constants.js';
import { RoyuanDriver, RoyuanSession, deviceIdOf } from './driver.js';

const isChannel = (c: HidCollection) =>
  c.usagePage === USAGE_PAGE &&
  (USAGES as readonly number[]).includes(c.usage) &&
  c.featureReports.some((r) => r.reportId === 0 && r.size === REPORT_BYTES);

export function findChannel(g: HidDeviceGroup): HidInterfaceInfo | undefined {
  return g.interfaces.find((i) => i.collections.some(isChannel));
}

export const royuanProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: ROYUAN_PROTOCOL_ID,
  manifest: {
    version: '0.2.0',
    status: 'community',
    transports: { input: ['usb', '2.4ghz', 'bluetooth'], configuration: ['usb'] },
    verification:
      'Written from ROYUAN’s own web driver and sharkfin’s hardware-tested notes, and tested on a simulator with every listed board. Not yet run by OpenKey on a ROYUAN keyboard.',
    safety:
      'Identification is two reads (asked first). Every write is read back: lighting, key maps, Fn layers, macros, per-key colours, sleep and debounce times, and actuation with Rapid Trigger on magnetic boards. A listed keyboard only gets what the maker’s app has for it; Fn keys are never replaced. Reset, erase and boot opcodes are refused by the packet builder.',
    provenance: [
      {
        source: 'official-driver',
        reference:
          'ROYUAN’s own web driver iotdriver.qmk.top, version 2.1.105 (facts only): list of 1,221 device numbers with key drawing, factory key and Fn tables, light effects and features; both command sets; Fn-layer, macro, per-key colour, sleep, debounce and magnetic-switch commands',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'github.com/dniminenn/sharkfin docs/PROTOCOL.md (GPL-3.0; facts only, [HW]-marked sections)',
        status: Evidence.INFERRED,
      },
      {
        source: 'official-driver',
        reference:
          'RK web driver drive.rkgaming.com, ROYUAN (RongYuan) module (facts only): gen2 opcodes, key-map write 0x0A, checksum, key-code encoding with modifier combinations',
        status: Evidence.INFERRED,
      },
      {
        source: 'official-driver',
        reference:
          'Official MonsGeek / Akko web driver web.monsgeek.com (facts only): commands 0xE5 and 0x65 for actuation, Rapid Trigger and key mode of magnetic boards',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'A keyboard the maker’s app does not list gets lighting, its key map and, on gen2, actuation; its keys are drawn as a grid and labelled by what they type.',
      '23 listed boards use other key commands, and 9 scale their distances by the version of a radio chip: those parts stay untouched.',
      'Dynamic keystroke, mod-tap and snap keys of magnetic boards are kept but not edited. Report rate and the screen are not written.',
      'USB cable only; the 2.4 GHz receiver relays packets with its own protocol.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'ROYUAN protocol (MonsGeek, Akko, Attack Shark, Epomaker, magnetic AJAZZ …)',
  family: ROYUAN_PROTOCOL_ID,
  priority: 45,
  supportedDevices:
    'Keyboards with the ROYUAN vendor collection FFFF:0002 / FFFF:0001 and a 64-byte feature report, mostly USB VID 3151 or 0461; 1,221 of them by their device number',
  supportedFirmware: 'yc500 and gen2 / RY5088 command sets',
  requiredUsagePages: [USAGE_PAGE],
  requiredReports: ['FFFF:0002 feature id0 64B'],
  evidence: ['ROYUAN web driver iotdriver.qmk.top', 'dniminenn/sharkfin docs/PROTOCOL.md'],
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'feature-set',
        collection: 'FFFF:0002',
        reportId: 0,
        payloadPrefix: '8F',
        purpose: 'Identify: asks for the vendor model record; a read.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'feature-get',
        collection: 'FFFF:0002',
        reportId: 0,
        payloadPrefix: '',
        purpose: 'Reply: 8F, record number (u32 LE).',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent: () => ({
      auto: false,
      reason: 'one read request (identify 0x8F); asked first until verified on hardware',
    }),
  },
  match(group): CandidateMatch {
    const ch = findChannel(group);
    if (!ch)
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['no FFFF:0001/0002 collection with a 64-byte feature report'],
      };
    const reasons = [
      'vendor collection FFFF:0002 (or 0001) with a 64-byte feature report (ROYUAN)',
    ];
    let score = 35;
    if (group.identity.vendorId === 0x3151 || group.identity.vendorId === 0x0461) {
      score += 5;
      reasons.push(
        `vendor ID ${group.identity.vendorId.toString(16).toUpperCase().padStart(4, '0')} (common for ROYUAN boards, not proof)`,
      );
    }
    return { applicable: true, score, reasons, rejections: [] };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const ch = findChannel(ctx.group);
    if (!ch)
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary: 'Channel missing',
        steps: [],
        facts: {},
      };
    if (ctx.level !== 'handshake')
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'Descriptor signature only.',
        steps: [],
        facts: {},
      };
    const s = new RoyuanSession(await ctx.open(ch));
    const r = await s.query([Cmd.IDENTIFY]).catch(() => null);
    const id = r ? deviceIdOf(r) : 0;
    const ok = !!r && id !== 0;
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.OBSERVED : Evidence.HYPOTHESIS,
      summary: ok ? `ROYUAN identify answered: device record ${id}` : 'No ROYUAN identify answer',
      steps: [
        {
          name: 'identify (8F)',
          status: ok ? 'pass' : 'fail',
          detail: ok ? `record ${id}` : 'no answer or an echo of the request',
          ...(r ? { raw: toHex(r.subarray(0, 12)) } : {}),
        },
      ],
      facts: { deviceId: id },
      identified: ok,
    };
  },
  async createDriver(group, opts) {
    const ch = findChannel(group);
    if (!ch) throw new Error('ROYUAN channel missing');
    return new RoyuanDriver(group, ch, Number(opts.probe?.facts.deviceId ?? 0), {
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
      store: opts.store,
      ...(opts.cmdDelayMs !== undefined ? { delayMs: opts.cmdDelayMs } : {}),
      ...(opts.sleep ? { sleep: opts.sleep } : {}),
    });
  },
};
