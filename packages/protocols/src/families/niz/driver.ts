import {
  BaseKeyboardDriver,
  configurable,
  emptyCapabilities,
  Evidence,
  feature,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  TimeoutError,
  encodes,
  fitMacro,
  validateMacro,
} from '@openkey/core';
import type {
  DeviceInfo,
  KeyActionKind,
  KeymapState,
  LayerId,
  Macro,
  MacroLimits,
  PerKeyRgb,
  TransportMode,
  KeyAction,
} from '@openkey/core';
import type { HidDeviceGroup, HidTransport } from '@openkey/hid';
import { action, assign, codesOf, guardFn, install, macroAt, same, unpack } from './codec.js';
import type { Table } from './codec.js';
import { check, NIZ_PROTOCOL_ID, NIZ_SOURCE, Op, packet } from './constants.js';
import { nizLayout } from './models.js';
import type { NizModel } from './models.js';
import { NizSession } from './session.js';

const layers: LayerId[] = ['base', 'fn', 'layer2'];

async function optional<T>(work: Promise<T>) {
  try {
    return await work;
  } catch (e) {
    if (!(e instanceof TimeoutError)) throw e;
    return undefined;
  }
}

function compare(expected: Uint8Array[], actual: Uint8Array[]) {
  if (expected.length !== actual.length || expected.some((b, i) => !same(b, actual[i]!)))
    throw new ReadbackMismatchError('NiZ returned different data after the write.');
}

