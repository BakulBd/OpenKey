import { Evidence, hex16, toHex, ProtocolError, TimeoutError } from '@openkey/core';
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
import { heBoard, inspectHe } from './keychron-he.js';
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
    version: '1.2.0',
    status: 'community',
    transports: { input: ['usb', 'bluetooth', '2.4ghz'], configuration: ['usb'] },
    verification:
      'Implemented from the VIA protocol in QMK (quantum/via.c). Tested against a firmware simulator; not yet run by OpenKey on a physical VIA keyboard.',
    safety:
      'Keymaps, macros, lighting and Keychron HE travel settings are read back after every write. The keymap reset, EEPROM reset, macro reset and bootloader commands are never sent, and bootloader/erase keycodes are never offered for assignment.',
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
      'Keychron and Lemokey HE magnetic settings require USB and Launcher analog format 4. Keymaps, macros and lighting require a separate VIA reply.',
      'Built-in ANSI RGB layouts require USB and matching VIA firmware. Other builds can load a VIA or QMK definition, use Vial, or specify a matrix grid.',
      'Generic QMK lighting names can vary by firmware. Built-in USB profiles use manufacturer effect lists.',
      'Knob rotation requires an encoder map. Keychron wireless sleep requires a compatible Max profile and Launcher v2 over USB.',
    ],
    fixtures: ['fixtures/diagnostics/keychron-k8-he-3434-0e80.json'],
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
      ...['A0', 'A2', 'A3', 'A9 01', 'A9 10'].map(
        (payloadPrefix) =>
          ({
            level: 'handshake',
            op: 'output',
            collection: 'FF60:0061',
            reportId: 0,
            payloadPrefix,
            purpose:
              'Keychron and Lemokey HE over USB only, after VIA timeout or refusal. Read Launcher version, flags, OS switch, analog version and profile dimensions.',
            effect: 'none',
            evidence: Evidence.OBSERVED,
          }) as const,
      ),
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF60:0061',
        reportId: 0,
        payloadPrefix: '',
        purpose: 'Answer echoes the command and returns its version or capabilities.',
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
            reason: heBoard(group)
              ? 'Keychron HE over USB supports read-only VIA and Keychron Launcher identification.'
              : 'public specification: FF60:0061 is QMK raw HID and the query is read-only',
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
          reasons: [
            heBoard(group)
              ? 'Keychron HE raw HID collection FF60:0061 (VIA or Launcher)'
              : 'QMK raw HID collection FF60:0061 (VIA)',
          ],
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
    const s = ViaSession.forDevice(await ctx.open(iface), ctx.group);
    const steps: ProbeResult['steps'] = [];
    const name = 'VIA id_get_protocol_version';
    try {
      const version = await s.protocolVersion(() =>
        steps.push({ name, status: 'info', detail: 'Timed out. Retrying once.' }),
      );
      steps.push({
        name,
        status: 'pass',
        detail: 'answered',
        raw: toHex(Uint8Array.of(version >> 8, version & 0xff)),
      });
      return {
        status: 'pass',
        confidence: Evidence.VERIFIED,
        summary: `VIA protocol version ${hex16(version)}`,
        steps,
        facts: { viaVersion: version },
        identified: true,
      };
    } catch (error) {
      // Preserve transport and permission failures so the connection screen can explain them.
      if (!(error instanceof TimeoutError || error instanceof ProtocolError)) throw error;
      steps.push({ name, status: 'fail', detail: error.message });
      let summary = error.message;
      if (s.he && (error instanceof TimeoutError || error.details.unhandled)) {
        const launcher = 'Keychron Launcher v2 and analog matrix v4';
        try {
          const info = await inspectHe(s);
          steps.push({
            name: launcher,
            status: 'pass',
            detail: `Active HE profile ${info.profile + 1} of 3`,
          });
          return {
            status: 'pass',
            confidence: Evidence.VERIFIED,
            summary: `${s.he.name} confirmed magnetic settings over Launcher. VIA features are unavailable.`,
            steps,
            facts: { viaVersion: null, launcherOnly: true, ...info },
            identified: true,
          };
        } catch (e) {
          if (!(e instanceof TimeoutError || e instanceof ProtocolError)) throw e;
          steps.push({ name: launcher, status: 'fail', detail: e.message });
          summary += ' ' + e.message;
        }
      }
      if (s.he)
        summary += ` Set the ${s.he.name} to Cable, wake it, close other Launcher or VIA tabs and reconnect.`;
      return {
        status: 'fail',
        confidence: Evidence.HYPOTHESIS,
        summary,
        steps,
        facts: { viaVersion: null, errorCode: error.code },
        identified: false,
      };
    }
  },
  async createDriver(group, opts) {
    const iface = rawInterface(group);
    if (!iface) throw new Error('VIA raw HID interface missing');
    return new ViaDriver(group, iface, {
      store: opts.store,
      launcherOnly: opts.probe?.facts.launcherOnly === true,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
    });
  },
};
