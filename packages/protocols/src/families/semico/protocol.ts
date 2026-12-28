import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  clamp,
  configurable,
  emptyCapabilities,
  feature,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyboardLayout,
  RgbConfig,
  StateStore,
  TransportMode,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import { LoggingTransport } from '@openkey/hid';
import type { HidCollection, HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import type {
  CandidateMatch,
  ProbeContext,
  ProbeResult,
  ProtocolDefinition,
} from '../../registry.js';
import { ADAPTER_API_VERSION } from '../../registry.js';

/**
 * SEMICO keyboard firmware of the wired single-colour AJAZZ AK992 (USB 1A2C:9C00, manufacturer
 * "SEMICO") and AK820 (1A2C:9605). Facts from J0hnBloodborne/rea-jazz (MIT; FINDINGS.md, ak992.py),
 * traced from the vendor app and the firmware's command parser, and garrythedude/AK820 (MIT); each
 * source tested its keyboard:
 *
 * - one feature report, ID 0x07, 7 data bytes, on vendor collection FF01:0001;
 * - lighting: `FF FF <mode-1> <brightness-1> <speed-1> 00 <direction>`, modes 1–20, levels 1–5; the
 *   AK820 takes the brightness as 1–4 with 0 for off, and has no mode 2;
 * - the firmware stores the mode in an EEPROM, so OpenKey sends at most one mode change a second;
 * - `EE …` sets the firmware-update flag and is never sent; nothing can be read back.
 */
export const SEMICO_PROTOCOL_ID = 'semico-lighting';
export const REPORT_ID = 0x07;
export const REPORT_BYTES = 7;
/** Prefixes OpenKey never sends: the firmware-update flag. */
const FORBIDDEN = [0xee];
export const MIN_MODE_INTERVAL_MS = 1000;

/** Modes of the vendor layout (layouts/KB-K102.xml) with the vendor's names. */
export const MODES: readonly [number, string][] = [
  [1, 'Steady'],
  [2, 'Custom (recorded with Fn on the keyboard)'],
  [3, 'Breathing'],
  [4, 'Windmill'],
  [5, 'Neon stream'],
  [6, 'Streamer'],
  [7, 'Flowing light and colour'],
  [8, 'Dripping ripples'],
  [9, 'Brilliant point'],
  [10, 'Flash away'],
  [11, 'Shadow disappear'],
  [12, 'Ripples shining'],
  [13, 'Rich and honored'],
  [14, 'Marquee'],
  [15, 'Rotating storm'],
  [16, 'Serpentine horse race'],
  [17, 'Stars twinkle'],
  [18, 'Retro snake'],
  [19, 'Diagonal transformation'],
  [20, 'Sine wave'],
];

/** Modes of the AK820, named by its source after what firmware 1.16 shows. */
export const AK820_MODES: readonly [number, string][] = [
  [1, 'Static'],
  [3, 'Breathing'],
  [4, 'Rotation'],
  [5, 'Wave'],
  [6, 'Flow'],
  [7, 'Shimmer'],
  [8, 'Raindrops'],
  [9, 'Echo on press'],
  [10, 'Flash on press'],
  [11, 'Trails'],
  [12, 'Ripple on press'],
  [13, 'Bloom'],
  [14, 'Running fire'],
  [15, 'Vortex'],
  [16, 'Snake'],
  [17, 'Stars'],
  [18, 'River'],
  [19, 'Diagonal'],
  [20, 'Sine wave'],
];

/** The AK870's driver names its modes differently, and its firmware runs other effects on some. */
export const AK870_MODES: readonly [number, string][] = [
  [1, 'Steady'],
  [3, 'Breathing'],
  [4, 'Press and fade'],
  [5, 'Flowing light'],
  [6, 'Raindrops'],
  [7, 'Neon stream'],
  [8, 'Glittering'],
  [9, 'Bright points'],
  [10, 'Row lights up'],
  [11, 'Key lights up'],
  [12, 'Ripples'],
  [13, 'Bloom'],
  [14, 'Marquee'],
  [15, 'Vortex'],
  [16, 'Snake'],
  [17, 'Stars'],
  [18, 'Retro snake'],
  [19, 'Diagonal'],
  [20, 'Spreading wings'],
];

/** The AULA F2067's effects under the names of its source. */
export const F2067_MODES: readonly [number, string][] = [
  [1, 'Swim'],
  [2, 'Sea'],
  [3, 'Rainbow wheel'],
  [4, 'Ripples'],
  [5, 'Scanner'],
  [6, 'Crossfire'],
  [7, 'Breathing'],
  [8, 'Bloom'],
  [9, 'Shadow'],
  [10, 'Comet tail'],
  [11, 'Windmill'],
  [12, 'Steady'],
  [13, 'Stars twinkle'],
  [14, 'Neon stream'],
  [15, 'Instant'],
  [16, 'Scan forward'],
  [17, 'Collision'],
  [18, 'Rotating storm'],
  [19, 'Random'],
  [20, 'Waterfall'],
];

export interface SemicoModel {
  vendorId: number;
  productId: number;
  model: string;
  modes: readonly [number, string][];
  /** Levels offered; the lowest is sent as 0. */
  brightness: { min: number; max: number };
  /** Speed levels, 5 where none are named; the slowest is sent as 0. */
  speeds?: number;
  /** How the source sends report 7: a feature report where nothing is named. */
  report?: 'output';
  /** The effect that does not move; 1 where none is named. */
  still?: number;
  /** Lighting shown before OpenKey wrote anything: the keyboard cannot report it. */
  assumed: { effect: number; brightness: number; speed: number };
  /** Preset recorded with Fn on the keyboard. */
  customEffect?: number;
  /** Keyboard picture; the 75 % one where none is named. */
  layoutId?: string;
  source: string;
}

export const AK992: SemicoModel = {
  vendorId: 0x1a2c,
  productId: 0x9c00,
  model: 'AJAZZ AK992 (wired, single colour)',
  modes: MODES,
  brightness: { min: 1, max: 5 },
  assumed: { effect: 5, brightness: 5, speed: 4 },
  customEffect: 2,
  source: 'J0hnBloodborne/rea-jazz (tested on the keyboard by the source)',
};
export const AK820: SemicoModel = {
  vendorId: 0x1a2c,
  productId: 0x9605,
  model: 'AJAZZ AK820 (wired, single colour)',
  modes: AK820_MODES,
  brightness: { min: 0, max: 4 },
  assumed: { effect: 5, brightness: 4, speed: 4 },
  source: 'garrythedude/AK820 (MIT; tested on the keyboard by the source, firmware 1.16)',
};
/** The packet builder of these three drivers was read from the programs themselves. */
const fromDriver = (
  productId: number,
  model: string,
  driver: string,
  more: Partial<SemicoModel> = {},
): SemicoModel => ({
  vendorId: 0x1a2c,
  productId,
  model,
  modes: AK820_MODES,
  brightness: { min: 1, max: 5 },
  assumed: { effect: 5, brightness: 5, speed: 4 },
  source: `${driver}: device list, modes and levels from its files, lighting packet from the program`,
  ...more,
});
export const AK832 = fromDriver(
  0x7701,
  'AJAZZ AK832 (white backlight, cable)',
  'official AJAZZ AK832 driver V1.1',
);
export const F75 = fromDriver(
  0x9407,
  'AULA F75 (wired, single colour)',
  'official AULA F75 Wired driver 1.0.3.4',
);
export const AK870 = fromDriver(
  0x980a,
  'AJAZZ AK870 (wired, mixed colours)',
  'official AJAZZ AK870 driver V1.0',
  {
    modes: AK870_MODES,
    brightness: { min: 1, max: 6 },
    assumed: { effect: 5, brightness: 6, speed: 4 },
    layoutId: 'ajazz-ak870-v2',
  },
);
export const F2067: SemicoModel = {
  vendorId: 0x1a2c,
  productId: 0x9cf4,
  model: 'AULA F2067 (Aegis 2067usb)',
  modes: F2067_MODES,
  brightness: { min: 0, max: 5 },
  speeds: 3,
  still: 12,
  report: 'output',
  assumed: { effect: 8, brightness: 5, speed: 2 },
  layoutId: 'aula-f108-pro',
  source:
    'progzone122/aegis-2067usb-protocol (GPL-3.0; facts only): lighting report captured from the vendor software',
};
export const MODELS: readonly SemicoModel[] = [AK992, AK820, AK832, F75, AK870, F2067];

const modelOf = (g: HidDeviceGroup) =>
  MODELS.find((m) => m.vendorId === g.identity.vendorId && m.productId === g.identity.productId);
const isChannel = (c: HidCollection, model?: SemicoModel) =>
  c.usagePage === 0xff01 &&
  (model?.report === 'output' ? c.outputReports : c.featureReports).some(
    (r) => r.reportId === REPORT_ID && r.size === REPORT_BYTES,
  );
const channel = (g: HidDeviceGroup) =>
  g.interfaces.find((i) => i.collections.some((c) => isChannel(c, modelOf(g))));

/** The mode packet (without the report ID). */
export function modePacket(
  mode: number,
  brightness: number,
  speed: number,
  model: SemicoModel = AK992,
): Uint8Array {
  if (!model.modes.some(([m]) => m === mode))
    throw new ProtocolError(`Mode ${mode} is not one of the keyboard’s modes.`);
  const { min, max } = model.brightness;
  const bright = clamp(brightness, min, max) - min;
  const p = Uint8Array.of(
    0xff,
    0xff,
    mode - 1,
    bright,
    clamp(speed, 1, model.speeds ?? 5) - 1,
    0,
    0,
  );
  if (FORBIDDEN.includes(p[0]!)) throw new ProtocolError('Refusing a firmware-update command.');
  return p;
}

export class SemicoDriver extends BaseKeyboardDriver {
  readonly protocolId = SEMICO_PROTOCOL_ID;
  readonly transport: TransportMode;
  private t: HidTransport | null = null;
  private lastWrite = Number.NEGATIVE_INFINITY;
  readonly model: string;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly spec: SemicoModel,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
      sleep?: (ms: number) => Promise<void>;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.model = spec.model;
  }

  private get key(): string {
    return `semico/${this.group.identity.productId.toString(16)}`;
  }

  async connect(): Promise<void> {
    this.t = await this.opts.open(this.iface);
  }

  async disconnect(): Promise<void> {
    const t = this.t;
    this.t = null;
    await t?.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return getLayout(this.spec.layoutId ?? 'ak820-pro');
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'USB identity in the vendor configuration',
    });
    c.rgb = configurable('mirror', true, Evidence.INFERRED, {
      safety: SafetyLevel.CAUTION,
      source: this.spec.source,
      value: `${this.spec.modes.filter(([id]) => id !== this.spec.customEffect).length} built-in effects${this.spec.customEffect ? ' and the Fn-recorded preset' : ''}, brightness ${this.spec.brightness.min}–${this.spec.brightness.max} and speed 1–5`,
      note: 'The keyboard cannot report its lighting; OpenKey shows what it last wrote. One change a second at most (the mode is saved to the keyboard’s memory).',
    });
    c.perKeyRgb = feature(FeatureStatus.NOT_SUPPORTED, {
      confidence: Evidence.OBSERVED,
      note: 'Single-colour backlight; per-key commands were tested on the AK992 with no effect.',
    });
    c.keymap = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
      confidence: Evidence.INFERRED,
      note: 'The key-map upload is traced in the vendor app but not tested; OpenKey does not send it.',
    });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: this.model,
      profileId: this.key.replace('/', '-'),
      identity: this.group.identity,
      firmware: {
        version: null,
        source: 'not reported by this protocol',
        confidence: Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'SEMICO keyboard firmware (feature report 7)' },
      battery: null,
      fields: [],
    };
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: this.spec.modes.map(([id, name]) => ({
        id,
        name,
        controls: {
          color: false,
          colorful: false,
          brightness: true,
          speed: id !== (this.spec.still ?? 1) && id !== this.spec.customEffect,
          direction: [],
        },
      })),
      brightness: this.spec.brightness,
      speed: { min: 1, max: this.spec.speeds ?? 5 },
      ...(this.spec.customEffect ? { customEffect: this.spec.customEffect } : {}),
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (
      (await this.opts.store.get<RgbConfig>(this.key)) ?? {
        ...this.spec.assumed,
        color: { r: 255, g: 255, b: 255 },
        colorful: false,
        direction: 'right',
      }
    );
  }

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    if (!this.t) throw new ProtocolError('Not connected');
    const packet = modePacket(c.effect, c.brightness, c.speed, this.spec);
    const wait = this.lastWrite + MIN_MODE_INTERVAL_MS - Date.now();
    if (wait > 0) await (this.opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(wait);
    if (this.spec.report === 'output') await this.t.sendOutputReport(REPORT_ID, packet);
    else await this.t.sendFeatureReport(REPORT_ID, packet);
    this.lastWrite = Date.now();
    await this.opts.store.set(this.key, c);
  }
}

