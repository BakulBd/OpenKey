import { Mutex } from '../common/mutex.js';
import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  MalformedResponseError,
  ProtocolError,
  SafetyBlockedError,
  SafetyLevel,
  TimeoutError,
  configurable,
  emptyCapabilities,
  feature,
  hexToRgb,
} from '@openkey/core';
import type {
  BatteryStatus,
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyboardLayout,
  PerKeyRgb,
  Rgb,
  RgbConfig,
  TransportMode,
} from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidDeviceGroupInfo, HidTransport } from '@openkey/hid';
import { getLayout } from '@openkey/devices';
import type { DriverOptions, ProtocolDefinition } from '../../registry.js';
import type { LedgerEntry } from '../../ledger.js';
import { ADAPTER_API_VERSION, reportSize } from '../../registry.js';

export const CRS_VENDOR_ID = 0x1a2c;
export const CRS_USAGE_PAGE = 0xff02;
const RECEIVER = 0x8fff;
const WIRED = 0xa036;
const PROFILE = { id: 'ak820-max-crs', model: 'AJAZZ AK820 Max Plus (CRS)' };
const MAGIC = [0xaa, 0x55, 0xcc, 0x33];
const CUSTOM = 0x17;
export const CrsOp = {
  MODE: 0x07,
  APPLY: 0x09,
  BEGIN_EDIT: 0x0b,
  HEARTBEAT: 0x0e,
  FRAME0: 0xf6,
} as const;

/** Issue #20 has a separate FF01 input channel. Only the unnumbered FF02 pair carries commands. */
function channel(group: HidDeviceGroupInfo) {
  const { vendorId, productId } = group.identity;
  if (
    vendorId !== CRS_VENDOR_ID ||
    ![RECEIVER, WIRED].includes(productId) ||
    group.transportHint === 'bluetooth'
  )
    return;
  const matches = group.interfaces.filter((i) =>
    i.collections.some(
      (c) =>
        c.usagePage === CRS_USAGE_PAGE &&
        c.usage === 2 &&
        ((reportSize(c.inputReports) === 64 && reportSize(c.outputReports) === 64) ||
          (group.backend === 'node-hid' &&
            i.sizesKnown === false &&
            !c.inputReports.length &&
            !c.outputReports.length)),
    ),
  );
  // Some browsers group identical receivers by product name. Never pick one arbitrarily.
  return matches.length === 1 ? matches[0] : undefined;
}

export function crsPacket(op: number, payload: number[] = []): Uint8Array {
  const p = new Uint8Array(64);
  p.set([...MAGIC, op, ...payload]);
  return p;
}

/** Protocol §3.6. A request echo, offline state or another link must never unlock the driver. */
async function status(t: HidTransport, receiver: boolean): Promise<BatteryStatus> {
  t.drainInput();
  await t.sendOutputReport(0, crsPacket(CrsOp.HEARTBEAT));
  const r = await t.readInputReport(750);
  const wake = receiver
    ? 'Wake the keyboard and check the 2.4 GHz switch and pairing.'
    : 'Connect the cable and switch the keyboard to wired mode.';
  if (!r) throw new TimeoutError('No CRS status reply. ' + wake);
  if (
    r.length !== 64 ||
    !MAGIC.every((b, i) => r[i] === b) ||
    r[4] !== CrsOp.HEARTBEAT ||
    r[5]! > 100 ||
    r[6] !== (receiver ? 1 : 3)
  ) {
    throw new MalformedResponseError('Invalid or offline CRS status. ' + wake);
  }
  // Byte 6 indicates the active link. It does not report charging.
  return { level: r[5]!, charging: null };
}

const PALETTE = ['ff0000', '00ff00', '0000ff', 'ffff00', 'ff00ff', '00ffff', 'ffffff'].map(
  hexToRgb,
);