export class NizDriver extends BaseKeyboardDriver {
  readonly protocolId = NIZ_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session?: NizSession;
  private version = '';
  private count?: Uint8Array;
  private maps?: Uint8Array[];
  private rgb?: Uint8Array;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private group: HidDeviceGroup,
    private m: NizModel,
    private open: () => Promise<HidTransport>,
    private sleep?: (ms: number) => Promise<void>,
  ) {
    super();
    this.transport = group.transportHint;
  }

  async connect() {
    const s = new NizSession(await this.open(), this.m, this.sleep);
    this.session = s;
    const info = await s.identify();
    this.version = info.version;
    this.maps = (await optional(s.table()))?.flat();
    this.rgb = info.rgb ? await optional(s.data(true)) : undefined;
    this.count = await optional(s.data(false));
  }

  async disconnect() {
    const s = this.session;
    this.session = undefined;
    this.maps = this.rgb = undefined;
    this.count = undefined;
    await s?.io.close();
  }

  private run<T>(job: (s: NizSession) => Promise<T>) {
    const s = this.session;
    const result = this.queue.then(() => {
      if (!s || s !== this.session) throw new ProtocolError('NiZ disconnected.');
      return job(s);
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  getLayout() {
    return nizLayout(this.m, !!this.rgb);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const layout = this.getLayout();
    const counts = this.count && new DataView(this.count.buffer, this.count.byteOffset);
    return {
      model: layout.name,
      profileId: layout.id,
      identity: this.group.identity,
      firmware: { version: this.version, source: NIZ_SOURCE, confidence: Evidence.OBSERVED },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'NiZ EC' },
      battery: null,
      fields: counts
        ? layout.keys.map((k) => ({
            key: 'count-' + k.slot,
            label: k.label + ' presses (' + (k.slot + 1) + ')',
            value: String(counts.getUint32(4 * k.slot, true)),
            confidence: Evidence.OBSERVED,
            source: 'Keyboard at connection',
          }))
        : [],
    };
  }

  getCapabilities() {
    const c = emptyCapabilities();
    const write = (note: string) =>
      configurable('device', true, Evidence.INFERRED, {
        note,
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: NIZ_SOURCE,
      });
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: NIZ_SOURCE,
    });
    if (this.maps) {
      c.keymap = write('Back up first. Each edit rewrites and checks the whole map.');
      c.fnLayer = write('Fn keys must match on all three layers.');
      c.macros = write('Each macro replaces a key, in layer order. Use taps and delays.');
    }
    if (this.rgb) {
      c.perKeyRgb = this.maps
        ? write('The full colour table is read back.')
        : feature(FeatureStatus.READ_ONLY, {
            read: 'device',
            confidence: Evidence.OBSERVED,
            source: NIZ_SOURCE,
            note: 'Reconnect to load the keymap before editing colours.',
          });
    }
    return c;
  }

  override getLayerIds() {
    return layers.slice();
  }
  override getLayerLabel(id: LayerId) {
    return ['Base', 'Right Fn', 'Left Fn'][layers.indexOf(id)];
  }
  override canAssign(action: KeyAction): boolean {
    return encodes(action, codesOf);
  }
  override getKeyActionKinds(): KeyActionKind[] {
    // A macro lives on its own key: the macro page puts it there.
    return ['keyboard', 'disabled', 'special'];
  }
  override getSpecialActions() {
    return [
      { code: 156, label: 'Right Fn' },
      { code: 166, label: 'Left Fn' },
    ];
  }

  private view(t: Table, layer: LayerId): KeymapState {
    const bank = layers.indexOf(layer);
    check(bank >= 0);
    const slots: KeymapState['slots'] = {};
    for (let slot = 0; slot < this.m.size; slot++) {
      const i = bank * this.m.size + slot;
      slots[slot] = action(t[i]!, i);
    }
    return { layer, slots, provenance: 'device' };
  }

  override getKeymap(layer: LayerId = 'base') {
    return this.run(async (s) => this.view(await s.table(), layer));
  }

  override getFnLayers() {
    return this.run(async (s) => {
      const t = await s.table();
      return layers.slice(1).map((id) => this.view(t, id));
    });
  }

  private async preflight(s: NizSession) {
    check(this.maps && (await s.identify()).version === this.version);
    const t = await s.table();
    const frames = t.flat();
    if (this.maps.length !== frames.length || this.maps.some((p, i) => !same(p, frames[i]!)))
      throw new ProtocolError('NiZ keymap changed. Reconnect before editing.');
    return t;
  }

  private edit(change: (t: Table) => void) {
    return this.run(async (s) => {
      const t = await this.preflight(s);
      const original = t.flat().map((p) => p.slice());
      change(t);
      guardFn(t, this.m.size);
      const target = t.flat();
      unpack(this.m, target);
      if (original.length === target.length && target.every((p, i) => same(p, original[i]!)))
        return;
      await s.transfer(target, false);
      compare(target, (await s.table()).flat());
      this.maps = target;
    });
  }

  override setKeymap(state: KeymapState) {
    return this.setFnLayers([state]);
  }

  override setFnLayers(states: KeymapState[]) {
    return this.edit((t) => {
      for (const { layer, slots } of states) {
        const bank = layers.indexOf(layer);
        check(bank >= 0);
        for (const [key, next] of Object.entries(slots)) {
          const slot = Number(key);
          check(Number.isInteger(slot) && slot >= 0 && slot < this.m.size);
          const i = bank * this.m.size + slot;
          const old = action(t[i]!, i);
          if (next.kind === 'special' || old.kind === 'special') {
            for (let j = slot; j < 3 * this.m.size; j += this.m.size) {
              if (j !== i) assign(t, j, next.kind === 'special' ? next : { kind: 'disabled' });
            }
          }
          assign(t, i, next);
        }
      }
    });
  }

  override getMacroPlayModes() {
    return ['once', 'repeat'] as const;
  }
  override getMacroLimits(): MacroLimits {
    const { keys } = this.getLayout();
    return {
      slots: this.m.size * 3,
      storageBytes: 0,
      minDelayMs: 0,
      maxDelayMs: 65535,
      tapsOnly: true,
      keysOnly: true,
      slotNames: layers.flatMap((id, bank) =>
        keys.map((k) => (bank ? this.getLayerLabel(id) + ' + ' : '') + k.label),
      ),
    };
  }
  override getMacros() {
    return this.run(async (s) => {
      const t = await s.table();
      return t.slice(0, this.m.size * 3).flatMap((entry, i) => macroAt(entry, i) ?? []);
    });
  }

  override setMacros(macros: Macro[]) {
    return this.edit((t) => {
      const limits = this.getMacroLimits();
      const seen = new Set<number>();
      for (const macro of macros) {
        const i = macro.index;
        check(Number.isInteger(i) && i >= 0 && i < this.m.size * 3 && !seen.has(i));
        seen.add(i);
        const problems = validateMacro(macro, limits);
        if (problems.length) throw new ProtocolError(`Macro: ${problems.join('; ')}.`);
        install(t, fitMacro(macro, limits));
      }
    });
  }

  override getPerKeyRgb() {
    return this.run(async (s) => {
      check(this.rgb);
      const data = await s.data(true);
      const colors: PerKeyRgb = {};
      for (let i = 0; i < data.length; i += 3)
        colors[i / 3] = { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
      return colors;
    });
  }

  override setPerKeyRgb(colors: PerKeyRgb) {
    return this.run(async (s) => {
      check(this.rgb);
      const before = (await this.preflight(s)).flat();
      const data = await s.data(true);
      if (!same(this.rgb, data))
        throw new ProtocolError('NiZ colours changed. Reconnect before editing.');
      for (const [key, { r, g, b }] of Object.entries(colors)) {
        const slot = Number(key);
        check(Number.isInteger(slot) && slot >= 0 && slot < this.m.size);
        check([r, g, b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255));
        data.set([r, g, b], 3 * slot);
      }
      const body: Uint8Array[] = [];
      for (let i = 0; i < data.length; i += 61) {
        const p = packet(Op.block);
        const chunk = data.subarray(i, i + 61);
        p[2] = chunk.length;
        p.set(chunk, 3);
        body.push(p);
      }
      await s.transfer(body, true);
      compare(before, (await s.table()).flat());
      compare([data], [await s.data(true)]);
      this.rgb = data;
    });
  }
}
