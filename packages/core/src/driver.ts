import { UnsupportedFeatureError } from './errors.js';
import type { Capabilities, FeatureId } from './model/capabilities.js';
import type { BatteryStatus, DeviceInfo, TransportMode } from './model/device.js';
import type {
  KeyAction,
  KeyActionKind,
  KeymapState,
  LayerId,
  MacroPlayMode,
} from './model/keymap.js';
import type { KeyShape, KeyboardLayout } from './model/layout.js';
import type {
  EffectCatalog,
  LightZone,
  LightZoneChange,
  PerKeyRgb,
  RgbConfig,
} from './model/lighting.js';
import type { Macro, MacroLimits } from './model/macros.js';
import type { SettingsSchema, SystemSettings } from './model/settings.js';
import type { ProgressCallback, TftFrame, TftInfo } from './model/tft.js';

export interface EncoderConfig {
  clockwise: unknown;
  counterClockwise: unknown;
  press: unknown;
}

export interface UploadOptions {
  /** Cancels between chunks; the keyboard keeps its previous content when no commit was sent. */
  signal?: AbortSignal;
  /** Screen slot (1-based) for firmwares with several user slots. */
  slot?: number;
}

export interface TftStatus {
  activeSlot: number | null;
  lastUpload?: { frames: number; at: string };
}

/**
 * Common API implemented by every protocol adapter. Not every keyboard implements everything;
 * unavailable features throw UnsupportedFeatureError and are reported by getCapabilities().
 */
export interface KeyboardDriver {
  readonly protocolId: string;
  readonly transport: TransportMode;

  connect(): Promise<void>;
  disconnect(): Promise<void>;

  /** Select the offered profile locally. Never sends a report or grants write consent. */
  confirmProfile?(id: string): void;
  /**
   * Name the model of a keyboard that only reports a generic USB name (`DeviceInfo.modelChoices`);
   * null forgets it. Remembered locally for this identity; never sends a report.
   */
  chooseModel?(id: string | null): Promise<void>;
  getDeviceInfo(): Promise<DeviceInfo>;
  getCapabilities(): Capabilities;
  getLayout(): KeyboardLayout;
  /**
   * Shapes this keyboard can have, when it cannot say itself which one it is (its firmware holds the
   * keys of both). Empty or missing when there is nothing to choose.
   */
  getKeyShapes?(): readonly KeyShape[];
  readonly keyShape?: string | undefined;
  /** Remembers the shape the owner named. Never sends a report. */
  setKeyShape?(id: string): Promise<void>;

  /**
   * Key action kinds this adapter can encode. The keymap editor offers only these; anything else
   * would fail at write time. Some keyboards take different ones per layer. `raw` is never offered: it only preserves encodings read from the device.
   */
  getKeyActionKinds(layer?: LayerId): readonly KeyActionKind[];
  /**
   * Whether a key can hold this one action. Many keyboards take only some media, mouse or rare keys;
   * the editor hides the others, so that a choice never fails at write time. `slot` names the key where
   * that matters: not every factory function is known.
   */
  canAssign(action: KeyAction, layer?: LayerId, slot?: number): boolean;
  /** How far the switches travel in mm, where keys can be dynamic keystrokes (`dynamic` actions). */
  readonly dynamicKeyMm?: number | undefined;
  /** Layer selected on connection when the keyboard reports an OS switch position. */
  readonly initialLayer?: LayerId;
  /** Layers the editor offers, in order. Two-layer boards return `base` and `fn`. */
  getLayerIds(): readonly LayerId[];
  /** The keyboard's own name for a layer, when it differs from the generic one. */
  getLayerLabel(layer: LayerId): string | undefined;
  /**
   * Firmware-specific functions offered for assignment as `special` actions (e.g. QMK "Transparent",
   * lighting keys). Never includes functions that reboot or erase the keyboard. Some keyboards offer
   * them on one layer only.
   */
  getSpecialActions(layer?: LayerId): readonly { code: number; label: string }[];
  getKeymap(layer?: LayerId): Promise<KeymapState>;
  setKeymap(state: KeymapState): Promise<void>;
  getFnLayer(): Promise<KeymapState>;
  setFnLayer(state: KeymapState): Promise<void>;
  /** All non-base layers the firmware exposes (the AK820 family has one Fn layer). */
  getFnLayers(): Promise<KeymapState[]>;
  setFnLayers(layers: KeymapState[]): Promise<void>;

  /** How a key can play a macro. The editor offers only these. */
  getMacroPlayModes(): readonly MacroPlayMode[];
  getMacroLimits(): MacroLimits;
  getMacros(): Promise<Macro[]>;
  setMacros(macros: Macro[]): Promise<void>;

