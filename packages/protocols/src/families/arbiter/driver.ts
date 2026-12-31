import {
  BaseKeyboardDriver,
  configurable,
  emptyCapabilities,
  encodes,
  Evidence,
  feature,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  TimeoutError,
  travelScale,
} from '@openkey/core';
import type {
  DeviceInfo,
  EffectCatalog,
  KeyAction,
  KeymapState,
  LayerId,
  RgbConfig,
} from '@openkey/core';
import type { HidDeviceGroup, HidTransport } from '@openkey/hid';
import { ARBITER_PROTOCOL_ID, effects, SOURCE } from './constants.js';
import { defaults, editLayer, encode, readLayer } from './keys.js';
import { arbiterLayout } from './models.js';
import type { ArbiterModel } from './models.js';
import { ArbiterSession } from './session.js';
import type { Section } from './session.js';

interface Distance {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}

const off = -1;

function integer(value: number, min: number, max: number) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new ProtocolError('Value outside the supported range.');
  return value;
}

export class ArbiterDriver extends BaseKeyboardDriver {
  readonly protocolId = ARBITER_PROTOCOL_ID;
  readonly transport = 'usb';
  readonly travelMm = { full: 4, step: 0.1, min: 0.1, max: 3.8, rtMin: 0.1, rtMax: 2.4 };
  /** The keyboard stores one distance for both directions and has no way to switch it off. */
  readonly sameRt = true;
  readonly rtFixed = true;
  private session?: ArbiterSession;
  private version: string | null = null;
  private available = new Set<Section>();

  constructor(
    private group: HidDeviceGroup,
    private model: ArbiterModel,
    private open: () => Promise<HidTransport>,
    private timeoutMs?: number,
  ) {
    super();
  }

  async connect() {
    await this.disconnect();
    const s = new ArbiterSession(await this.open(), this.model, this.timeoutMs);
    this.session = s;
    try {
      this.version = await s.firmware().catch((error) => {
        if (error instanceof TimeoutError) return null;
        throw error;
      });
      for (const part of ['distances', 'bindings', 'lighting'] as const) {
        try {
          await s.read(part);
          this.available.add(part);
        } catch (error) {
          if (!(error instanceof TimeoutError)) throw error;
        }
      }
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  async disconnect() {
    const old = this.session;
    this.available.clear();
    this.session = undefined;
    this.version = null;
    await old?.transport.close();
  }

  private channel(part: Section) {
    if (!this.session || !this.available.has(part)) throw new ProtocolError('Setting unavailable.');
    return this.session;
  }

  getLayout() {
    return arbiterLayout(this.model);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const layout = this.getLayout();
    return {
      identity: this.group.identity,
      model: layout.name,
      profileId: layout.id,
      firmware: {
        version: this.version,
        confidence: this.version ? Evidence.OBSERVED : Evidence.UNKNOWN,
        source: 'Keyboard firmware reply',
      },
      protocol: { id: this.protocolId, name: 'Arbiter Studio' },
      transport: this.transport,
      fields: [],
    };
  }

  getCapabilities() {
    const c = emptyCapabilities();
    const writable = (note?: string) =>
      configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: SOURCE,
        note,
      });
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
    });
    if (this.available.has('bindings')) {
      c.keymap = writable();
      if (this.model.layers === 2) c.fnLayer = writable();
    }
    if (this.available.has('distances')) {
      c.actuation = writable();
      c.rapidTrigger = writable('Press and release share one distance. It cannot be turned off.');
    }
    if (this.available.has('lighting')) c.rgb = writable('The seven colours stay unchanged.');
    return c;
  }

  override canAssign(action: KeyAction) {
    return encodes(action, encode);
  }
  override getKeyActionKinds() {
    return ['default', 'keyboard', 'consumer'] as const;
  }

  override async getKeymap(layer: LayerId = 'base') {
    const factory = defaults(this.model, this.getLayout(), layer);
    return readLayer(await this.channel('bindings').read('bindings'), layer, factory);
  }

  override async setKeymap(state: KeymapState) {
    const factory = defaults(this.model, this.getLayout(), state.layer);
    await this.channel('bindings').change('bindings', (data) => editLayer(data, state, factory));
  }

  async getActuations(): Promise<Distance[]> {
    const data = await this.channel('distances').read('distances');
    const { fromStep } = travelScale(this.travelMm);
    return Array.from({ length: this.model.keys }, (_, slot) => {
      const rt = fromStep(data[2 * slot + 1]!);
      return { actuationPoint: fromStep(data[2 * slot]!), rtDown: rt, rtUp: rt, continuous: false };
    });
  }

  async setActuations(changes: Record<number, Distance>) {
    const scale = travelScale(this.travelMm);
    await this.channel('distances').change('distances', (data) => {
      for (const [key, value] of Object.entries(changes)) {
        const slot = integer(Number(key), 0, this.model.keys - 1);
        if (String(slot) !== key || value.continuous || value.rtDown !== value.rtUp)
          throw new ProtocolError('Use one rapid trigger distance for both directions.');
        const patch = (i: number, v: number, max: number) => {
          if (v === scale.fromStep(data[i]!)) return;
          const step = integer(scale.toStep(integer(v, 0, 255)), 1, max);
          if (scale.fromStep(step) !== v) throw new ProtocolError('Use steps of 0.1 mm.');
          data[i] = step;
        };
        patch(slot * 2, value.actuationPoint, scale.max);
        patch(slot * 2 + 1, value.rtDown, scale.rtMax);
      }
    });
  }

  override getRgbEffects(): EffectCatalog {
    return {
      offEffect: off,
      brightness: { min: 0, max: 255 },
      speed: { min: 0, max: 255 },
      effects: ['Off', ...effects].map((name, index) => ({
        id: index - 1,
        name,
        controls: {
          color: false,
          colorful: false,
          direction: [],
          brightness: index > 0,
          speed: index > 0,
        },
      })),
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const b = await this.channel('lighting').read('lighting');
    return {
      effect: b[0] ? b[1]! : off,
      brightness: b[2]!,
      speed: b[3]!,
      color: { r: b[5]!, g: b[6]!, b: b[7]! },
      colorful: false,
      direction: 'left',
    };
  }

  override async setRgbConfig(config: RgbConfig) {
    const effect = integer(config.effect, off, effects.length - 1);
    const brightness = integer(config.brightness, 0, 255);
    const speed = integer(config.speed, 0, 255);
    await this.channel('lighting').change('lighting', (b) => {
      if (effect === off) b[0] = 0;
      else b.set([b[0] || 1, effect, brightness, speed]);
    });
  }
}
