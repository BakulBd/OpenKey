import { Evidence, hex16, toHex } from '@openkey/core';
import { findInterface, maxReportSize } from '@openkey/hid';
import type { HidDeviceGroupInfo } from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbePlan,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import { Cmd, DEVICE_INFO_BYTES, TFT_USAGE_PAGE } from './constants.js';
import { SENSOR_HUB, SENSOR_MOUSE, decodeDeviceInfo } from './codecs.js';
import { SONIX_AA55_PROTOCOL_ID, SonixAa55Driver } from './driver.js';
import { MAX_COMMAND_PACKET, commandChannel } from './match.js';
import { Aa55Link } from './transfer.js';
import { lookupCatalogAll } from '@openkey/devices';
import { boardName, isListed, loadWebBoard, webIdentity } from './webboards.js';
import type { WebIdentity } from './webboards.js';

const SONIX_VENDOR = 0x0c45;
const WORKING: ReadonlySet<string> = new Set(['verified', 'community', 'experimental']);
/** Units of the AK820 Pro this adapter was built for keep the curated layout. */
const CURATED = { vendorId: SONIX_VENDOR, productId: 0x8009, productName: 'AK820' };

/**
 * The board a maker's driver has for a device (`vid-pid-productName`, e.g. `3141-32777-AK820`; the
 * full lists are web-index.json, built by `pnpm ajazz-web`, and maker-index.json, built by
 * `pnpm maker-app`), and whether the device certainly is it.
 * The command-pipe signature (a small output report on FF00/FF01/FF68 …) is shared by countless
 * unrelated devices, so GET_DEVICE_INFO is never sent to anything else without the user's consent.
 */
function lookup(group: HidDeviceGroupInfo): { identity: WebIdentity | undefined; listed: boolean } {
  const { vendorId, productId, productName } = group.identity;
  const identity = webIdentity(vendorId, productId, productName);
  // In that app, AK820 MAX, AK870 V2 and Epomaker TH108 are also names of keyboards with older firmware.
  const older =
    identity?.maker &&
    lookupCatalogAll(group.identity).some((e) => e.productName && e.family !== 'sonix-aa55');
  return { identity, listed: !older && isListed(identity, productName) };
}

/**
 * The family of a keyboard that speaks another protocol and that no maker's driver lists for this
 * one. It is never offered this one, even when its own adapter gets no answer. Sonix's own numbers
 * (0C45) are shared by many keyboards.
 */
function otherFamily({ identity }: HidDeviceGroupInfo): string | undefined {
  if (identity.vendorId === SONIX_VENDOR) return undefined;
  const known = lookupCatalogAll(identity);
  return known.every((e) => e.family !== SONIX_AA55_PROTOCOL_ID && WORKING.has(e.status))
    ? known[0]?.family
    : undefined;
}

function match(group: HidDeviceGroupInfo): CandidateMatch {
  const reasons: string[] = [];
  const rejections: string[] = [];
  const { identity, listed } = lookup(group);
  const other = identity ? undefined : otherFamily(group);
  if (other)
    return {
      applicable: false,
      score: 0,
      reasons,
      rejections: [`this USB number belongs to a keyboard of the ${other} family`],
    };
  const c = commandChannel(group, listed)?.collection;
  let score = 0;
  if (c) {
    score += 60;
    reasons.push(
      `command collection ${c.usagePage.toString(16).toUpperCase()}:${c.usage.toString(16)} with ${maxReportSize(c.outputReports)}-byte output report`,
    );
    if (listed) {
      score += 10;
      reasons.push(
        identity!.wireless
          ? 'a 2.4 GHz receiver its maker’s driver lists'
          : 'a keyboard its maker’s driver lists',
      );
    }
  } else {
    const big = group.interfaces.flatMap((i) => i.collections).find((x) => x.usagePage === 0xff68);
    rejections.push(
      big
        ? `FF68 output report is ${maxReportSize(big.outputReports)} bytes: a bulk data pipe, not an AA/55 command pipe (limit ${MAX_COMMAND_PACKET})`
        : 'no online-driver command collection (FF68/FF80/FF00/FF01/FF1B)',
    );
  }
  if (findInterface(group, (x) => x.usagePage === TFT_USAGE_PAGE)) {
    score += 20;
    reasons.push('FF67 TFT data pipe present');
  }
  if (group.identity.vendorId === SONIX_VENDOR) score += 5;
  return { applicable: !!c, score, reasons, rejections };
}