export function nearestCrsColor(c: Rgb, colorful: boolean): number {
  if (colorful) return 7;
  let best = 0;
  let bestD = Infinity;
  PALETTE.forEach(({ r, g, b }, i) => {
    const d = (r - c.r) ** 2 + (g - c.g) ** 2 + (b - c.b) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

const EFFECT_NAMES = [
  'Horizontal Wave',
  'Chaos',
  'Vertical Wave',
  'Beam',
  'Cycles',
  'Ripples',
  'Static',
  'Breathing',
  'Cross Waves',
  'Dual Wave',
  'Key Glow',
  'Key Ripple',
  'Snake',
  'Spiral',
  'Split Flow',
  'Meteor Shower',
  'Windmill',
  'Sine Wave',
  'Row Sweep',
];

function valid(n: number, max: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= max;
}

function checkColor(c: Rgb) {
  if (!c || ![c.r, c.g, c.b].every((v) => valid(v, 255)))
    throw new ProtocolError('Invalid RGB colour.');
}

const EFFECTS: EffectCatalog = {
  effects: EFFECT_NAMES.map((name, id) => ({
    id,
    name,
    controls: {
      color: id !== 1 && id !== 4,
      colorful: id !== 1 && id !== 4,
      color2: id === 9,
      brightness: true,
      speed: id !== 6,
      direction: [0, 2, 3, 5, 9, 13, 18].includes(id) ? ['left', 'right'] : [],
    },
  })),
  palette: PALETTE,
  brightness: { min: 0, max: 4 },
  speed: { min: 0, max: 4 },
  customEffect: CUSTOM,
};

const DEFAULT_RGB: RgbConfig = {
  effect: 0,
  brightness: 4,
  speed: 2,
  direction: 'left',
  colorful: true,
  color: PALETTE[0]!,
  color2: PALETTE[2]!,
};

class CrsDriver extends BaseKeyboardDriver {
  readonly protocolId = 'crs-aa55cc33';
  readonly transport: TransportMode;
  private t: HidTransport | null = null;
  private readonly receiver: boolean;
  private confirmed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly mutex = new Mutex();
  private live = false;
  private lastLighting: 'rgb' | 'perKeyRgb' | null = null;
  private rgb = DEFAULT_RGB;
  private frame: PerKeyRgb = {};

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly opts: DriverOptions,
    private battery: BatteryStatus,
  ) {
    super();
    this.receiver = group.identity.productId === RECEIVER;
    this.transport = this.receiver ? '2.4ghz' : 'usb';
  }

  async connect(): Promise<void> {
    const iface = channel(this.group);
    if (!iface) throw new ProtocolError('Missing or ambiguous CRS command channel.');
    this.t = new LoggingTransport(await this.group.openInterface(iface), this.opts.log);
    this.confirmed = !this.receiver;
  }

  async disconnect(): Promise<void> {
    clearTimeout(this.timer);
    const t = this.t;
    this.t = null;
    this.confirmed = false;
    this.live = false;
    this.lastLighting = null;
    this.frame = {};
    this.rgb = DEFAULT_RGB;
    await t?.close();
  }

  confirmProfile(id: string): void {
    if (!this.t || id !== PROFILE.id) throw new SafetyBlockedError('Unknown CRS lighting profile.');
    this.confirmed = true;
  }

  getLayout(): KeyboardLayout {
    if (this.confirmed) return getLayout(PROFILE.id);
    return {
      id: 'crs-receiver',
      name: 'Unknown paired keyboard',
      width: 1,
      height: 1,
      keys: [],
      source: 'The shared receiver does not report a layout.',
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.INFERRED,
    });
    c.battery = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.INFERRED,
      source: 'CRS status 0x0E, byte 5',
    });
    if (this.confirmed) {
      c.rgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.CAUTION,
        acknowledged: false,
        includeInBackup: this.lastLighting === 'rgb',
        note: 'Seven fixed colours and rainbow. OpenKey starts with defaults and remembers effects for this session only.',
      });
      c.perKeyRgb = configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_VOLATILE,
        acknowledged: false,
        includeInBackup: this.lastLighting === 'perKeyRgb',
        note: 'Live preview only. Keep OpenKey connected to hold the colours. Unpainted keys go dark.',
      });
    }
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: this.confirmed ? PROFILE.model : 'CRS wireless keyboard',
      profileId: this.confirmed ? PROFILE.id : 'crs-receiver',
      ...(!this.confirmed ? { profileChoice: PROFILE } : {}),
      identity: this.group.identity,
      firmware: { version: null, source: 'not exposed', confidence: Evidence.UNKNOWN },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'CRS AA 55 CC 33' },
      battery: this.battery,
      fields: [
        {
          key: 'link',
          label: 'Connection',
          value: this.receiver ? '2.4 GHz' : 'USB',
          confidence: Evidence.INFERRED,
          source: 'CRS status 0x0E, byte 6',
        },
        {
          key: 'profile',
          label: 'Lighting profile',
          value: this.confirmed ? PROFILE.model : 'None',
          confidence: Evidence.INFERRED,
          source: this.receiver ? 'Session selection' : 'USB product ID and link status',
        },
      ],
    };
  }

  private requireProfile(): void {
    if (!this.confirmed)
      throw new SafetyBlockedError(
        'Confirm the paired AK820 Max Plus first (--profile ak820-max-crs).',
      );
  }

  override getRgbEffects(): EffectCatalog {
    this.requireProfile();
    return EFFECTS;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    this.requireProfile();
    return structuredClone(this.rgb);
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    this.requireProfile();
    return structuredClone(this.frame);
  }

  private pause(ms: number): Promise<void> {
    return (this.opts.sleep ?? ((n) => new Promise<void>((resolve) => setTimeout(resolve, n))))(
      this.opts.cmdDelayMs ?? ms,
    );
  }

  private async send(t: HidTransport, packet: Uint8Array): Promise<void> {
    if (this.t !== t || !this.opts.allowExperimental)
      throw new SafetyBlockedError('CRS session ended or experimental writes disabled.');
    await t.sendOutputReport(0, packet);
    if (this.t !== t) throw new ProtocolError('CRS disconnected.');
  }

  /** Serialize status and edits. Stop the live preview on silence, disconnect or a mode change. */
  private exchange(write?: (t: HidTransport) => Promise<void>): Promise<BatteryStatus> {
    const t = this.t;
    return this.mutex.run(async () => {
      if (!t || this.t !== t) throw new ProtocolError('CRS disconnected.');
      if (write && !this.opts.allowExperimental)
        throw new SafetyBlockedError('Enable experimental writes to change CRS lighting.');
      clearTimeout(this.timer);
      try {
        // Lighting has no ACK. Check the link before sending a frame to a sleeping receiver.
        this.battery = await status(t, this.receiver);
        if (this.t !== t) throw new ProtocolError('CRS disconnected.');
        if (write) await write(t);
        if (this.live && this.opts.allowExperimental) {
          this.timer = setTimeout(() => {
            if (!this.opts.allowExperimental || this.t !== t) {
              this.live = false;
              return;
            }
            // No retries or replay of a frame on a lost link.
            void this.getBattery().catch(() => undefined);
          }, 3000);
        }
        return this.battery;
      } catch (error) {
        this.live = false;
        throw error;
      }
    });
  }

  override getBattery(): Promise<BatteryStatus> {
    return this.exchange();
  }

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    this.requireProfile();
    if (
      !valid(c.effect, EFFECT_NAMES.length - 1) ||
      !valid(c.speed, 4) ||
      !valid(c.brightness, 4) ||
      !['left', 'right'].includes(c.direction)
    )
      throw new ProtocolError('Invalid CRS effect, direction, brightness or speed.');
    checkColor(c.color);
    if (c.color2) checkColor(c.color2);
    const primary = nearestCrsColor(c.color, false);
    const secondary = nearestCrsColor(c.color2 ?? c.color, false);
    const packet = crsPacket(CrsOp.MODE, [
      c.effect,
      c.brightness,
      c.speed,
      c.direction === 'right' ? 1 : 0,
      c.colorful ? 7 : primary,
      c.effect === 9 ? secondary : 0,
    ]);
    const mirror = { ...c, color: PALETTE[primary]!, color2: PALETTE[secondary]! };
    await this.exchange(async (t) => {
      await this.send(t, packet);
      this.live = false;
      this.lastLighting = 'rgb';
      this.rgb = mirror;
    });
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    this.requireProfile();
    const lights = new Set(this.getLayout().keys.map((k) => k.light));
    const buf = new Uint8Array(108 * 3);
    const frame: PerKeyRgb = {};
    if (!Object.keys(colors).length) throw new ProtocolError('Choose at least one LED.');
    for (const [key, v] of Object.entries(colors)) {
      const n = Number(key);
      if (String(n) !== key || !lights.has(n)) throw new ProtocolError('Unknown CRS LED ' + key);
      checkColor(v);
      // 0xFF is reserved on some firmware.
      const r = Math.min(254, v.r),
        g = Math.min(254, v.g),
        b = Math.min(254, v.b);
      buf.set([r, g, b], n * 3);
      frame[n] = { r, g, b };
    }
    await this.exchange(async (t) => {
      for (const packet of [
        crsPacket(CrsOp.MODE, [CUSTOM, 4, 3, 0, 7, 0]),
        crsPacket(CrsOp.BEGIN_EDIT),
        crsPacket(CrsOp.APPLY),
      ]) {
        await this.send(t, packet);
        await this.pause(50);
      }
      for (let i = 0; i < 6; i++) {
        await this.send(t, crsPacket(CrsOp.FRAME0 + i, [...buf.subarray(i * 54, i * 54 + 54)]));
        if (i < 5) await this.pause(4);
      }
      this.live = true;
      this.lastLighting = 'perKeyRgb';
      this.frame = frame;
      this.rgb = { ...this.rgb, effect: CUSTOM };
    });
  }
}

