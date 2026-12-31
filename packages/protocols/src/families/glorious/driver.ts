import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  emptyCapabilities,
  feature,
} from '@openkey/core';
import {
  MemoryStateStore,
  ProtocolError,
  SafetyLevel,
  configurable,
  deepEqual,
  encodes,
  withoutDefaults,
} from '@openkey/core';
import type {
  DeviceInfo,
  KeyboardLayout,
  KeyAction,
  KeyActionKind,
  KeymapState,
  LayerId,
  Macro,
  MacroPlayMode,
  SettingsSchema,
  StateStore,
  SystemSettings,
} from '@openkey/core';
import { GLORIOUS_PROTOCOL_ID, LIMIT, SOURCE, rates, timers } from './constants.js';
import {
  commitFrames,
  encode,
  featureFrame,
  layerFrames,
  limits,
  output,
  steps,
} from './frames.js';
import { geometry } from './matrix.js';
import { series } from './models.js';
import type { GloriousSession } from './session.js';

const layers: readonly LayerId[] = ['base', 'fn', 'layer2'];
interface Mirror {
  maps: KeymapState['slots'][];
  macros: Macro[];
  settings: SystemSettings;
  /** Settings OpenKey has sent; the others are only the factory values. */
  sent?: string[];
}

export class GloriousDriver extends BaseKeyboardDriver {
  readonly protocolId = GLORIOUS_PROTOCOL_ID;
  readonly transport = 'usb';

  private state: Mirror;
  private pending = Promise.resolve();

  constructor(
    private readonly session: GloriousSession,
    private readonly store: StateStore = new MemoryStateStore(),
  ) {
    super();
    const settings: SystemSettings = {};
    if (this.polling) settings.pollingRateHz = 1000;
    if (this.eternal) {
      settings.keyResponseTime = session.board.productId === 0xb011 ? 16 : 8;
      settings.sleepTime = 255;
    }
    this.state = { maps: [{}, {}, {}], macros: [], settings };
  }

  private get eternal() {
    return this.session.board.channel === 'eternal';
  }
  private get polling() {
    return this.eternal || this.session.board.vendorId === 0x320f;
  }
  /** A layer or macro fills the longest report; a shorter one still takes the polling rate. */
  private get roomy() {
    return (
      this.eternal || this.session.size >= (series(this.session.board) === 'pairs' ? 255 : 263)
    );
  }
  private get programmable() {
    return this.roomy && ['pro', 'second', 'third'].includes(series(this.session.board));
  }

  async connect() {
    this.state = (await this.store.get<Mirror>(this.profileId)) ?? this.state;
    await this.session.open();
  }

  private change(plan: (next: Mirror) => Uint8Array[]) {
    const result = this.pending.then(async () => {
      const next = structuredClone(this.state);
      await this.session.send(plan(next));
      await this.store.set(this.profileId, next);
      this.state = next;
    });
    this.pending = result.catch(() => {});
    return result;
  }

  disconnect() {
    return this.session.close();
  }