const COLLECTIONS = 'command collection (FF68/FF80/FF00/FF01/FF1B; FF60 on listed keyboards)';

const probePlan: ProbePlan = {
  operations: [
    {
      level: 'handshake',
      op: 'output',
      collection: COLLECTIONS,
      reportId: 0,
      payloadPrefix: 'AA 10',
      purpose:
        'GET_DEVICE_INFO (0x10, 48 bytes in one to three packets): read-only query the online driver sends first.',
      effect: 'none',
      evidence: Evidence.OBSERVED,
    },
    {
      level: 'handshake',
      op: 'input-read',
      collection: COLLECTIONS,
      reportId: 0,
      payloadPrefix: '',
      purpose:
        'Read the 55-framed answer; the VID/PID inside it must equal the USB identity, or through a receiver the keyboard number must be one its maker lists for it.',
      effect: 'none',
      evidence: Evidence.OBSERVED,
    },
  ],
  autoConsent(group) {
    return lookup(group).listed
      ? {
          auto: true,
          reason: 'the official online driver has a configuration for this exact identity',
        }
      : {
          auto: false,
          reason:
            'the command-pipe signature is shared by unrelated devices; identity not in the online driver configuration',
        };
  },
};

async function probe(ctx: ProbeContext): Promise<ProbeResult> {
  if (ctx.level === 'passive') {
    return {
      status: 'skipped',
      confidence: Evidence.INFERRED,
      summary: 'This protocol has no passive read; descriptor signature only.',
      steps: [],
      facts: {},
    };
  }
  const { identity, listed } = lookup(ctx.group);
  const { iface, collection } = commandChannel(ctx.group, listed)!;
  const link = new Aa55Link(await ctx.open(iface), { collection });
  const raw = await link.read(Cmd.GET_DEVICE_INFO, DEVICE_INFO_BYTES, {
    maxRetries: 1,
    // A keyboard behind a receiver, or one with newer firmware, takes its time.
    timeoutMs: 2000,
  });
  const info = decodeDeviceInfo(raw);
  const keyboard = info.sensor !== SENSOR_MOUSE && info.sensor !== SENSOR_HUB;
  let ok =
    keyboard &&
    info.vid === ctx.group.identity.vendorId &&
    info.pid === ctx.group.identity.productId;
  let summary = ok
    ? `GET_DEVICE_INFO answered; firmware ${info.version}, VID/PID fields match USB identity.`
    : keyboard
      ? `GET_DEVICE_INFO answered but VID/PID fields (${hex16(info.vid)}:${hex16(info.pid)}) differ from USB identity.`
      : 'GET_DEVICE_INFO answered: a mouse or a hub, not a keyboard.';
  if (keyboard && identity?.wireless) {
    const board =
      raw.some((b) => b !== 0) && (await loadWebBoard(identity, [info.manufacturer, info.product]));
    ok = !!board;
    summary = board
      ? `The receiver answered for ${boardName(board)}, firmware ${info.version}.`
      : `The receiver answered, but no maker’s driver OpenKey has read lists the keyboard behind it (${info.manufacturer}-${info.product}).`;
  }
  return {
    status: ok ? 'pass' : 'fail',
    confidence: ok ? Evidence.VERIFIED : Evidence.INFERRED,
    summary,
    steps: [
      {
        name: 'GET_DEVICE_INFO (0x10, 48 bytes)',
        status: ok ? 'pass' : 'fail',
        detail: `firmware ${info.version}, battery ${info.batteryLevel}%`,
        raw: toHex(raw),
      },
    ],
    facts: { deviceInfo: info },
    identified: ok,
  };
}

