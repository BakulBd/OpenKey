import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  TimeoutError,
  TransportError,
  WIN_MAC,
  clamp,
  configurable,
  emptyCapabilities,
  feature,
  rgbToHex,
  validateMacro,
  encodes,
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
  LightZone,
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
import type { HmkActuation } from '../hmk/session.js';
import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  BY_TECH_V3_PROTOCOL_ID,
  COOL68_EFFECT_CATALOG,
  CUSTOM_EFFECT,
  DEFAULT_PRECISION_UM,
  LAYERS,
  ParamSub,
  SIDE_LIGHT,
  SPEED_MAX,
  SPEED_MIN,
  hzToPollingLevel,
  pollingLevelToHz,
  pollingRateOptions,
} from './constants.js';
import {
  SPECIAL_ACTIONS,
  decodeAction,
  encodeAction,
  identityHex,
  isFnCode,
  rawToScale255,
  scale255ToRaw,
} from './codec.js';
import { factoryCodesForLayout, layoutForModel, layoutPositionMaps } from './models.js';
import type { ByTechV3Model } from './models.js';
import { ByTechV3Session } from './session.js';
import type {
  ByTechV3SessionOptions,
  KeyCodeEntry,
  KeyDistanceEntry,
  KeyRgbEntry,
  KeyRtEntry,
} from './session.js';

export interface ByTechV3DriverOptions extends ByTechV3SessionOptions {
  store: StateStore;
  open: (iface: HidInterfaceInfo) => Promise<HidTransport>;
}

const MACRO_LIMITS: MacroLimits = {
  slots: 16,
  storageBytes: 4096,
  minDelayMs: 1,
  maxDelayMs: 65535,
};

/**
 * Driver for BY Tech v3 wired Hall-effect keyboards (Dareu COOL 68 and siblings).
 *
 * All lighting, per-key RGB, 3-layer keymaps, polling rate, Win lock, and per-key Hall-effect
 * actuation / Rapid Trigger settings are read directly from the keyboard and verified by read-back
 * after every write. Macros are write-only on the wire and mirrored locally in the state store.
 */