  getRgbEffects(): EffectCatalog;
  getRgbConfig(): Promise<RgbConfig>;
  setRgbConfig(config: RgbConfig): Promise<void>;
  getPerKeyRgb(): Promise<PerKeyRgb>;
  setPerKeyRgb(colors: PerKeyRgb): Promise<void>;
  /** Zones lit with one colour each (knob ring, side bars …), read from the keyboard. */
  getLightZones(): Promise<LightZone[]>;
  /**
   * Changes only what is given for each zone, of the settings `getLightZones` names for it. A colour
   * without `colorful` ends the rainbow, so that the zone shows it.
   */
  setLightZones(zones: LightZoneChange[]): Promise<void>;

  getTftInfo(): Promise<TftInfo>;
  uploadTftImage(
    frame: TftFrame,
    onProgress?: ProgressCallback,
    opts?: UploadOptions,
  ): Promise<void>;
  uploadTftGif(
    frames: TftFrame[],
    onProgress?: ProgressCallback,
    opts?: UploadOptions,
  ): Promise<void>;
  setTftMode(mode: string): Promise<void>;
  /** Chooses one of `TftInfo.geometryChoices`. Remembered by OpenKey; nothing is sent. */
  setTftGeometry(id: string): Promise<void>;
  getTftStatus(): Promise<TftStatus>;
  syncClock(date?: Date): Promise<void>;

  getBattery(): Promise<BatteryStatus | null>;
  getPollingRate(): Promise<number>;
  setPollingRate(hz: number): Promise<void>;

  getSettingsSchema(): SettingsSchema;
  getSystemSettings(): Promise<SystemSettings>;
  setSystemSettings(settings: SystemSettings): Promise<void>;
  getSleepConfig(): Promise<{ sleepTime: number }>;
  setSleepConfig(cfg: { sleepTime: number }): Promise<void>;
  getGameMode(): Promise<boolean>;
  setGameMode(enabled: boolean): Promise<void>;
  getKeyResponse(): Promise<number>;
  setKeyResponse(level: number): Promise<void>;
  getWinLock(): Promise<boolean>;
  setWinLock(locked: boolean): Promise<void>;

  getEncoder(): Promise<EncoderConfig>;
  setEncoder(cfg: EncoderConfig): Promise<void>;

  /** Writes the firmware defaults for keymaps/macros/lighting where the protocol has a verified way. */
  restoreDefaults(scope: 'keymap' | 'fnLayer' | 'macros' | 'lighting'): Promise<void>;
}

function unsupported(
  feature: FeatureId | string,
  reason = 'this keyboard/protocol does not provide it',
): never {
  throw new UnsupportedFeatureError(feature, reason);
}

/**
 * Base class: every method throws UnsupportedFeatureError. Adapters override what they support,
 * so a missing implementation can never silently succeed.
 */
/** Kinds the editor builds step by step, or that are always possible where a driver names them. */
const BUILT: readonly KeyActionKind[] = ['default', 'macro', 'dynamic', 'tap-hold', 'key-toggle'];

/** `canAssign` for a driver whose encoder refuses what the keyboard cannot store. */
export function encodes(action: KeyAction, encode: (action: KeyAction) => unknown): boolean {
  if (action.kind === 'raw' || BUILT.includes(action.kind)) return true;
  try {
    encode(action);
    return true;
  } catch {
    return false;
  }
}

export abstract class BaseKeyboardDriver implements KeyboardDriver {
  abstract readonly protocolId: string;
  abstract readonly transport: TransportMode;
  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;
  abstract getDeviceInfo(): Promise<DeviceInfo>;
  abstract getCapabilities(): Capabilities;
  abstract getLayout(): KeyboardLayout;

