import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  TimeoutError,
  configurable,
  deepEqual,
  emptyCapabilities,
  encodes,
  feature,
} from '@openkey/core';
import type {
  DeviceInfo,
  KeyAction,
  KeyActionKind,
  KeymapState,
  LayerId,
  Macro,
  RgbConfig,
  SystemSettings,
} from '@openkey/core';
import type { HidDeviceGroup, HidTransport } from '@openkey/hid';
import { ID, MAPS, MODEL, SOURCE, bank } from './constants.js';
import { baseKey, mapStart, pack, specials, unpack } from './keys.js';
import { catalog, lights } from './lighting.js';
import { editSlot, limits, parseSlot } from './macros.js';
import { flowLiteLayout, physical } from './models.js';
import { FlowLiteSession } from './session.js';
import { fields, schema, setting, settings } from './settings.js';
import type { Field } from './settings.js';

const layers = Object.keys(MAPS) as LayerId[];

function knownDefault(layer: LayerId, slot?: number) {
  // The Mac right Alt assignment is unconfirmed.
  return layer === 'base' || (layer === 'layer2' && slot !== 87);
}

export class FlowLiteDriver extends BaseKeyboardDriver {
  readonly protocolId = ID;
  readonly transport = 'usb' as const;
  private session?: FlowLiteSession;
  private active = new Set<Field>();
  private maps = new Set<LayerId>();
  private light = false;
  private silent = new Set<number>();
  private blocked: number[] = [];
  private sleepNow?: number;

  constructor(
    private group: HidDeviceGroup,
    private open: () => Promise<HidTransport>,
  ) {
    super();
  }

  private link(enabled = true) {
    if (!enabled || !this.session) throw new ProtocolError('Feature unavailable.');
    return this.session;
  }

  private async track<T>(part: LayerId | number, operation: Promise<T>): Promise<T> {
    try {
      return await operation;
    } catch (e) {
      if (e instanceof TimeoutError) {
        if (typeof part === 'number') this.silent.add(part);
        else this.maps.delete(part);
      }
      throw e;
    }
  }

  async connect() {
    await this.disconnect();
    const s = new FlowLiteSession(await this.open());
    this.session = s;
    await s.identify();
    const available = async (read: () => Promise<unknown>) => {
      try {
        await read();
        return true;
      } catch (e) {
        if (e instanceof TimeoutError || e instanceof ProtocolError) return false;
        throw e;
      }
    };
    for (const f of fields) {
      if (f === 'fnSwitch') {
        try {
          await setting(s, f);
          this.active.add(f);
        } catch (e) {
          if (!(e instanceof TimeoutError)) throw e;
        }
      } else if (await available(() => setting(s, f))) this.active.add(f);
    }
    this.light = await available(() => lights(s));
    for (const layer of layers)
      if (await available(() => s.read(mapStart(layer), 512))) this.maps.add(layer);
    await this.scan(s);
  }

  async disconnect() {
    const old = this.session;
    this.session = undefined;
    this.active.clear();
    this.maps.clear();
    this.silent.clear();
    this.light = false;
    this.blocked = [];
    await old?.transport.close();
  }

  getLayout() {
    return flowLiteLayout();
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    this.link();
    return {
      model: MODEL,
      profileId: this.getLayout().id,
      identity: this.group.identity,
      firmware: { version: '1.66', confidence: Evidence.OBSERVED, source: 'Version reply' },
      transport: this.transport,
      protocol: { id: ID, name: MODEL },
      fields: [],
    };
  }

