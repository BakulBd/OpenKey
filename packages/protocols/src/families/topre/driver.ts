import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  TimeoutError,
  configurable,
  emptyCapabilities,
  feature,
  encodes,
} from '@openkey/core';
import type { DeviceInfo, LayerId, KeymapState, KeyAction } from '@openkey/core';
import type { HidDeviceGroup, HidTransport } from '@openkey/hid';
import { Read, TOPRE_PROTOCOL_ID } from './constants.js';
import { decodeLayer, encodeAction, topreLayout } from './codec.js';
import { hasChart, isRc } from './models.js';
import type { TopreModel } from './models.js';
import { ShortcutUnavailable, TopreSession } from './session.js';

async function optional<T>(p: Promise<T>) {
  try {
    return await p;
  } catch (error) {
    if (error instanceof TimeoutError) return undefined;
    throw error;
  }
}

export class TopreDriver extends BaseKeyboardDriver {
  readonly protocolId = TOPRE_PROTOCOL_ID;
  readonly transport;
  private session?: TopreSession;
  private info?: DeviceInfo;
  private maps = false;
  private writable = false;
  private snapshot?: Uint8Array[];
  /** Fn keys that hold a shortcut, which OpenKey keeps as it is. */
  private shortcuts: ReadonlySet<number> = new Set();

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly model: TopreModel,
    private readonly open: () => Promise<HidTransport>,
  ) {
    super();
    this.transport = group.transportHint;
  }

  async connect() {
    await this.disconnect();
    const s = new TopreSession(await this.open(), this.model);
    this.session = s;
    try {
      const { model, type, revision, version } = await s.identify();
      const confidence = Evidence.OBSERVED;
      const fields: DeviceInfo['fields'] = [];
      const add = (key: string, label: string, value: string, source: string) =>
        fields.push({ key, label, value, confidence, source });
      add('type', 'Model code', type, '02');
      if (revision) add('revision', 'Revision', revision, '02');
      if (!isRc(this.model)) {
        const dip = await optional(s.request(Read.switches));
        dip?.slice(0, 6).forEach((v, i) => {
          if (v > 1) throw new ProtocolError('Invalid DIP switch.');
          add('dip' + (i + 1), 'DIP ' + (i + 1), v ? 'On' : 'Off', '05');
        });
        const mode = await optional(s.profile());
        if (mode !== undefined) {
          add('mode', 'Profile', String(mode), '06');
          if (hasChart(this.model)) {
            this.maps = !!(await optional(this.checkLayers(s, mode, !!dip)));
          }
        }
      }
      this.info = {
        model,
        fields,
        identity: this.group.identity,
        profileId: this.getLayout().id,
        firmware: { version, confidence, source: '02' },
        transport: this.transport,
        protocol: { id: this.protocolId, name: 'Topre' },
      };
    } catch (error) {
      await this.disconnect();
      throw error;
    }
  }

  private async checkLayers(s: TopreSession, mode: number, hasDip: boolean) {
    const visible = [await s.request(Read.layer, mode, 0), await s.request(Read.layer, mode, 1)];
    try {
      await s.request(Read.layer, mode | 16, 0);
      const fn = await s.request(Read.layer, mode | 16, 1);
      this.shortcuts = new Set([...fn.keys()].filter((slot) => fn[slot]));
    } catch (error) {
      if (!(error instanceof TimeoutError || error instanceof ShortcutUnavailable)) throw error;
      // A late shortcut reply is indistinguishable from a visible layer.
      this.snapshot = visible;
      return true;
    }
    this.writable = hasDip && !!(await optional(s.request(Read.sleep)));
    return true;
  }

  async disconnect() {
    const s = this.session;
    this.session = undefined;
    this.info = undefined;
    this.maps = false;
    this.snapshot = undefined;
    this.shortcuts = new Set();
    this.writable = false;
    await s?.transport.close();
  }

  async getDeviceInfo() {
    if (!this.info) throw new ProtocolError('Topre keyboard disconnected.');
    return this.info;
  }

  getLayout() {
    const layout = topreLayout(this.model);
    if (!this.shortcuts.size) return layout;
    const locked = (slot: number) => this.shortcuts.has(slot);
    return {
      ...layout,
      keys: layout.keys.map((k) => (locked(k.slot) ? { ...k, fnLocked: true } : k)),
    };
  }

  getCapabilities() {
    const c = emptyCapabilities();
    const read = (source: string) =>
      feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        source,
      });
    c.deviceInfo = read('Topre device reply');
    if (this.maps) {
      const layer = (source: string) =>
        this.writable
          ? configurable('device', true, Evidence.INFERRED, {
              source,
              safety: SafetyLevel.SAFE_PERSISTENT,
              note: 'Changes apply to the active profile and are read back.',
            })
          : read(this.snapshot ? 'HHKB JIS snapshot at connection, shortcuts unavailable' : source);
      c.keymap = layer('HHKB JIS standard layer');
      c.fnLayer = layer('HHKB JIS Fn layer');
    }
    return c;
  }

  override canAssign(action: KeyAction): boolean {
    return encodes(action, encodeAction);
  }
  override getKeyActionKinds(layer: LayerId = 'base') {
    return this.writable && (layer === 'base' || layer === 'fn') ? (['keyboard'] as const) : [];
  }

  override async setKeymap(state: KeymapState) {
    if (!this.session || !this.writable) return super.setKeymap(state);
    await this.session.update(state);
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const s = this.session;
    if (!s || !this.maps || (layer !== 'base' && layer !== 'fn')) return super.getKeymap(layer);
    const fn = layer === 'fn' ? 1 : 0;
    if (this.snapshot)
      return decodeLayer(this.getLayout(), layer, this.snapshot[fn]!, new Uint8Array(0));
    const mode = await s.profile();
    const map = await s.request(Read.layer, mode, fn);
    const extra = await s.request(Read.layer, mode | 16, fn);
    return decodeLayer(this.getLayout(), layer, map, extra);
  }
}