  getKeyActionKinds(_layer?: LayerId): readonly KeyActionKind[] {
    // Conservative default: an adapter must declare anything beyond plain keys.
    return ['default', 'keyboard'];
  }
  canAssign(_action: KeyAction, _layer?: LayerId, _slot?: number): boolean {
    return true;
  }
  getLayerIds(): readonly LayerId[] {
    const c = this.getCapabilities();
    return c.fnLayer.write || c.fnLayer.read !== 'none' ? ['base', 'fn'] : ['base'];
  }
  getSpecialActions(_layer?: LayerId): readonly { code: number; label: string }[] {
    return [];
  }
  getLayerLabel(_layer: LayerId): string | undefined {
    return undefined;
  }
  async getKeymap(_layer?: LayerId): Promise<KeymapState> {
    return unsupported('keymap');
  }
  async setKeymap(_state: KeymapState): Promise<void> {
    unsupported('keymap');
  }
  async getFnLayer(): Promise<KeymapState> {
    return this.getKeymap('fn');
  }
  async setFnLayer(state: KeymapState): Promise<void> {
    return this.setKeymap({ ...state, layer: 'fn' });
  }
  async getFnLayers(): Promise<KeymapState[]> {
    return [await this.getKeymap('fn')];
  }
  async setFnLayers(layers: KeymapState[]): Promise<void> {
    for (const l of layers) await this.setKeymap({ ...l, layer: 'fn' });
  }
  /** What most makers' drivers have; an adapter names its own where the keyboard differs. */
  getMacroPlayModes(): readonly MacroPlayMode[] {
    return ['once', 'repeat', 'toggle'];
  }
  getMacroLimits(): MacroLimits {
    return unsupported('macros');
  }
  async getMacros(): Promise<Macro[]> {
    return unsupported('macros');
  }
  async setMacros(_macros: Macro[]): Promise<void> {
    unsupported('macros');
  }
  getRgbEffects(): EffectCatalog {
    return unsupported('rgb');
  }
  async getRgbConfig(): Promise<RgbConfig> {
    return unsupported('rgb');
  }
  async setRgbConfig(_config: RgbConfig): Promise<void> {
    unsupported('rgb');
  }
  async getPerKeyRgb(): Promise<PerKeyRgb> {
    return unsupported('perKeyRgb');
  }
  async setPerKeyRgb(_colors: PerKeyRgb): Promise<void> {
    unsupported('perKeyRgb');
  }
  async getLightZones(): Promise<LightZone[]> {
    return unsupported('lightZones');
  }
  async setLightZones(_zones: LightZoneChange[]): Promise<void> {
    unsupported('lightZones');
  }
  async getTftInfo(): Promise<TftInfo> {
    return unsupported('tft');
  }
  async uploadTftImage(
    _frame: TftFrame,
    _onProgress?: ProgressCallback,
    _opts?: UploadOptions,
  ): Promise<void> {
    unsupported('tft');
  }
  async uploadTftGif(
    _frames: TftFrame[],
    _onProgress?: ProgressCallback,
    _opts?: UploadOptions,
  ): Promise<void> {
    unsupported('tftGif');
  }
  async setTftMode(_mode: string): Promise<void> {
    unsupported('tft', 'display mode switching has no verified command');
  }
  async setTftGeometry(_id: string): Promise<void> {
    unsupported('tft', 'this keyboard reports its screen size');
  }
  async getTftStatus(): Promise<TftStatus> {
    return unsupported('tft');
  }
  async syncClock(_date?: Date): Promise<void> {
    unsupported('tftClock');
  }
  async getBattery(): Promise<BatteryStatus | null> {
    return unsupported('battery');
  }
  async getPollingRate(): Promise<number> {
    return unsupported('pollingRate');
  }
  async setPollingRate(_hz: number): Promise<void> {
    unsupported('pollingRate');
  }
  getSettingsSchema(): SettingsSchema {
    return {};
  }
  async getSystemSettings(): Promise<SystemSettings> {
    return unsupported('sleep');
  }
  async setSystemSettings(_settings: SystemSettings): Promise<void> {
    unsupported('sleep');
  }
  async getSleepConfig(): Promise<{ sleepTime: number }> {
    const s = await this.getSystemSettings();
    if (s.sleepTime === undefined) unsupported('sleep');
    return { sleepTime: s.sleepTime };
  }
  async setSleepConfig(cfg: { sleepTime: number }): Promise<void> {
    const s = await this.getSystemSettings();
    await this.setSystemSettings({ ...s, sleepTime: cfg.sleepTime });
  }
  async getGameMode(): Promise<boolean> {
    return unsupported('gameMode');
  }
  async setGameMode(_enabled: boolean): Promise<void> {
    unsupported('gameMode');
  }
  async getKeyResponse(): Promise<number> {
    const s = await this.getSystemSettings();
    if (s.keyResponseTime === undefined) unsupported('keyResponse');
    return s.keyResponseTime;
  }
  async setKeyResponse(level: number): Promise<void> {
    await this.setSystemSettings({ ...(await this.getSystemSettings()), keyResponseTime: level });
  }
  async getWinLock(): Promise<boolean> {
    const s = await this.getSystemSettings();
    if (s.disableWinKey === undefined) unsupported('winLock');
    return s.disableWinKey;
  }
  async setWinLock(locked: boolean): Promise<void> {
    await this.setSystemSettings({ ...(await this.getSystemSettings()), disableWinKey: locked });
  }
  async getEncoder(): Promise<EncoderConfig> {
    return unsupported('encoder');
  }
  async setEncoder(_cfg: EncoderConfig): Promise<void> {
    unsupported('encoder');
  }
  async restoreDefaults(scope: 'keymap' | 'fnLayer' | 'macros' | 'lighting'): Promise<void> {
    unsupported('factoryDefaults', `no verified default-restore path for ${scope}`);
  }
}
