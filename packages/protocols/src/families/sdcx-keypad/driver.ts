import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  TimeoutError,
  bytesEqual,
  encodes,
  configurable,
  emptyCapabilities,
  feature,
  layerIdAt,
  layerIndex,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyAction,
  KeyActionKind,
  KeyboardLayout,
  KeymapState,
  LayerId,
  Macro,
  MacroLimits,
  PerKeyRgb,
  Rgb,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  EFFECT_OFF,
  SDCX_KEY_BYTES,
  SDCX_PROTOCOL_ID,
  SDCX_RGB_BYTES,
  SDCX_SOURCE,
  Sub,
} from './constants.js';
import { applyKeymap, controls, decodeKeymap, encodeKey } from './keys.js';
import { editArea, inspectArea, limits } from './macros.js';
import {
  applyPerKeyRgb,
  decodeLightConfig,
  decodePerKeyRgb,
  encodeLightBlock,
  lightBlocksMatch,
} from './lighting.js';
import { sdcxLayout } from './models.js';
import type { SdcxModel } from './models.js';
import { SdcxSession } from './session.js';
import type { SdcxDeviceConfig } from './session.js';

export class SdcxKeypadDriver extends BaseKeyboardDriver {
  readonly protocolId = SDCX_PROTOCOL_ID;
  readonly transport: TransportMode;
  private readonly layout: KeyboardLayout;
  private readonly validSlots: ReadonlySet<number>;
  private readonly validLights: ReadonlySet<number>;
  private readonly ledSlots: readonly number[];
  private session: SdcxSession | null = null;
  private config: SdcxDeviceConfig | null = null;
  private hasLight = false;
  private hasKeymap = false;
  private hasPerKeyRgb = false;
  private factory: Uint8Array | null = null;
  private protectedSlots: number[] | null = null;
  /** The colour behind the lighting last written; the keypad stores it rounded. */
  private chosen: { block: Uint8Array; color: Rgb } | null = null;
  private tail = Promise.resolve();

  private transaction<T>(work: () => Promise<T>): Promise<T> {
    const session = this.session;
    const result = this.tail.then(() => {
      if (!session || session !== this.session) throw new ProtocolError('Keypad disconnected.');
      return work();
    });
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly model: SdcxModel,
    private readonly opts: {
      store: StateStore;
      open: (iface: HidInterfaceInfo) => Promise<HidTransport>;
      timeoutMs?: number;
    },
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = sdcxLayout(model);
    this.validSlots = new Set(this.layout.keys.map((k) => k.slot));
    this.ledSlots = this.layout.keys.filter((k) => k.light !== null).map((k) => k.light!);
    this.validLights = new Set(this.ledSlots);
  }

  private s(): SdcxSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  private get layers(): number {
    return this.config?.layerCnt ?? 1;
  }

  async connect(): Promise<void> {
    await this.disconnect();
    const s = new SdcxSession(
      await this.opts.open(this.iface),
      this.opts.timeoutMs === undefined ? {} : { timeoutMs: this.opts.timeoutMs },
    );
    try {
      await this.initialize(s);
    } catch (error) {
      await s.transport.close().catch(() => undefined);
      throw error;
    }
  }

  private async initialize(s: SdcxSession): Promise<void> {
    const cfg = await s.getConfig();
    if (cfg.pid !== this.model.productId) {
      throw new ProtocolError(
        `Keypad reported product ID 0x${cfg.pid.toString(16)}; expected 0x${this.model.productId.toString(16)} (${this.model.model}). Nothing was changed.`,
      );
    }
    if (!cfg.version && !cfg.firmware) throw new ProtocolError('Missing keypad version.');

    // Optional probes time out silently on firmware that omits them without failing connect.
    const ask = async <T>(work: () => Promise<T>): Promise<T | null> => {
      try {
        return await work();
      } catch (e) {
        if (e instanceof TimeoutError) return null;
        throw e;
      }
    };

    const area = await ask(() => s.readArea(Sub.GET_MACROS));
    const protectedSlots = area ? inspectArea(area).unreadableSlots : null;
    const hasLight = this.model.effects.length > 0 && (await ask(() => s.getLightBlock())) !== null;
    let factory: Uint8Array | null = null;
    let hasKeymap = false;
    let hasPerKeyRgb = false;
    if (this.model.layout) {
      const span = this.span;
      factory = await ask(() => s.readArea(Sub.GET_FACTORY));
      hasKeymap = (await ask(() => s.readKeymap(0, span))) !== null;
      hasPerKeyRgb = (await ask(() => s.readPerKeyRgb(span))) !== null;
    }

    this.config = cfg;
    this.protectedSlots = protectedSlots;
    this.hasLight = hasLight;
    this.factory = factory;
    this.hasKeymap = hasKeymap;
    this.hasPerKeyRgb = hasPerKeyRgb;
    this.session = s;
  }