const sources = [
  'armoredvortex/ajazz-ak820-max-plus PROTOCOL.md §§1, 3–8, 10',
  'arafatamim/OpenRGBAK820Plugin AK820Plugin.cpp',
  'maoleng/Wireless-Device-Battery-Monitor src/drivers/semico.cpp',
];

const command = (
  name: string,
  code: string,
  purpose: string,
  request: string,
  usedBy: LedgerEntry['usedBy'],
  timing: string,
  sideEffects: string,
): LedgerEntry => {
  const read = name === 'HEARTBEAT';
  return {
    name,
    code,
    purpose,
    family: 'crs-aa55cc33',
    versions: 'Firmware version unavailable',
    class: read
      ? 'read'
      : name === 'SAVE' || name === 'MODE'
        ? 'write-persistent'
        : 'write-volatile',
    transport: 'FF02:0002 report 0, 64 bytes',
    request: 'AA 55 CC 33 ' + code + ' ' + request,
    response: read ? 'Status, 64 bytes' : 'No ACK',
    validation: read
      ? 'Prefix and opcode, 0–100 percent, mode 1 or 3 matching PID'
      : 'Confirmed profile and fresh status before transaction',
    errors: 'Stop on missing or invalid status or transport error. No replay.',
    timing,
    evidence: Evidence.INFERRED,
    sideEffects,
    usedBy,
    sources,
    implemented: name !== 'SAVE',
  };
};