export class ByTechV3Driver extends BaseKeyboardDriver {
  readonly protocolId = BY_TECH_V3_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: ByTechV3Session | null = null;
  firmwareVersion = 0;
  precisionDistance = DEFAULT_PRECISION_UM;
  precisionRt = DEFAULT_PRECISION_UM;
  private cachedPollingHz = 1000;
  private cachedLayout: KeyboardLayout | null = null;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    readonly reportId: number,
    readonly identity: Uint8Array,
    readonly model: ByTechV3Model | null,
    private readonly opts: ByTechV3DriverOptions,
  ) {
    super();
    this.transport = group.transportHint;
  }

  async connect(): Promise<void> {
    const t = await this.opts.open(this.iface);
    this.session = new ByTechV3Session(t, { ...this.opts, reportId: this.reportId });
    this.firmwareVersion = await this.session.getFirmwareVersion().catch(() => 0);
    const prec = await this.session.getPrecision().catch(() => ({
      distance: DEFAULT_PRECISION_UM,
      rt: DEFAULT_PRECISION_UM,
    }));
    this.precisionDistance = prec.distance;
    this.precisionRt = prec.rt;
    const poll = await this.session.getPollingLevel().catch(() => null);
    if (poll !== null) this.cachedPollingHz = pollingLevelToHz(poll);
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  private s(): ByTechV3Session {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  private macroKey(): string {
    return `by-tech-v3/macros/${identityHex(this.identity).replace(/ /g, '')}`;
  }

  get displayName(): string {
    return this.model
      ? `${this.model.brand} ${this.model.model}`
      : this.group.identity.productName || 'BY Tech v3 keyboard';
  }

  getLayout(): KeyboardLayout {
    this.cachedLayout ??= layoutForModel(this.model);
    return this.cachedLayout;
  }

  private positions(): {
    slotToPos: Map<number, number>;
    posToSlot: Map<number, number>;
    positions: number[];
  } {
    return layoutPositionMaps(this.getLayout());
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const { vendorId, productId } = this.group.identity;
    const idHex = identityHex(this.identity);
    const fwStr = this.firmwareVersion
      ? `${(this.firmwareVersion >> 8).toString(16)}.${(this.firmwareVersion & 0xff).toString(16).padStart(2, '0')}`
      : null;
    return {
      model: this.displayName,
      profileId: this.model
        ? `by-tech-v3-${productId.toString(16).padStart(4, '0')}`
        : 'by-tech-v3',
      identity: this.group.identity,
      firmware: {
        version: fwStr,
        source: 'GET_INFO (82 02) on report 9',
        confidence: fwStr ? Evidence.OBSERVED : Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name: 'BY Tech v3 Hall-effect protocol',
      },
      fields: [
        {
          key: 'model',
          label: 'Model',
          value: this.displayName,
          confidence: this.model ? Evidence.INFERRED : Evidence.OBSERVED,
          source: this.model ? this.model.source : 'USB product string',
        },
        {
          key: 'usb',
          label: 'USB ID',
          value: `${vendorId.toString(16).toUpperCase().padStart(4, '0')}:${productId.toString(16).toUpperCase().padStart(4, '0')}`,
          confidence: Evidence.OBSERVED,
          source: 'HID device descriptor',
        },
        {
          key: 'uuid',
          label: 'Model UUID',
          value: idHex.toUpperCase(),
          confidence: Evidence.OBSERVED,
          source: 'GET_INFO (82 01) on report 9',
        },
        {
          key: 'firmware',
          label: 'Firmware',
          value: fwStr ?? 'unknown',
          confidence: fwStr ? Evidence.OBSERVED : Evidence.UNKNOWN,
          source: 'GET_INFO (82 02) on report 9',
        },
        {
          key: 'polling',
          label: 'Polling rate',
          value: `${this.cachedPollingHz} Hz`,
          confidence: Evidence.OBSERVED,
          source: 'GET_PARAM (84 17) on report 9',
        },
      ],
    };
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const S = Evidence.INFERRED;
    const src = 'Dareu magnetic web driver (kb_by_v3_wired, report 9)';

    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'GET_INFO (82 01 / 82 02)',
    });
    c.rgb = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      note: '19 hardware effects (including Off), colour, rainbow mode, brightness 0–20 and speed 0–4; read back after every write.',
    });
    c.perKeyRgb = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      note: 'Per-key RGB for all 68 keys (0x86 / 0x06), switches to Custom mode (19) and reads back.',
    });
    c.keymap = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      note: 'All 68 keys read from the keyboard (0x83 / 0x03) and verified by read-back; Fn is protected.',
    });
    c.fnLayer = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      value: 'Base, FN1, FN2',
    });
    c.macros = configurable('mirror', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      note: 'Written to the keyboard (0x05). The protocol has no macro read command, so OpenKey shows the macros it last wrote.',
    });
    c.pollingRate = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      value: `${this.cachedPollingHz} Hz`,
      note: this.model?.rateRestarts
        ? '125 to 8000 Hz. The keyboard leaves USB for a moment after a change; connect it again if OpenKey loses it.'
        : '1000 / 2000 / 4000 / 8000 Hz (0x84 17 / 0x04 17); read back after change.',
    });
    if (this.model?.sideLight)
      c.lightZones = configurable('device', true, S, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: this.model.source,
        note: 'The colour of the side light; read back after every write.',
      });
    c.winLock = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
    });
    c.actuation = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      note: 'Per-key magnetic actuation point (0x93 / 0x13), read from the keyboard and read back after write.',
    });
    c.rapidTrigger = configurable('device', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      note: 'Per-key Rapid Trigger enable and press/release sensitivity (0x99 / 0x19), read back after write.',
    });
    c.factoryDefaults = configurable('none', true, S, {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: src,
      note: 'Per-layer keymap reset (0x11) and lighting reset; factory reset is never sent.',
    });
    return c;
  }

  // ── RGB lighting ──────────────────────────────────────────────────────────

  override getRgbEffects(): EffectCatalog {
    return COOL68_EFFECT_CATALOG;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const l = await this.s().getLighting();
    return {
      effect: l.mode,
      color: l.color,
      colorful: l.colorful,
      brightness: l.brightness,
      speed: l.speed,
      direction: 'left',
    };
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const target = {
      mode: config.effect,
      colorful: config.colorful,
      color: {
        r: clamp(config.color.r, 0, 255),
        g: clamp(config.color.g, 0, 255),
        b: clamp(config.color.b, 0, 255),
      },
      brightness: clamp(config.brightness, BRIGHTNESS_MIN, BRIGHTNESS_MAX),
      speed: clamp(config.speed, SPEED_MIN, SPEED_MAX),
    };
    await this.s().setLighting(target);
    const back = await this.s().getLighting();
    if (
      back.mode !== target.mode ||
      back.brightness !== target.brightness ||
      // Some keyboards store no speed with the per-key colours.
      (target.mode !== CUSTOM_EFFECT && back.speed !== target.speed) ||
      back.colorful !== target.colorful ||
      (!target.colorful &&
        (back.color.r !== target.color.r ||
          back.color.g !== target.color.g ||
          back.color.b !== target.color.b))
    ) {
      throw new ReadbackMismatchError('The keyboard did not keep the new lighting settings.');
    }
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const { positions } = this.positions();
    const map = await this.s().getCustomLight(positions);
    const out: PerKeyRgb = {};
    for (const pos of positions) out[pos] = map.get(pos) ?? { r: 0, g: 0, b: 0 };
    return out;
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const { positions } = this.positions();
    const entries: KeyRgbEntry[] = positions.map((pos) => {
      const c = colors[pos] ?? { r: 0, g: 0, b: 0 };
      return {
        pos,
        color: { r: clamp(c.r, 0, 255), g: clamp(c.g, 0, 255), b: clamp(c.b, 0, 255) },
      };
    });
    await this.s().setCustomLight(entries);
    const back = await this.s().getCustomLight(positions);
    const off = entries.filter((e) => {
      const b = back.get(e.pos);
      return !b || b.r !== e.color.r || b.g !== e.color.g || b.b !== e.color.b;
    });
    if (off.length)
      throw new ReadbackMismatchError(
        `The keyboard did not keep ${off.length} per-key colour(s).`,
        { positions: off.map((e) => e.pos) },
      );
    // Switch to Custom mode (19) while preserving brightness and speed so the colours are visible.
    const current = await this.s().getLighting();
    if (current.mode !== CUSTOM_EFFECT) {
      await this.s().setLighting({
        ...current,
        mode: CUSTOM_EFFECT,
        brightness: current.brightness || BRIGHTNESS_MAX,
      });
    }
  }

  override async getLightZones(): Promise<LightZone[]> {
    if (!this.model?.sideLight) return super.getLightZones();
    const { color } = await this.s().getLighting(ParamSub.LIGHT_EDGE);
    return [{ id: SIDE_LIGHT.id, name: 'Side light', color }];
  }

  override async setLightZones(zones: Pick<LightZone, 'id' | 'color'>[]): Promise<void> {
    if (!this.model?.sideLight) return super.setLightZones(zones);
    for (const { id, color } of zones) {
      if (id !== SIDE_LIGHT.id) throw new ProtocolError(`This keyboard has no light called ${id}.`);
      const now = await this.s().getLighting(ParamSub.LIGHT_EDGE);
      // An effect that shows no colour of its own would hide the one just chosen.
      const hides = now.mode === SIDE_LIGHT.off || now.mode === SIDE_LIGHT.neon;
      await this.s().setLighting(
        {
          ...now,
          color,
          colorful: false,
          mode: hides ? SIDE_LIGHT.steady : now.mode,
          brightness: now.brightness || SIDE_LIGHT.brightest,
        },
        ParamSub.LIGHT_EDGE,
      );
      const back = await this.s().getLighting(ParamSub.LIGHT_EDGE);
      if (back.colorful || rgbToHex(back.color) !== rgbToHex(color))
        throw new ReadbackMismatchError('The keyboard did not keep the side light colour.');
    }
  }

  // ── Keymaps (Base, FN1, FN2) ──────────────────────────────────────────────

  override getLayerIds(): readonly LayerId[] {
    return ['base', 'fn', 'layer2'];
  }

  override getLayerLabel(layer: LayerId): string | undefined {
    return layer === 'fn' ? 'FN1 layer' : layer === 'layer2' ? 'FN2 layer' : undefined;
  }

  override canAssign(action: KeyAction): boolean {
    return encodes(action, (a) => encodeAction(a, 0));
  }
  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    const kinds: KeyActionKind[] = [
      'disabled',
      'keyboard',
      'consumer',
      'mouse',
      'macro',
      'special',
    ];
    // What the Fn layers do from the factory is not known.
    return layer === 'base' ? ['default', ...kinds] : kinds;
  }

  override getSpecialActions(): readonly { code: number; label: string }[] {
    return SPECIAL_ACTIONS;
  }

  private layerNumber(layer: LayerId): number {
    const n = (LAYERS as Record<string, number>)[layer];
    if (n === undefined) throw new ProtocolError(`Layer ${layer} does not exist on this keyboard.`);
    return n;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const layerIdx = this.layerNumber(layer);
    const { positions, posToSlot } = this.positions();
    const map = await this.s().getKeys(layerIdx, positions);
    const factory = layerIdx === 0 ? factoryCodesForLayout(this.getLayout()) : null;
    const slots: Record<number, KeyAction> = {};
    for (const [pos, code] of map) {
      const slot = posToSlot.get(pos);
      if (slot === undefined) continue;
      slots[slot] = code === factory?.get(slot) ? { kind: 'default' } : decodeAction(code);
    }
    return { layer, slots, provenance: 'device', updatedAt: new Date().toISOString() };
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    const layerIdx = this.layerNumber(state.layer);
    const layout = this.getLayout();
    const { slotToPos, positions } = this.positions();
    const factory = factoryCodesForLayout(layout);
    const current = await this.s().getKeys(layerIdx, positions);

    const changed: KeyCodeEntry[] = [];
    for (const [slotStr, action] of Object.entries(state.slots)) {
      const slot = Number(slotStr);
      const pos = slotToPos.get(slot);
      if (pos === undefined) throw new ProtocolError(`Key ${slotStr} is outside the layout.`);
      const cur = current.get(pos) ?? 0;
      let code: number;
      if (action.kind === 'default') {
        const f = layerIdx === 0 ? factory.get(slot) : undefined;
        if (f === undefined)
          throw new ProtocolError('This key’s factory function is not known; choose one directly.');
        code = f;
      } else {
        code = encodeAction(action, cur);
      }
      if (code === cur) continue;
      if (isFnCode(cur))
        throw new ProtocolError('Fn keys are not changed: they open the keyboard’s other layers.');
      changed.push({ pos, code });
    }
    if (changed.length === 0) return;

    await this.s().setKeys(layerIdx, changed);
    const back = await this.s().getKeys(
      layerIdx,
      changed.map((c) => c.pos),
    );
    const off = changed.filter((c) => back.get(c.pos) !== c.code);
    if (off.length)
      throw new ReadbackMismatchError(`The keyboard did not keep ${off.length} key(s).`, {
        positions: off.map((c) => c.pos),
      });
  }

  override async getFnLayers(): Promise<KeymapState[]> {
    return [await this.getKeymap('fn'), await this.getKeymap('layer2')];
  }

  // ── Macros (write-only on wire, mirrored locally) ─────────────────────────

  override getMacroLimits(): MacroLimits {
    return MACRO_LIMITS;
  }

  override async getMacros(): Promise<Macro[]> {
    return (await this.opts.store.get<Macro[]>(this.macroKey())) ?? [];
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    for (const m of macros) {
      const problems = validateMacro(m, MACRO_LIMITS);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    await this.s().setMacros(macros);
    await this.opts.store.set(this.macroKey(), macros);
  }

  // ── Polling rate & system settings ────────────────────────────────────────

  override async getPollingRate(): Promise<number> {
    const level = await this.s().getPollingLevel();
    this.cachedPollingHz = pollingLevelToHz(level);
    return this.cachedPollingHz;
  }

  override async setPollingRate(hz: number): Promise<void> {
    const level = hzToPollingLevel(hz);
    const offered = pollingRateOptions(this.model?.slowRates);
    if (level === undefined || !offered.some((o) => o.value === hz))
      throw new ProtocolError(
        `Unsupported polling rate ${hz} Hz (use ${offered.map((o) => o.value).join(', ')}).`,
      );
    if (this.model?.rateRestarts) {
      // It restarts even for the rate it already has.
      if ((await this.s().getPollingLevel()) === level) return;
      try {
        await this.s().setPollingLevel(level, 1);
      } catch (error) {
        if (!(error instanceof TimeoutError || error instanceof TransportError)) throw error;
      }
      // While it restarts nothing can be read back; the next connection reads the rate again.
      const back = await this.s()
        .getPollingLevel()
        .catch(() => level);
      if (back !== level)
        throw new ReadbackMismatchError(`Polling rate read back ${pollingLevelToHz(back)} Hz.`);
      this.cachedPollingHz = hz;
      return;
    }
    await this.s().setPollingLevel(level);
    const back = await this.s().getPollingLevel();
    if (back !== level)
      throw new ReadbackMismatchError(`Polling rate read back ${pollingLevelToHz(back)} Hz.`);
    this.cachedPollingHz = hz;
  }

  override getSettingsSchema(): SettingsSchema {
    return {
      pollingRateHz: pollingRateOptions(this.model?.slowRates),
      fnSwitch: WIN_MAC,
    };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const [disableWinKey, pollingRateHz, macMode] = await Promise.all([
      this.s().getWinLock(),
      this.getPollingRate(),
      this.s()
        .getOsMode()
        .catch(() => false),
    ]);
    return { disableWinKey, pollingRateHz, fnSwitch: macMode ? 1 : 0 };
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    if (settings.disableWinKey !== undefined) {
      await this.s().setWinLock(settings.disableWinKey);
      const back = await this.s().getWinLock();
      if (back !== settings.disableWinKey)
        throw new ReadbackMismatchError('The keyboard did not keep the Win lock setting.');
    }
    if (settings.fnSwitch !== undefined) {
      const mac = settings.fnSwitch !== 0;
      await this.s().setOsMode(mac);
      const back = await this.s().getOsMode();
      if (back !== mac)
        throw new ReadbackMismatchError('The keyboard did not keep the OS mode setting.');
    }
    // Last, because some keyboards restart after it.
    if (settings.pollingRateHz !== undefined) await this.setPollingRate(settings.pollingRateHz);
  }

  // ── Hall-effect actuation & Rapid Trigger (ActuationStudio host API) ──────

  /** Per-key Hall-effect actuation & Rapid Trigger settings, indexed by layout slot (0..67). */
  async getActuations(): Promise<HmkActuation[]> {
    const layout = this.getLayout();
    const { positions } = this.positions();
    const [distMap, rtMap] = await Promise.all([
      this.s().getActuation(positions),
      this.s().getRapidTrigger(positions),
    ]);
    return layout.keys.map((k) => {
      const pos = k.light ?? 0;
      const d = distMap.get(pos);
      const rt = rtMap.get(pos);
      const enable = rt?.enable ?? false;
      return {
        actuationPoint: Math.max(1, rawToScale255(d?.distanceRaw ?? 100, this.precisionDistance)),
        rtDown: enable
          ? Math.max(1, rawToScale255(rt?.rtDownRaw ?? 10, this.precisionDistance))
          : 0,
        rtUp: enable ? rawToScale255(rt?.rtUpRaw ?? 10, this.precisionDistance) : 0,
        continuous: false,
      };
    });
  }

  /** Writes changed keys' actuation point and Rapid Trigger, then reads them back to verify. */
  async setActuations(changes: Record<number, HmkActuation>): Promise<void> {
    const { slotToPos } = this.positions();
    const before = await this.getActuations();
    const distEntries: KeyDistanceEntry[] = [];
    const rtEntries: KeyRtEntry[] = [];

    for (const [slotStr, next] of Object.entries(changes)) {
      const slot = Number(slotStr);
      const pos = slotToPos.get(slot);
      if (pos === undefined) throw new ProtocolError(`Key ${slotStr} is outside the layout.`);
      for (const v of [next.actuationPoint, next.rtDown, next.rtUp]) {
        if (!Number.isInteger(v) || v < 0 || v > 255)
          throw new ProtocolError('Actuation values must be integers between 0 and 255.');
      }
      const prev = before[slot];
      if (!prev || prev.actuationPoint !== next.actuationPoint) {
        distEntries.push({
          pos,
          distanceRaw: Math.max(1, scale255ToRaw(next.actuationPoint, this.precisionDistance)),
          global: 1,
        });
      }
      const enable = next.rtDown > 0;
      const prevEnable = (prev?.rtDown ?? 0) > 0;
      const effectiveUp = enable ? (next.rtUp > 0 ? next.rtUp : next.rtDown) : 0;
      if (
        !prev ||
        prevEnable !== enable ||
        prev.rtDown !== next.rtDown ||
        prev.rtUp !== effectiveUp
      ) {
        rtEntries.push({
          pos,
          enable,
          rtDownRaw: enable ? Math.max(1, scale255ToRaw(next.rtDown, this.precisionDistance)) : 0,
          rtUpRaw: enable ? Math.max(1, scale255ToRaw(effectiveUp, this.precisionDistance)) : 0,
          global: 1,
        });
      }
    }

    if (distEntries.length) await this.s().setActuation(distEntries);
    if (rtEntries.length) await this.s().setRapidTrigger(rtEntries);
    if (!distEntries.length && !rtEntries.length) return;

    const back = await this.getActuations();
    for (const [slotStr, next] of Object.entries(changes)) {
      const slot = Number(slotStr);
      const b = back[slot];
      const enable = next.rtDown > 0;
      const wantRtUp = enable ? (next.rtUp > 0 ? next.rtUp : next.rtDown) : 0;
      if (
        !b ||
        b.actuationPoint !== next.actuationPoint ||
        b.rtDown !== (enable ? next.rtDown : 0) ||
        b.rtUp !== wantRtUp
      ) {
        throw new ReadbackMismatchError('The keyboard did not keep the new actuation settings.');
      }
    }
  }

  // ── Defaults ──────────────────────────────────────────────────────────────

  override async restoreDefaults(
    scope: 'keymap' | 'fnLayer' | 'macros' | 'lighting',
  ): Promise<void> {
    if (scope === 'keymap') {
      await this.s().resetLayer(0);
      return;
    }
    if (scope === 'fnLayer') {
      await this.s().resetLayer(1);
      await this.s().resetLayer(2);
      return;
    }
    if (scope === 'lighting') {
      await this.setRgbConfig({
        effect: 1,
        color: { r: 255, g: 0, b: 0 },
        colorful: true,
        brightness: BRIGHTNESS_MAX,
        speed: 2,
        direction: 'left',
      });
      return;
    }
    await super.restoreDefaults(scope);
  }
}

export type { Rgb };