  private get span(): number {
    return Math.max(...this.validSlots) + 1;
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    this.config = null;
    this.protectedSlots = null;
    this.chosen = null;
    this.hasLight = false;
    this.factory = null;
    this.hasKeymap = false;
    this.hasPerKeyRgb = false;
    await s?.transport.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const cfg = this.config;
    const field = (key: string, label: string, value: string) => ({
      key,
      label,
      value,
      confidence: Evidence.OBSERVED,
      source: 'answer to 06 05',
    });
    return {
      model: `${this.model.brand} ${this.model.model}`,
      profileId: this.model.id,
      identity: this.group.identity,
      firmware: {
        version: cfg ? String(cfg.firmware) : null,
        source: 'answer to 06 05',
        confidence: cfg ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'SDCX Keypad' },
      battery: null,
      fields: [
        {
          key: 'mcu',
          label: 'MCU',
          value: this.model.mcu,
          confidence: Evidence.INFERRED,
          source: 'DEVICES.md',
        },
        ...(cfg
          ? [
              field('version', 'Protocol version', String(cfg.version)),
              ...(cfg.profileCnt > 0
                ? [field('profile', 'Active profile', `${cfg.profile + 1} of ${cfg.profileCnt}`)]
                : []),
              field('layers', 'Layers', `${cfg.layerCnt} (active: ${cfg.layer + 1})`),
            ]
          : []),
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const source = SDCX_SOURCE;
    const write = (extra: Parameters<typeof configurable>[3] = {}) =>
      configurable('device', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source,
        ...extra,
      });

    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source,
    });