export const CRS_LEDGER: LedgerEntry[] = [
  command(
    'HEARTBEAT',
    '0E',
    'Battery and link',
    'zero padding',
    ['battery', 'deviceInfo', 'rgb', 'perKeyRgb'],
    '750 ms timeout, every 3 s during live preview',
    'Keeps live preview active',
  ),
  command(
    'MODE',
    '07',
    'Select effect',
    'mode brightness speed direction colour colour2',
    ['rgb', 'perKeyRgb'],
    '50 ms before BEGIN_EDIT',
    'Replaces the active effect, persistence unknown',
  ),
  command(
    'BEGIN_EDIT',
    '0B',
    'Start preview',
    'zero padding',
    ['perKeyRgb'],
    '50 ms before APPLY',
    'Starts editing',
  ),
  command(
    'APPLY',
    '09',
    'Activate preview',
    'zero padding',
    ['perKeyRgb'],
    '50 ms before FRAME0',
    'Activates live RGB',
  ),
  command(
    'FRAME0',
    'F6–FB',
    'Stream 108 RGB slots',
    '18 RGB triples per packet',
    ['perKeyRgb'],
    '4 ms between packets',
    'Updates all LEDs',
  ),
  command('SAVE', '0A', 'Save to flash', 'zero padding', [], 'Never sent', 'Persists the frame'),
];

