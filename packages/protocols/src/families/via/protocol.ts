import { Evidence, hex16, toHex } from '@openkey/core';
import { lookupCatalogAll } from '@openkey/devices/catalog';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroupInfo, HidReportInfo } from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import { RAW_USAGE, RAW_USAGE_PAGE, REPORT_SIZE, VIA_PROTOCOL_ID } from './constants.js';
import { ViaDriver } from './driver.js';
import { ViaSession } from './session.js';

const rawReport = (r: HidReportInfo) => r.size === REPORT_SIZE && r.reportId === 0;

function rawInterface(group: HidDeviceGroupInfo) {
  return group.interfaces.find((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === RAW_USAGE_PAGE &&
        c.usage === RAW_USAGE &&
        (i.sizesKnown === false ||
          (c.inputReports.some(rawReport) && c.outputReports.some(rawReport))),
    ),
  );
}

export const viaProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: VIA_PROTOCOL_ID,
  manifest: {
    version: '1.1.0',
    status: 'community',
    transports: { input: ['usb', 'bluetooth', '2.4ghz'], configuration: ['usb'] },
    verification:
      'Implemented from the VIA protocol in QMK (quantum/via.c). Tested against a firmware simulator; not yet run by OpenKey on a physical VIA keyboard.',
    safety:
      'Keymaps, macros and lighting are read back after every write. The keymap reset, EEPROM reset, macro reset and bootloader commands are never sent, and bootloader/erase keycodes are never offered for assignment.',
    provenance: [
      {
        source: 'public-specification',
        reference:
          'Keychron and NuPhy QMK variant matrices, VIA definitions and Keychron Launcher v2 (docs/protocol/via-profiles.md)',
        status: Evidence.OBSERVED,
      },
      {
        source: 'public-specification',
        reference: 'QMK quantum/via.h, via.c, dynamic_keymap.c, keycodes.h (GPL-2.0; facts only)',
        status: Evidence.OBSERVED,
      },
      {
        source: 'public-specification',
        reference: 'VIA definition specification (the-via/website docs/specification.md)',
        status: Evidence.OBSERVED,
      },
      {
        source: 'public-specification',
        reference:
          'vial-kb/vial-qmk quantum/vial.c and vial-gui (GPL-2.0; facts only): keyboard id, definition size and pages',
        status: Evidence.OBSERVED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Built-in ANSI RGB layouts require USB and matching VIA firmware. Other builds can load a VIA or QMK definition, use Vial, or specify a matrix grid.',
      'Generic QMK lighting names can vary by firmware. Built-in USB profiles use manufacturer effect lists.',
      'Knob rotation requires an encoder map. Keychron wireless sleep requires a compatible Max profile and Launcher v2 over USB.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'VIA (QMK raw HID): any keyboard with VIA or Vial firmware',
  family: 'qmk-via',
  priority: 60,
  supportedDevices:
    'Keyboards running QMK with VIA enabled (Keychron, GMMK Pro, many custom boards) and Vial firmware',
  supportedFirmware: 'VIA protocol 0x0009 and later (keycodes v1 and v2)',
  requiredUsagePages: [RAW_USAGE_PAGE],
  requiredReports: ['FF60:0061 input and output 32B'],
  evidence: ['QMK quantum/via.c', 'QMK raw HID documentation', 'VIA definition specification'],
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF60:0061',
        reportId: 0,
        payloadPrefix: '01',
        purpose:
          'VIA id_get_protocol_version: read-only, the first command every VIA client sends.',
        effect: 'none',
        evidence: Evidence.OBSERVED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF60:0061',
        reportId: 0,
        payloadPrefix: '',
        purpose: 'Answer echoes 01 followed by the 16-bit protocol version.',
        effect: 'none',
        evidence: Evidence.OBSERVED,
      },
    ],
    // Vendor firmware reuses FF60:0061 (the AK820 receiver does). For an identity the catalogue
    // assigns to another family, the VIA query waits for consent: a board flashed with QMK keeps
    // its USB identity, so VIA stays possible, but nothing is sent to stock firmware unasked.
    autoConsent: (group) => {
      const others = lookupCatalogAll(group.identity).filter((e) => e.family !== 'qmk-via');
      return others.length
        ? {
            auto: false,
            reason: `this USB identity is catalogued as ${others[0]!.family}; VIA only if the board runs QMK/VIA firmware`,
          }
        : {
            auto: true,
            reason: 'public specification: FF60:0061 is QMK raw HID and the query is read-only',
          };
    },
  },
  match(group): CandidateMatch {
    const i = rawInterface(group);
    // The AK820 2.4 GHz receiver also exposes FF60 (afonsusousa/mrworldwide); leave it to sonix-dongle.
    const dongle =
      /dongle|2\.4g/i.test(group.identity.productName) || group.identity.productId === 0xfdfd;
    return i && !dongle
      ? {
          applicable: true,
          score: 70,
          reasons: ['QMK raw HID collection FF60:0061 (VIA)'],
          rejections: [],
        }
      : {
          applicable: false,
          score: 0,
          reasons: [],
          rejections: [dongle ? 'receiver identity' : 'no bidirectional FF60:0061 raw HID channel'],
        };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    if (ctx.level !== 'handshake')
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'Descriptor signature only.',
        steps: [],
        facts: {},
      };
    const iface = rawInterface(ctx.group)!;
    const s = new ViaSession(await ctx.open(iface));
    const version = await s.protocolVersion().catch(() => null);
    const ok = version !== null;
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.VERIFIED : Evidence.HYPOTHESIS,
      summary: ok ? `VIA protocol version ${hex16(version!)}` : 'No VIA answer',
      steps: [
        {
          name: 'VIA id_get_protocol_version',
          status: ok ? 'pass' : 'fail',
          detail: ok ? 'answered' : 'no answer',
          ...(ok ? { raw: toHex(Uint8Array.of(version! >> 8, version! & 0xff)) } : {}),
        },
      ],
      facts: { viaVersion: version },
      identified: ok,
    };
  },
  async createDriver(group, opts) {
    const iface = rawInterface(group);
    if (!iface) throw new Error('VIA raw HID interface missing');
    return new ViaDriver(group, iface, {
      store: opts.store,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
    });
  },
};