    if (this.model.layout) {
      if (this.hasKeymap) {
        c.keymap = write({
          note: 'Unknown key assignments stay unchanged until replaced.',
        });
        if (this.layers > 1) {
          c.fnLayer = write({
            value: this.layers === 2 ? 'One more layer' : `${this.layers - 1} more layers`,
            note: 'Each layer is read back after editing.',
          });
        }
      }
      if (this.hasPerKeyRgb) {
        c.perKeyRgb = write({
          value: `${this.ledSlots.length} keys`,
          note: 'Select the Custom lighting mode to show per-key colours. Every change is read back.',
        });
      }
    } else {
      c.keymap = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.UNKNOWN,
        source,
        blockedReason: 'Key and knob indices for this model are not in the layout facts yet.',
      });
      c.perKeyRgb = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.UNKNOWN,
        source,
        blockedReason: 'LED indices for this model are not in the layout facts yet.',
      });
    }

    if (this.model.encoders > 0) {
      const value = this.model.encoders === 1 ? '1 knob' : `${this.model.encoders} knobs`;
      const note = 'Turning and pressing are keys of the key map.';
      c.encoder = this.hasKeymap
        ? write({ value, note })
        : feature(FeatureStatus.PHYSICALLY_PRESENT, {
            confidence: Evidence.OBSERVED,
            source,
            value,
            note,
          });
    }

    if (this.protectedSlots) c.macros = write({ value: '16 slots' });
    if (this.hasLight) c.rgb = write({ note: 'Every change is read back.' });

    if (this.config?.autoSleepTime !== undefined) {
      c.sleep = write({
        value: 'Auto-sleep (seconds)',
        note: 'Seconds of inactivity before sleep.',
      });
    }

    if (this.config && this.config.profileCnt > 0) {
      c.profiles = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: Evidence.INFERRED,
        source,
        value: `Profile ${this.config.profile + 1} of ${this.config.profileCnt}`,
      });
    }

    return c;
  }

  override async getFnLayers(): Promise<KeymapState[]> {
    return Promise.all(
      this.getLayerIds()
        .slice(1)
        .map((layer) => this.getKeymap(layer)),
    );
  }

  override setFnLayers(layers: KeymapState[]): Promise<void> {
    return this.transaction(async () => {
      for (const state of layers) {
        if (state.layer === 'base') throw new ProtocolError('Expected a secondary layer.');
        await this.changeKeys(state);
      }
    });
  }

  override getLayerIds(): readonly LayerId[] {
    if (!this.model.layout || !this.hasKeymap) return ['base'];
    return Array.from({ length: this.layers }, (_, i) => layerIdAt(i));
  }

  override getLayerLabel(layer: LayerId): string | undefined {
    const idx = layerIndex(layer);
    return idx === 0 ? undefined : `Layer ${idx + 1}`;
  }

  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    if (!this.hasKeymap || !this.getLayerIds().includes(layer)) return [];
    const kinds: KeyActionKind[] = [
      'disabled',
      'keyboard',
      'consumer',
      'system',
      'mouse',
      'special',
    ];
    if (this.factory) kinds.push('default');
    if (this.protectedSlots) kinds.push('macro');
    return kinds;
  }

  override getSpecialActions() {
    return controls.map((control) => ({ ...control }));
  }

  override canAssign(action: KeyAction, layer: LayerId = 'base', slot?: number): boolean {
    if (slot !== undefined && !this.validSlots.has(slot)) return false;
    if (!this.getKeyActionKinds(layer).includes(action.kind)) return false;
    if (action.kind === 'default') return true;
    if (action.kind === 'macro') {
      if (this.protectedSlots?.includes(action.index)) return false;
      try {
        encodeKey(action);
        return true;
      } catch {
        return false;
      }
    }
    return encodes(action, encodeKey);
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    if (!this.model.layout || !this.hasKeymap) return super.getKeymap(layer);
    const idx = layerIndex(layer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.layers) {
      throw new ProtocolError(`This keypad has no layer ${idx + 1}.`);
    }
    const raw = await this.s().readKeymap(idx, this.span);
    const state = decodeKeymap(raw, layer, [...this.validSlots], this.factory);
    // Without macro storage a macro key can only stay as it is.
    if (!this.protectedSlots)
      for (const [slot, action] of Object.entries(state.slots))
        if (action.kind === 'macro') {
          const at = Number(slot) * SDCX_KEY_BYTES;
          state.slots[Number(slot)] = {
            kind: 'raw',
            bytes: [...raw.subarray(at, at + SDCX_KEY_BYTES)],
          };
        }
    return state;
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    return this.transaction(() => this.changeKeys(state));
  }

  private async changeKeys(state: KeymapState): Promise<void> {
    if (!this.model.layout || !this.hasKeymap) return super.setKeymap(state);
    const idx = layerIndex(state.layer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.layers) {
      throw new ProtocolError(`This keypad has no layer ${idx + 1}.`);
    }
    const span = this.span;
    const before = await this.s().readKeymap(idx, span);
    const { next, changed } = applyKeymap(before, state.slots, this.validSlots, this.factory);
    for (const slot of changed) {
      if (!this.canAssign(state.slots[slot]!, state.layer, slot)) {
        throw new ProtocolError('Unsupported keypad assignment.');
      }
    }
    if (changed.length === 0) return;

    if (changed.length <= 2) {
      for (const slot of changed) {
        const at = slot * SDCX_KEY_BYTES;
        await this.s().writeSingleKey(idx, slot, [...next.subarray(at, at + SDCX_KEY_BYTES)]);
      }
    } else {
      await this.s().writeKeymapBulk(idx, next);
    }

    const after = await this.s().readKeymap(idx, span);
    if (!bytesEqual(after, next)) {
      throw new ReadbackMismatchError(`The keypad did not keep layer ${idx + 1} keymap changes.`, {
        layer: state.layer,
        slots: changed,
      });
    }
  }

  // ── Global lighting ────────────────────────────────────────────────────────────────────────────

  override getMacroPlayModes() {
    return ['once'] as const;
  }

  override getMacroLimits(): MacroLimits {
    if (!this.protectedSlots) return super.getMacroLimits();
    return { ...limits, unreadableSlots: [...this.protectedSlots] };
  }

  override getMacros(): Promise<Macro[]> {
    if (!this.protectedSlots) return super.getMacros();
    return this.transaction(async () => {
      const result = inspectArea(await this.s().readArea(Sub.GET_MACROS));
      this.protectedSlots = result.unreadableSlots;
      return result.macros;
    });
  }

  override setMacros(macros: Macro[]): Promise<void> {
    if (!this.protectedSlots) return super.setMacros(macros);
    return this.transaction(async () => {
      const s = this.s();
      const before = await s.readArea(Sub.GET_MACROS);
      const next = editArea(before, macros);
      if (bytesEqual(before, next)) return;
      await s.writeMacros(next);
      const after = await s.readArea(Sub.GET_MACROS);
      this.protectedSlots = inspectArea(after).unreadableSlots;
      if (!bytesEqual(after, next)) throw new ReadbackMismatchError('Macro verification failed.');
    });
  }

  override getRgbEffects(): EffectCatalog {
    if (!this.hasLight) return super.getRgbEffects();
    return {
      effects: [...this.model.effects],
      brightness: { min: 0, max: this.model.maxBrightness },
      speed: { min: 0, max: this.model.maxSpeed },
      offEffect: EFFECT_OFF,
      ...(this.model.customEffect !== undefined ? { customEffect: this.model.customEffect } : {}),
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    if (!this.hasLight) return super.getRgbConfig();
    const block = await this.s().getLightBlock();
    const config = decodeLightConfig(block, this.model.maxBrightness, this.model.maxSpeed);
    const same = this.chosen && bytesEqual(this.chosen.block, block);
    return same ? { ...config, color: { ...this.chosen!.color } } : config;
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    return this.transaction(() => this.changeLighting(config));
  }

  private async changeLighting(config: RgbConfig): Promise<void> {
    if (!this.hasLight) return super.setRgbConfig(config);
    const catalog = this.getRgbEffects();
    if (!catalog.effects.some((effect) => effect.id === config.effect)) {
      throw new ProtocolError('Unsupported keypad lighting mode.');
    }
    const before = await this.s().getLightBlock();
    let base = before;
    // Fetch firmware mode defaults when switching to a new active effect, as the vendor app does.
    if (config.effect !== before[2] && config.effect !== EFFECT_OFF) {
      try {
        base = await this.s().getModeDefaults(config.effect);
      } catch (e) {
        if (!(e instanceof TimeoutError)) throw e;
      }
    }
    const next = encodeLightBlock(base, config, catalog);
    if (!bytesEqual(before, next)) {
      await this.s().setLightBlock(next);
    }
    const after = await this.s().getLightBlock();
    if (!lightBlocksMatch(next, after, catalog)) {
      throw new ReadbackMismatchError('The keypad did not keep the lighting configuration.');
    }
    this.chosen = { block: after, color: { ...config.color } };
  }

  // ── Per-key RGB ────────────────────────────────────────────────────────────────────────────────

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.model.layout || !this.hasPerKeyRgb) return super.getPerKeyRgb();
    const raw = await this.s().readPerKeyRgb(this.span);
    return decodePerKeyRgb(raw, this.ledSlots);
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    return this.transaction(() => this.changeColors(colors));
  }

  private async changeColors(colors: PerKeyRgb): Promise<void> {
    if (!this.model.layout || !this.hasPerKeyRgb) return super.setPerKeyRgb(colors);
    const span = this.span;
    const before = await this.s().readPerKeyRgb(span);
    const { next, changed } = applyPerKeyRgb(before, colors, this.validLights);
    if (changed.length === 0) return;

    if (changed.length === 1) {
      const slot = changed[0]!;
      const at = slot * SDCX_RGB_BYTES;
      await this.s().writeSingleKeyRgb(slot, next[at]!, next[at + 1]!, next[at + 2]!);
    } else {
      await this.s().writePerKeyRgbBulk(next);
    }

    const after = await this.s().readPerKeyRgb(span);
    if (!bytesEqual(after, next)) {
      throw new ReadbackMismatchError('The keypad did not keep the per-key colours.', {
        slots: changed,
      });
    }
  }

  // ── Auto-sleep & active profile ────────────────────────────────────────────────────────────────

  override getSettingsSchema(): SettingsSchema {
    if (this.config?.autoSleepTime === undefined) return {};
    // The keypad takes any number of seconds; its own value stays in the list.
    const times = new Set([60, 120, 180, 300, 600, 900, 1800, 3600, this.config.autoSleepTime]);
    const label = (s: number) => (s && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
    return {
      sleepTime: [...times].sort((a, b) => a - b).map((value) => ({ value, label: label(value) })),
    };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    if (this.config?.autoSleepTime === undefined) return super.getSystemSettings();
    const cfg = await this.s().getConfig();
    this.config = cfg;
    return cfg.autoSleepTime === undefined ? {} : { sleepTime: cfg.autoSleepTime };
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    return this.transaction(() => this.changeSettings(settings));
  }

  private async changeSettings(settings: SystemSettings): Promise<void> {
    if (this.config?.autoSleepTime === undefined) return super.setSystemSettings(settings);
    if (settings.sleepTime === undefined) return;
    const seconds = settings.sleepTime;
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 0xffff) {
      throw new ProtocolError('Auto-sleep time must be an integer between 0 and 65535 seconds.');
    }
    const before = await this.s().getConfig();
    if (before.autoSleepTime === undefined) {
      this.config = before;
      throw new ProtocolError('The keypad does not report its sleep time any more.');
    }
    if (before.autoSleepTime !== seconds) {
      await this.s().setAutoSleep(seconds);
    }
    const after = await this.s().getConfig();
    this.config = after;
    if (after.autoSleepTime !== seconds) {
      throw new ReadbackMismatchError('The keypad did not keep the auto-sleep time.');
    }
  }

  async getActiveProfile(): Promise<number> {
    const cfg = await this.s().getConfig();
    this.config = cfg;
    return cfg.profile;
  }
}