  private get profileId() {
    const { vendorId, productId } = this.session.board;
    return `glorious-${vendorId.toString(16)}-${productId.toString(16)}`;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      identity: this.session.group.identity,
      model: this.session.board.name,
      profileId: this.profileId,
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'Glorious CORE' },
      firmware: { version: null, source: 'Unavailable', confidence: Evidence.UNKNOWN },
      fields: [],
    };
  }

  getCapabilities() {
    const caps = emptyCapabilities();
    caps.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.INFERRED,
      source: SOURCE,
      note: LIMIT,
    });
    for (const id of ['rgb', 'perKeyRgb'] as const) {
      caps[id] = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.INFERRED,
        source: SOURCE,
        blockedReason: LIMIT,
      });
    }
    const mirror = (note: string) =>
      configurable('mirror', true, Evidence.INFERRED, {
        acknowledged: false,
        safety: SafetyLevel.CAUTION,
        source: SOURCE,
        note,
      });
    const warning = this.eternal
      ? 'Only changed keys are sent to the active profile.'
      : 'Saving replaces the whole layer on profile 1, including changes made in Glorious CORE.';
    if (this.roomy) {
      caps.keymap = mirror(warning);
      caps.fnLayer = mirror(warning);
    }
    if (this.programmable)
      caps.macros = mirror(
        'The keyboard gets a macro when it is on a key and you save the key map.',
      );
    if (this.polling) caps.pollingRate = mirror('OpenKey shows its last polling rate.');
    if (this.eternal) {
      caps.keyResponse = mirror('Debounce in milliseconds.');
      caps.sleep = mirror('Turns off the lights after inactivity.');
    }
    return caps;
  }

  override getLayerIds() {
    return layers;
  }

  override getLayerLabel(layer: LayerId) {
    const index = layers.indexOf(layer);
    return index < 0 ? undefined : 'Layer ' + (index + 1);
  }

  override getKeyActionKinds(): KeyActionKind[] {
    if (!this.roomy) return [];
    const kinds: KeyActionKind[] = ['default', 'disabled', 'keyboard', 'consumer', 'mouse'];
    if (this.programmable) kinds.push('macro');
    return kinds;
  }

  override canAssign(action: KeyAction, layer: LayerId = 'base', slot?: number) {
    if (!layers.includes(layer) || !this.getKeyActionKinds().includes(action.kind)) return false;
    if (slot !== undefined && !this.getLayout().keys.some((k) => k.slot === slot && !k.fnLocked))
      return false;
    const check = (a: KeyAction) => encode(this.session.board, a, this.state.macros);
    // Core treats macro references as prevalidated.
    if (action.kind === 'macro')
      return (
        this.state.macros.some((m) => m.index === action.index) &&
        this.getMacroPlayModes().includes(action.mode)
      );
    return encodes(action, check);
  }

  getLayout(): KeyboardLayout {
    return {
      id: this.profileId,
      name: this.session.board.name,
      ...geometry(this.session.board),
      source: SOURCE,
    };
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const slots = this.state.maps[layers.indexOf(layer)];
    if (!slots) throw new ProtocolError('Invalid Glorious layer.');
    return { layer, provenance: 'mirror', slots: structuredClone(slots) };
  }

  override setKeymap(map: KeymapState) {
    return this.setFnLayers([map]);
  }

  override async getFnLayers() {
    return Promise.all(layers.slice(1).map((id) => this.getKeymap(id)));
  }

  override setFnLayers(maps: KeymapState[]) {
    const edits = structuredClone(maps);
    return this.change((next) =>
      edits.flatMap(({ layer, slots }) => {
        const i = layers.indexOf(layer);
        const old = next.maps[i];
        if (!old) throw new ProtocolError('Invalid Glorious layer.');
        const frames = layerFrames(this.session.board, i, old, slots, next.macros);
        next.maps[i] = withoutDefaults(slots);
        return frames.concat(commitFrames(this.session.board, i));
      }),
    );
  }

  override getMacroPlayModes(): readonly MacroPlayMode[] {
    return ['once', 'toggle'];
  }

  override getMacroLimits() {
    if (!this.programmable) throw new ProtocolError('Macros unavailable.');
    return { ...limits };
  }

  override async getMacros() {
    this.getMacroLimits();
    return structuredClone(this.state.macros);
  }

  override async setMacros(macros: Macro[]) {
    this.getMacroLimits();
    const list = structuredClone(macros);
    await this.change((next) => {
      const packets = new Map(list.map((m) => [m.index, steps(m)] as const));
      if (packets.size !== list.length) throw new ProtocolError('Duplicate macro slot.');
      const used = new Set<number>();
      const frames: Uint8Array[] = [];
      next.maps.forEach((old, i) => {
        const slots = { ...old };
        let removed = false;
        for (const [slot, action] of Object.entries(old)) {
          if (action.kind !== 'macro') continue;
          if (packets.has(action.index)) used.add(action.index);
          else {
            delete slots[Number(slot)];
            removed = true;
          }
        }
        if (removed) {
          frames.push(...layerFrames(this.session.board, i, old, slots, list));
          next.maps[i] = slots;
        }
      });
      if (frames.length) frames.push(...commitFrames(this.session.board, 0));
      for (const m of list) {
        const previous = next.macros.find((v) => v.index === m.index);
        if (used.has(m.index) && !deepEqual(previous?.events, m.events))
          frames.push(packets.get(m.index)!);
      }
      next.macros = list;
      return frames;
    });
  }

  override getSettingsSchema(): SettingsSchema {
    const schema: SettingsSchema = {};
    if (this.polling)
      schema.pollingRateHz = rates.map((value) => ({ value, label: value + ' Hz' }));
    if (this.eternal) {
      schema.keyResponseTime = Array.from({ length: 30 }, (_, i) => ({
        value: i + 1,
        label: i + 1 + ' ms',
      }));
      schema.sleepTime = timers.map((value) => ({
        value,
        label: value === 255 ? 'Never' : value + ' min',
      }));
    }
    return schema;
  }

  override async getPollingRate() {
    if (!this.polling) throw new ProtocolError('Polling rate unavailable.');
    return this.state.settings.pollingRateHz!;
  }

  override setPollingRate(pollingRateHz: number) {
    return this.setSystemSettings({ pollingRateHz });
  }

  override setKeyResponse(keyResponseTime: number) {
    return this.setSystemSettings({ keyResponseTime });
  }

  override setSleepConfig({ sleepTime }: { sleepTime: number }) {
    return this.setSystemSettings({ sleepTime });
  }

  override async getSystemSettings() {
    if (!this.polling) throw new ProtocolError('Settings unavailable.');
    return { ...this.state.settings };
  }

  override setSystemSettings(settings: SystemSettings) {
    const entries = Object.entries(settings);
    return this.change((state) => {
      const next = state.settings;
      const sent = new Set(state.sent);
      const schema = this.getSettingsSchema();
      const frames: Uint8Array[] = [];
      for (const [key, value] of entries) {
        if (
          (key !== 'pollingRateHz' && key !== 'keyResponseTime' && key !== 'sleepTime') ||
          !schema[key]?.some((option) => option.value === value)
        )
          throw new ProtocolError('Invalid Glorious setting.');
        if (entries.length > 1 && sent.has(key) && next[key] === value) continue;
        sent.add(key);
        next[key] = value;
        if (key === 'pollingRateHz') {
          const index = rates.indexOf(value);
          if (this.eternal) frames.push(output(4, 0x17, index));
          else {
            const frame = featureFrame(8);
            frame.set([index, 1], 8);
            frames.push(frame);
          }
        } else {
          const debounce = key === 'keyResponseTime';
          const time = debounce ? value * 1000 : value === 255 ? 0 : value * 60;
          frames.push(output(4, debounce ? 0x1e : 0x23, time >> 8, time & 255));
        }
      }
      state.sent = [...sent];
      return frames;
    });
  }
}