  getCapabilities() {
    const c = emptyCapabilities();
    const edit = (note: string) =>
      configurable('device', true, Evidence.INFERRED, {
        source: SOURCE,
        safety: SafetyLevel.SAFE_PERSISTENT,
        note,
      });
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      confidence: Evidence.OBSERVED,
      read: 'device',
    });
    if (this.maps.has('base') || this.maps.has('layer2'))
      c.keymap = edit('Unrecognised keys stay unchanged.');
    if (this.maps.has('fn') || this.maps.has('layer3')) c.fnLayer = edit('Separate Fn maps.');
    if (this.silent.size < limits.slots && this.session)
      c.macros = edit('Named slots, up to 70 presses and releases each.');
    if (this.light) c.rgb = edit('White backlight only.');
    if (this.active.has('sleepTime')) c.sleep = edit('Backlight timeout.');
    if (this.active.has('pollingRateHz')) c.pollingRate = edit('125–1000 Hz.');
    return c;
  }

  override getLayerIds() {
    return layers.filter((layer) => this.maps.has(layer));
  }
  override getLayerLabel(layer: LayerId) {
    return ['Windows', 'Windows Fn', 'Mac', 'Mac Fn'][layers.indexOf(layer)];
  }
  override getKeyActionKinds(layer: LayerId = 'base'): KeyActionKind[] {
    if (!this.maps.has(layer)) return [];
    const kinds: KeyActionKind[] = ['disabled', 'keyboard', 'consumer', 'mouse', 'special'];
    if (this.silent.size < limits.slots) kinds.push('macro');
    if (layer === 'base' || layer === 'layer2') kinds.push('default');
    return kinds;
  }
  override canAssign(action: KeyAction, layer: LayerId = 'base', slot?: number) {
    if (!this.maps.has(layer)) return false;
    return action.kind === 'default' ? knownDefault(layer, slot) : encodes(action, pack);
  }
  override getSpecialActions() {
    return specials.map((a) => ({ ...a }));
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const s = this.link(this.maps.has(layer));
    const b = await this.track(layer, s.read(mapStart(layer), 512));
    const slots: KeymapState['slots'] = {};
    for (const slot of physical.keys()) {
      const bytes = b.slice(4 * slot, 4 * slot + 4);
      slots[slot] =
        knownDefault(layer, slot) && baseKey(slot).every((v, i) => bytes[i] === v)
          ? { kind: 'default' }
          : unpack(bytes);
    }
    return { layer, slots, provenance: 'device' };
  }

  override async setKeymap({ layer, slots }: KeymapState) {
    const s = this.link(this.maps.has(layer));
    const start = mapStart(layer);
    const pending: [number, Uint8Array][] = [];
    for (const [key, action] of Object.entries(slots)) {
      const slot = Number(key);
      if (!physical.has(slot) || String(slot) !== key) throw new ProtocolError('Unknown key.');
      const at = start + slot * 4;
      const old = await this.track(layer, s.read(at, 4));
      if (action.kind === 'raw' && deepEqual(action.bytes, [...old])) continue;
      if (unpack(old).kind === 'raw') throw new ProtocolError('Unknown key record is protected.');
      const bytes =
        action.kind === 'default' && knownDefault(layer, slot) ? baseKey(slot) : pack(action);
      if (bytes.some((v, i) => v !== old[i])) pending.push([at, bytes]);
    }
    for (const [at, bytes] of pending) await this.track(layer, s.save(at, bytes));
  }

  override async getFnLayers() {
    const result: KeymapState[] = [];
    for (const layer of this.getLayerIds()) {
      if (layer === 'base') continue;
      try {
        result.push(await this.getKeymap(layer));
      } catch (e) {
        if (!(e instanceof TimeoutError)) throw e;
      }
    }
    return result;
  }
  override async setFnLayers(maps: KeymapState[]) {
    for (const map of maps) {
      if (!layers.includes(map.layer) || this.maps.has(map.layer)) await this.setKeymap(map);
    }
  }

  override getMacroPlayModes() {
    return ['once'] as const;
  }
  override getMacroLimits() {
    return { ...limits, unreadableSlots: [...this.silent, ...this.blocked].sort((a, b) => a - b) };
  }

  private async scan(s: FlowLiteSession) {
    const slots = [];
    this.blocked = [];
    for (let index = 0; index < limits.slots; index++) {
      if (this.silent.has(index)) continue;
      let bytes: Uint8Array;
      try {
        bytes = await s.read(bank(index), 384);
      } catch (e) {
        if (!(e instanceof TimeoutError || e instanceof ProtocolError)) throw e;
        this.silent.add(index);
        continue;
      }
      const macro = parseSlot(index, bytes);
      if (!macro) this.blocked.push(index);
      slots.push({ index, bytes, macro });
    }
    return slots;
  }

  override async getMacros() {
    const slots = await this.scan(this.link(this.silent.size < limits.slots));
    return slots.flatMap(({ macro }) => (macro?.events.length ? [macro] : []));
  }

  override async setMacros(macros: Macro[]) {
    const s = this.link(this.silent.size < limits.slots);
    const requested = new Map(macros.map((m) => [m.index, m]));
    if (
      requested.size !== macros.length ||
      macros.some((m) => !Number.isInteger(m.index) || m.index < 0 || m.index >= limits.slots)
    )
      throw new ProtocolError('Invalid macro slot.');
    const pending: [number, Uint8Array][] = [];
    const slots = await this.scan(s);
    if (macros.some((m) => this.silent.has(m.index)))
      throw new ProtocolError('Macro slot unavailable.');
    for (const { index, bytes, macro } of slots) {
      const next = requested.get(index);
      if (!macro) {
        if (next) throw new ProtocolError('Unknown macro is protected.');
        continue;
      }
      const data = editSlot(
        { index, events: next?.events ?? [], name: next?.name ?? macro.name },
        bytes,
      );
      if (data.some((v, i) => v !== bytes[i])) pending.push([index, data]);
    }
    for (const [index, bytes] of pending) await this.track(index, s.save(bank(index), bytes));
  }

  override getRgbEffects() {
    return catalog();
  }
  override getRgbConfig() {
    return lights(this.link(this.light));
  }
  override async setRgbConfig(c: RgbConfig) {
    await lights(this.link(this.light), c);
  }
  override getSettingsSchema() {
    return schema(this.active, this.sleepNow);
  }
  override async getSystemSettings() {
    const now = await settings(this.link(), this.active);
    this.sleepNow = now.sleepTime;
    return now;
  }
  override async setSystemSettings(next: SystemSettings) {
    await settings(this.link(), this.active, next);
  }
  override getPollingRate() {
    return setting(this.link(this.active.has('pollingRateHz')), 'pollingRateHz');
  }
  override setPollingRate(hz: number) {
    return this.setSystemSettings({ pollingRateHz: hz });
  }
}
