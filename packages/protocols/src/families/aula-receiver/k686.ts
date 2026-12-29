import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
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
} from '@openkey/core';
import type { HidDeviceGroup, HidTransport } from '@openkey/hid';
import { Mutex } from '../common/mutex.js';
import { FIRMWARE_COLORS } from '../by-tech/page.js';
import { K686_CODE } from './constants.js';

interface LightingSession {
  transport: HidTransport;
  identify(): Promise<Uint8Array | null>;
  read(): Promise<Uint8Array[]>;
  commit(frames: Uint8Array[]): Promise<void>;
}

const name = 'Redragon K686 Eisa Pro / MAX';
const labels = [
  'Static',
  'Smooth breathing',
  'Rainbow',
  'Flash Away',
  'Raindrops',
  'Rainbow Wheel',
  'Ripple Shining',
  'Stars Twinkle',
  'Shadow Disappear',
  'Retro Snake',
  'Neon Stream',
  'Reaction',
  'Sine Wave',
  'Retinue Scanning',
  'Rotating Windmill',
  'Colorful Waterfall',
  'Blossoming',
  'Rotating Storm',
];

// Swatches represent slot numbers only. The K686 never receives RGB triples.
const presets = FIRMWARE_COLORS.map(([, r, g, b]) => ({ r, g, b }));

function slot(frames: Uint8Array[], effect: number) {
  if (!Number.isInteger(effect) || effect < 1 || effect > labels.length)
    throw new ProtocolError('Unsupported K686 effect.');
  // The pairs are consecutive from offset 58 of the 128-byte payload.
  const offset = 58 + 2 * (effect - 1);
  return { frame: frames[Math.floor(offset / 14)]!, at: 4 + (offset % 14) };
}

function level(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 4)
    throw new ProtocolError('K686 levels must be whole numbers from 0 to 4.');
  return n;
}

function decode(frames: Uint8Array[]): RgbConfig {
  const effect = frames[0]![14]!;
  const { frame, at } = slot(frames, effect);
  const flags = frame[at + 1]!;
  const color = presets[effect <= 2 ? flags & 15 : 0];
  if (!color) throw new ProtocolError('Unknown K686 color preset.');
  return {
    effect,
    brightness: level(frame[at]!),
    speed: effect === 1 ? 0 : level(flags >> 4),
    color: { ...color },
    colorful: false,
    direction: 'right',
  };
}

export class K686Driver extends BaseKeyboardDriver {
  readonly transport = '2.4ghz';
  private readonly lock = new Mutex();
  private session: LightingSession | null = null;
  private ready = false;

  constructor(
    readonly protocolId: string,
    private readonly group: HidDeviceGroup,
    private readonly open: () => Promise<LightingSession>,
  ) {
    super();
  }

  async connect(): Promise<void> {
    const session = await this.open();
    if (!(await session.identify().catch(() => null))) {
      await session.transport.close();
      throw new ProtocolError('Receiver did not confirm a K686.');
    }
    this.session = session;
    this.ready = await session
      .read()
      .then(decode)
      .then(
        () => true,
        () => false,
      );
  }

  async disconnect(): Promise<void> {
    this.ready = false;
    const session = this.session;
    this.session = null;
    await session?.transport.close();
  }

  getLayout(): KeyboardLayout {
    return { id: 'k686-receiver', name, keys: [], width: 0, height: 0, source: 'Lighting only' };
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: name,
      profileId: 'k686-receiver',
      identity: this.group.identity,
      firmware: { version: null, source: 'Not queried', confidence: Evidence.UNKNOWN },
      protocol: { id: this.protocolId, name: 'K686 receiver' },
      transport: this.transport,
      battery: null,
      fields: [
        {
          key: 'modelCode',
          label: 'Model code',
          value: K686_CODE,
          confidence: Evidence.OBSERVED,
          source: 'Receiver identity',
        },
      ],
    };
  }

  getCapabilities(): Capabilities {
    const caps = emptyCapabilities();
    caps.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
    });
    if (this.ready)
      caps.rgb = configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: 'K686 receiver settings and full read-back',
        note: 'Colors preview seven onboard presets. Static at zero brightness turns lighting off.',
      });
    return caps;
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: labels.map((label, i) => ({
        id: i + 1,
        name: label,
        controls: {
          color: i < 2,
          colorful: false,
          brightness: true,
          speed: i !== 0,
          direction: [],
        },
      })),
      brightness: { min: 0, max: 4 },
      speed: { min: 0, max: 4 },
      palette: presets.map((c) => ({ ...c })),
    };
  }

  private async current() {
    const session = this.session;
    if (!session || !this.ready) throw new ProtocolError('K686 lighting unavailable.');
    // A sleeping keyboard does not answer. That is no reason to switch lighting off until the next connection.
    const frames = await session.read();
    return { session, frames, config: decode(frames) };
  }

  override getRgbConfig(): Promise<RgbConfig> {
    return this.lock.run(async () => (await this.current()).config);
  }

  override setRgbConfig(cfg: RgbConfig): Promise<void> {
    return this.lock.run(async () => {
      const { session, frames } = await this.current();
      const { effect, color } = cfg;
      const { frame, at } = slot(frames, effect);
      const brightness = level(cfg.brightness);
      const speed = level(cfg.speed);
      if (cfg.colorful) throw new ProtocolError('K686 color cycling is unavailable.');
      let flags = frame[at + 1]!;
      if (effect <= 2) {
        const index = presets.findIndex(
          (c) => c.r === color.r && c.g === color.g && c.b === color.b,
        );
        if (index < 0) throw new ProtocolError('Choose a K686 preset.');
        flags = (flags & 0xf0) | index;
      }
      if (effect !== 1) flags = (speed << 4) | (flags & 15);
      const first = frames[0]!;
      if (first[14] === effect && frame[at] === brightness && frame[at + 1] === flags) return;
      first[14] = effect;
      frame[at] = brightness;
      frame[at + 1] = flags;
      await session.commit(frames);
    });
  }
}