export const sonixAa55Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: SONIX_AA55_PROTOCOL_ID,
  manifest: {
    version: '2.1.0',
    status: 'community',
    transports: { input: ['usb', '2.4ghz', 'bluetooth'], configuration: ['usb', '2.4ghz'] },
    verification:
      'Simulator-tested only; never run on hardware by OpenKey. Public projects have used the same commands on an AK980 MAX (0C45:8043) and an MK87 (0C45:8047, cable and receiver).',
    safety:
      'Writes need the experimental opt-in. Key, light and settings blocks are read first, changed where asked and written back whole. Through a receiver nothing is offered until it names a keyboard its maker lists for it.',
    provenance: [
      {
        source: 'official-driver',
        reference:
          'AJAZZ web driver ajazz.driveall.cn, bundle of 2026-09 (facts only): commands, key and lighting codes, and what each board has (web-boards.json, built by pnpm ajazz-web)',
        status: Evidence.OBSERVED,
      },
      {
        source: 'official-driver',
        reference:
          'The app AULA ships for the F99 MAX (Setup 1.0.3, facts only), which holds the boards of about 40 makers and speaks the same protocol: USB identities, key numbers, ranges, effects, screens and key places (maker-boards.json, built by pnpm maker-app); layout of the dynamic-keystroke table',
        status: Evidence.OBSERVED,
      },
      {
        source: 'public-reverse-engineering',
        reference: 'fraustiz/freejazz (MIT): AK980 MAX, tested on the keyboard',
        status: Evidence.OBSERVED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'w32394045-dotcom/ajazz-mk87 (MIT): MK87 and its receiver, tested on the keyboard',
        status: Evidence.OBSERVED,
      },
      {
        source: 'public-reverse-engineering',
        reference: 'wsclx/ak820pro-modder',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          '10ishk/ak680-studio (Apache-2.0) and somenever/not-ajazz-ak680-max-webhid (GPL-3.0; facts only): AK680 V2 and AK680 MAX framing',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Never run on hardware by OpenKey; behaviour comes from the online driver, public projects and a simulator.',
      'Multi-point triggers (MPT) are shown but not edited.',
      'Side lights, logo lights and dot-matrix panels are not set.',
      'Factory reset, OTA, calibration and other firmware-level commands are blocked in the transfer layer.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'Sonix online-driver protocol (AA/55 output reports)',
  family: 'sonix-aa55',
  // Before the generic receiver adapter (sonix-dongle), which knows these receivers only by name.
  priority: 46,
  supportedDevices:
    'Every keyboard in AJAZZ’s web driver ajazz.driveall.cn (AK820, AK820 PRO / MAX, AK870MC, AK980 PRO / MAX / V2 PRO, AK680 V2 / MAX, AK029, AK039, SK98, QS87, MK87, ALUX75 PRO …) and in the app other makers ship (AULA F99 MAX, F87 / F108 Pro V2, F65, MINI 60 HE; Epomaker TH87 / TH99 / TH108, Glow75, G84 Pro; LEOBOG AMG65; EWEADN, LANGTU, GANSS, VTER, Womier, Valkyrie, QSENN, LATENPOW, IO, MCHOSE H75 and others), on the cable or through its 2.4 GHz receiver',
  supportedFirmware: 'Online driver frameVersion 0/1',
  requiredUsagePages: [0xff68],
  requiredReports: [
    'FF68 (or FF80/FF00/FF01/FF1B; FF60 on listed keyboards) output ≤64B + input',
    'FF67 output 4104B (TFT)',
  ],
  evidence: [
    'AJAZZ online driver bundle (functions ht, ya, hd, _n, Sn, Bd, Fn, zd, Ln, jd, Rn, ek, ik, rk)',
    'fraustiz/freejazz and w32394045-dotcom/ajazz-mk87, tested on keyboards',
    'wsclx/ak820pro-modder hardware notes',
  ],
  match,
  probePlan,
  probe,
  async createDriver(group, opts) {
    const { vendorId, productId, productName } = group.identity;
    const { identity } = lookup(group);
    return new SonixAa55Driver(group, opts, {
      identity,
      board: identity && !identity.wireless ? await loadWebBoard(identity) : null,
      curated:
        vendorId === CURATED.vendorId &&
        productId === CURATED.productId &&
        productName.trim() === CURATED.productName,
    });
  },
};
