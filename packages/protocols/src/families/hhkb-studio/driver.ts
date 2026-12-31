import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyBlockedError,
  SafetyLevel,
  TimeoutError,
  configurable,
  emptyCapabilities,
  feature,
  encodes,
} from '@openkey/core';
import type {
  DeviceInfo,
  KeyActionKind,
  KeymapState,
  LayerId,
  TransportMode,
  KeyAction,
} from '@openkey/core';
import type { HidDeviceGroup } from '@openkey/hid';
import { LoggingTransport } from '@openkey/hid';
import type { DriverOptions } from '../../registry.js';
import { HHKB_STUDIO_PROTOCOL_ID, SOURCE } from './constants.js';
import { encodeAction, functions, layers } from './keys.js';
import { US, studioChannel, studioLayout } from './models.js';
import { StudioSession } from './session.js';

export class HhkbStudioDriver extends BaseKeyboardDriver {
  readonly protocolId = HHKB_STUDIO_PROTOCOL_ID;
  readonly transport: TransportMode;
  private readonly channel;
  private session?: StudioSession;
  private type?: string;
  private active?: number;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly opts: DriverOptions,
  ) {
    super();
    const channel = studioChannel(group);
    if (!channel) throw new ProtocolError('No Studio settings interface.');
    this.channel = channel;
    this.transport = group.transportHint;
  }

  async connect(): Promise<void> {
    const t = await this.group.openInterface(this.channel.iface);
    const s = new StudioSession(new LoggingTransport(t, this.opts.log));
    this.session = s;
    this.type = await s.identify(this.channel.model);
    if (this.channel.model === US) {
      try {
        this.active = await s.profile();
      } catch (error) {
        if (!(error instanceof TimeoutError)) throw error;
      }
    }
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = undefined;
    this.active = undefined;
    await s?.close();
  }

  getLayout() {
    return studioLayout(this.channel.model);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.group.identity,
      model: this.channel.model.name,
      profileId: this.getLayout().id,
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'HHKB Studio' },
      firmware: { version: null, source: SOURCE, confidence: Evidence.UNKNOWN },
      battery: null,
      fields: [
        {
          key: 'type',
          label: 'Model number',
          value: this.type ?? '',
          confidence: Evidence.OBSERVED,
          source: 'Studio model reply',
        },
      ],
    };
  }

  getCapabilities() {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: SOURCE,
    });
    if (this.active !== undefined) {
      const support = () =>
        configurable('device', true, Evidence.INFERRED, {
          safety: SafetyLevel.SAFE_PERSISTENT,
          source: SOURCE,
          note: 'Changes are read back. Delete cannot be reassigned.',
        });
      c.keymap = support();
      c.fnLayer = support();
      c.profiles = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        source: SOURCE,
        value: 'Profile ' + (this.active + 1) + ' of 4 at connection',
      });
    }
    return c;
  }

  override getLayerIds() {
    return this.active === undefined ? [] : layers;
  }

  override getLayerLabel(id: LayerId) {
    return ['Base', 'Fn1', 'Fn2', 'Fn3'][layers.indexOf(id)];
  }

  override canAssign(action: KeyAction): boolean {
    return encodes(action, encodeAction);
  }
  override getKeyActionKinds(): readonly KeyActionKind[] {
    return this.active === undefined ? [] : ['keyboard', 'special'];
  }

  override getSpecialActions() {
    return this.active === undefined ? [] : functions.map((f) => ({ ...f }));
  }

  private map(ids: readonly LayerId[], edits: KeymapState[], profile?: number) {
    if (!this.session || this.active === undefined)
      throw new ProtocolError('Studio keymap unavailable.');
    if ((edits.length || profile !== undefined) && !this.opts.allowExperimental)
      throw new SafetyBlockedError('Enable experimental writes first.');
    return this.session.keymap(ids, edits, profile);
  }

  // An explicit zero-based profile temporarily changes the active keyboard profile.
  override async getKeymap(layer: LayerId = 'base', profile?: number) {
    return (await this.map([layer], [], profile))[0]!;
  }

  override async setKeymap(state: KeymapState, profile?: number) {
    await this.map([], [state], profile);
  }

  override async getFnLayers(profile?: number) {
    return this.map(layers.slice(1), [], profile);
  }

  override async setFnLayers(states: KeymapState[], profile?: number) {
    const ids = states.map((s) => s.layer);
    if (ids.includes('base') || new Set(ids).size !== ids.length)
      throw new ProtocolError('Expected distinct Fn layers.');
    await this.map([], states, profile);
  }
}
