import {
  BaseKeyboardDriver,
  BusyError,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  configurable,
  emptyCapabilities,
  feature,
  layerIdAt,
  layerIndex,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  KeyActionKind,
  KeyboardLayout,
  KeymapState,
  LayerId,
} from '@openkey/core';
import type { ByteChannel } from '../zmk/rpc.js';
import { resolveBoard } from './boards.js';
import type { FocusIdentity } from './boards.js';
import { Focus } from './focus.js';
import type { FocusOptions } from './focus.js';
import { decodeKey, encodeKey, transparent } from './keycodes.js';

export const KALEIDOSCOPE_PROTOCOL_ID = 'kaleidoscope-focus';

function parseMap(text: string, size: number): number[] {
  const words = text.split(/\s+/);
  if (words.length % size || words.some((w) => !/^\d+$/.test(w) || Number(w) > 65535))
    throw new ProtocolError('Invalid Focus keymap length or key code.');
  return words.map(Number);
}

export class KaleidoscopeDriver extends BaseKeyboardDriver {
  readonly protocolId = KALEIDOSCOPE_PROTOCOL_ID;
  readonly transport = 'usb';
  private readonly focus: Focus;
  private board?: ReturnType<typeof resolveBoard>;
  private codes: number[] = [];
  private offset = 0;
  private version = '';
  private hardware = '';
  private defaultLayer = '';
  private busy = false;

  constructor(
    channel: ByteChannel,
    private readonly identity: FocusIdentity,
    options: FocusOptions = {},
  ) {
    super();
    this.focus = new Focus(channel, options);
  }

  async connect(): Promise<void> {
    if (this.busy) throw new BusyError('Focus');
    this.busy = true;
    this.codes = [];
    try {
      const board = resolveBoard(this.identity);
      const helpText = await this.focus.command('help');
      const help = new Set(helpText.split(/\r?\n/).map((s) => s.trim()));
      if (!help.has('keymap.custom'))
        throw new ProtocolError('Focus help did not list keymap.custom.');
      const optional = (name: string) => (help.has(name) ? this.focus.command(name) : '');
      this.version = await this.focus.command('version');
      this.hardware = await optional('hardware.version');
      this.board = board.hasVariants
        ? resolveBoard(this.identity, await optional('hardware.layout'))
        : board;
      if (!help.has('keymap.onlyCustom'))
        throw new ProtocolError(
          'This firmware does not report how it numbers its layers (keymap.onlyCustom), so OpenKey cannot edit it safely. Update the keyboard with its own software first.',
        );
      const only = await this.focus.command('keymap.onlyCustom');
      if (only !== '0' && only !== '1') throw new ProtocolError('Unknown Focus layer numbering.');
      this.offset = 0;
      if (only === '0') {
        const defaults = await this.focus.command('keymap.default');
        this.offset = parseMap(defaults, board.keysPerLayer).length / board.keysPerLayer;
      }
      this.defaultLayer = await optional('settings.defaultLayer');
      this.codes = parseMap(await this.focus.command('keymap.custom'), board.keysPerLayer);
    } finally {
      this.busy = false;
    }
  }

  async disconnect(): Promise<void> {
    this.codes = [];
    await this.focus.close();
  }

  private connected() {
    if (!this.board || !this.codes.length) throw new ProtocolError('Connect to Focus first.');
    return this.board;
  }

  getLayout(): KeyboardLayout {
    if (!this.board) throw new ProtocolError('Connect to Focus first.');
    return this.board.layout;
  }

  override getLayerIds(): readonly LayerId[] {
    if (!this.board || !this.codes.length) return ['base'];
    const length = this.codes.length / this.board.keysPerLayer;
    return Array.from({ length }, (_, i) => layerIdAt(i));
  }

  override getKeyActionKinds(): readonly KeyActionKind[] {
    return ['disabled', 'keyboard', 'consumer', 'layer', 'special', 'raw'];
  }

  override getSpecialActions() {
    return [transparent];
  }