export const crsProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: 'crs-aa55cc33',
  manifest: {
    version: '0.2.0',
    status: 'community',
    transports: { input: ['usb', '2.4ghz', 'bluetooth'], configuration: ['usb', '2.4ghz'] },
    verification:
      'Community protocol. OpenKey tested simulated responses and the issue #20 descriptors.',
    safety:
      'Only a consented status read can identify the family. Receiver lighting also requires model confirmation and experimental write consent.',
    provenance: sources.map((reference) => ({
      source: 'public-reverse-engineering',
      reference,
      status: Evidence.INFERRED,
    })),
    license: 'MIT',
    limitations: [
      'The shared 8FFF receiver reports battery and link type only. Confirm the paired AK820 Max Plus for lighting.',
      'Lighting has no read-back. Custom colours are temporary. Flash saves, remapping and Bluetooth configuration are unavailable.',
    ],
    fixtures: ['fixtures/diagnostics/crs-1a2c-8fff.json'],
    verifiedIdentities: [],
  },
  name: 'CRS keyboard (AA 55 CC 33)',
  family: 'crs-aa55cc33',
  priority: 30,
  supportedDevices: 'AJAZZ AK820 Max Plus (1A2C:A036 USB, 1A2C:8FFF shared receiver)',
  supportedFirmware: 'unknown',
  requiredUsagePages: [CRS_USAGE_PAGE],
  requiredReports: ['FF02:0002 input and output 64 B, report 0'],
  evidence: sources,
  match(group) {
    const iface = channel(group);
    const ok = !!iface;
    return {
      applicable: ok,
      score: ok ? 90 : 0,
      reasons: ok
        ? [
            group.identity.productId === RECEIVER ? '1A2C:8FFF shared receiver' : '1A2C:A036 cable',
            iface?.sizesKnown === false
              ? 'FF02:0002 (report sizes unavailable)'
              : 'FF02:0002 with 64-byte input and output on report 0',
          ]
        : [],
      rejections: ok
        ? []
        : [
            'Requires 1A2C:8FFF or A036 and one FF02:0002 64-byte report 0 pair over USB or 2.4 GHz',
          ],
    };
  },
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF02:0002',
        reportId: 0,
        payloadPrefix: 'AA 55 CC 33 0E',
        purpose: 'Read battery and link status once. The remaining 59 bytes are zero.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF02:0002',
        reportId: 0,
        payloadPrefix: '',
        purpose: 'Check the 64-byte status reply and active link.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent: () => ({ auto: false, reason: 'the status read is documented by the community' }),
  },
  async probe(ctx) {
    const iface = channel(ctx.group);
    if (ctx.level !== 'handshake' || !iface)
      return {
        status: 'skipped',
        confidence: Evidence.INFERRED,
        summary: 'Allow a read-only battery and link check to identify this keyboard.',
        steps: [],
        facts: {},
      };
    const receiver = ctx.group.identity.productId === RECEIVER;
    const battery = await status(await ctx.open(iface), receiver);
    const summary = receiver
      ? 'The 2.4 GHz link answered. Several keyboards share this receiver.'
      : 'The CRS keyboard answered over USB.';
    return {
      status: 'pass',
      identified: true,
      confidence: Evidence.INFERRED,
      summary,
      steps: [{ name: 'CRS status', status: 'pass', detail: summary }],
      facts: { battery: battery.level, transport: receiver ? '2.4ghz' : 'usb' },
    };
  },
  async createDriver(group, opts) {
    const level = opts.probe?.facts.battery;
    if (!opts.probe?.identified || typeof level !== 'number' || !valid(level, 100))
      throw new ProtocolError('CRS requires a valid status reply.');
    return new CrsDriver(group, opts, { level, charging: null });
  },
};

export { CrsSimulator } from './crs-simulator.js';