export const semicoProtocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: SEMICO_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Lighting packet traced from the vendor app and the firmware parser, and tested on an AK992 and an AK820 by the sources. Not yet run by OpenKey.',
    safety:
      'Write-only protocol: identification is the vendor’s own model list plus the exact report layout, and nothing is sent while detecting. Only the lighting command is ever sent, at most once a second; the firmware-update command is refused.',
    provenance: [
      {
        source: 'public-reverse-engineering',
        reference: 'J0hnBloodborne/rea-jazz FINDINGS.md and ak992.py (MIT)',
        status: Evidence.INFERRED,
      },
      {
        source: 'public-reverse-engineering',
        reference:
          'garrythedude/AK820 (MIT): packet, modes, brightness 0–4 and factory lighting of 1A2C:9605',
        status: Evidence.INFERRED,
      },
      {
        source: 'official-driver',
        reference:
          'AJAZZ AK832 V1.1, AULA F75 Wired 1.0.3.4 and AJAZZ AK870 V1.0 Windows drivers (facts only): USB IDs, modes, levels, and the same FF FF mode brightness speed packet',
        status: Evidence.INFERRED,
      },
    ],
    license: 'MIT',
    limitations: [
      'Built-in effects, brightness and speed only; the backlight has one colour.',
      'The keyboard cannot report its settings; OpenKey shows what it last wrote.',
      'The 2.4 GHz and RGB AK992 versions use another command header and are not covered.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'SEMICO keyboard firmware (AJAZZ and AULA single-colour keyboards)',
  family: SEMICO_PROTOCOL_ID,
  priority: 42,
  supportedDevices:
    'AJAZZ AK992 (1A2C:9C00), AK820 (1A2C:9605), AK832 white (1A2C:7701), AK870 mixed colours (1A2C:980A); AULA F75 wired, single colour (1A2C:9407), F2067 (1A2C:9CF4)',
  supportedFirmware: 'SEMICO firmware 700N (device 0x0116); AK820 firmware 1.16',
  requiredUsagePages: [0xff01],
  requiredReports: ['FF01 feature id 7 7B'],
  evidence: ['J0hnBloodborne/rea-jazz', 'garrythedude/AK820'],
  probePlan: {
    operations: [],
    autoConsent: (g) =>
      MODELS.some((m) => m.vendorId === g.identity.vendorId && m.productId === g.identity.productId)
        ? {
            auto: true,
            reason: 'no packet is sent: the model is identified from the vendor’s model list',
          }
        : { auto: false, reason: 'not in the vendor’s model list' },
    identifiedBy: 'vendor-model-list',
  },
  match(group): CandidateMatch {
    const ch = channel(group);
    const model = modelOf(group);
    if (!ch)
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['no FF01 feature report 7 of 7 bytes'],
      };
    if (!model)
      return {
        applicable: false,
        score: 0,
        reasons: [],
        rejections: ['USB ID not in the vendor’s model list'],
      };
    return {
      applicable: true,
      score: 60,
      reasons: ['FF01 feature report 7 (7 B)', `${model.model} in the vendor configuration`],
      rejections: [],
    };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const model = modelOf(ctx.group);
    const ok = !!model && !!channel(ctx.group);
    return {
      status: ok ? 'pass' : 'fail',
      confidence: ok ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      summary: ok
        ? `${model!.model}: identified from the vendor’s model list (this protocol has no read command)`
        : 'Not a SEMICO keyboard',
      steps: [
        {
          name: 'model list',
          status: ok ? 'pass' : 'fail',
          detail: ok ? model!.model : 'not listed',
        },
      ],
      facts: ok ? { model: model!.model } : {},
      identified: ok,
    };
  },
  async createDriver(group, opts) {
    const ch = channel(group);
    const model = modelOf(group);
    if (!ch || !model) throw new Error('Not a SEMICO keyboard');
    return new SemicoDriver(group, ch, model, {
      store: opts.store,
      open: async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
      ...(opts.sleep ? { sleep: opts.sleep } : {}),
    });
  },
};