  private start(layer: LayerId): number {
    if (!this.getLayerIds().includes(layer)) throw new ProtocolError('Unknown custom layer.');
    return layerIndex(layer) * this.connected().keysPerLayer;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const start = this.start(layer);
    const slots: KeymapState['slots'] = {};
    for (const { slot } of this.getLayout().keys)
      slots[slot] = decodeKey(this.codes[start + slot]!, this.offset);
    return { layer, slots, provenance: 'device', updatedAt: new Date().toISOString() };
  }

  override async getFnLayers(): Promise<KeymapState[]> {
    const ids = this.getLayerIds().slice(1);
    return Promise.all(ids.map((id) => this.getKeymap(id)));
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    return this.setFnLayers([state]);
  }

  override async setFnLayers(states: KeymapState[]): Promise<void> {
    if (this.busy) throw new BusyError('Focus');
    this.busy = true;
    try {
      const { layout, keysPerLayer } = this.connected();
      const fresh = parseMap(await this.focus.command('keymap.custom'), keysPerLayer);
      if (fresh.length !== this.codes.length)
        throw new ProtocolError('Focus layer count changed. Reconnect the keyboard.');
      this.codes = fresh;
      const next = fresh.slice();
      const physical = new Set(layout.keys.map((k) => String(k.slot)));
      for (const state of states) {
        const start = this.start(state.layer);
        for (const [slot, action] of Object.entries(state.slots)) {
          if (!physical.has(slot)) throw new ProtocolError('Unknown physical key slot.');
          if (action.kind === 'default') continue;
          const i = start + Number(slot);
          if (action.kind === 'layer' && action.layer >= fresh.length / keysPerLayer) {
            if (encodeKey(action, this.offset) === fresh[i]) continue;
            throw new ProtocolError('Layer target does not exist.');
          }
          next[i] = encodeKey(action, this.offset, fresh[i]);
        }
      }
      if (next.every((v, i) => v === fresh[i])) return;
      await this.focus.command('keymap.custom', next);
      const back = await this.focus.command('keymap.custom');
      try {
        this.codes = parseMap(back, keysPerLayer);
      } catch {
        throw new ReadbackMismatchError('Focus returned an invalid keymap after writing.');
      }
      if (this.codes.length !== next.length || next.some((v, i) => v !== this.codes[i]))
        throw new ReadbackMismatchError('Focus keymap differs after writing.');
    } finally {
      this.busy = false;
    }
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'Focus version',
    });
    const support = configurable('device', true, Evidence.OBSERVED, {
      source: 'device',
      safety: SafetyLevel.SAFE_PERSISTENT,
      note: 'Focus rewrites the whole keymap in flash once per apply and verifies every key.',
    });
    if (this.codes.length) {
      c.keymap = support;
      c.fnLayer =
        this.getLayerIds().length > 1
          ? { ...support }
          : feature(FeatureStatus.NOT_SUPPORTED, { note: 'One custom layer.' });
    }
    for (const id of ['rgb', 'perKeyRgb', 'lightZones', 'macros'] as const)
      c[id] = feature(FeatureStatus.UNKNOWN, {
        note: 'Documented but not implemented in OpenKey. See Bazecor or Chrysalis.',
      });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const { model, layout } = this.connected();
    return {
      model,
      profileId: layout.id,
      identity: { ...this.identity, productName: model },
      firmware: {
        version: this.version || null,
        source: 'Focus version',
        confidence: Evidence.OBSERVED,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'Kaleidoscope Focus' },
      battery: null,
      fields: [
        {
          key: 'hardware',
          label: 'Hardware',
          value: this.hardware,
          source: 'hardware.version',
          confidence: Evidence.OBSERVED,
        },
        {
          key: 'defaultLayer',
          label: 'Default firmware layer',
          value: this.defaultLayer,
          source: 'settings.defaultLayer',
          confidence: Evidence.OBSERVED,
        },
      ].filter((field) => field.value),
    };
  }
}
