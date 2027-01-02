import {
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  ScopedStateStore,
  configurable,
  encodes,
  feature,
  validateMacro,
  withoutDefaults,
} from '@openkey/core';
import type {
  BatteryStatus,
  Capabilities,
  DeviceInfo,
  Direction,
  KeyAction,
  KeyActionKind,
  KeyboardLayout,
  KeymapState,
  LayerId,
  Macro,
  MacroLimits,
  MacroPlayMode,
  PerKeyRgb,
  Rgb,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import {
  FN,
  PLAY_MODES,
  encodeCode,
  encodeMacros,
  factoryCode,
  macroLimits,
  sameCode,
} from './endorfy-codes.js';
import type { Code } from './endorfy-codes.js';
import { EVisionV2Driver } from './v2-driver.js';
import type { V2Effect } from './v2-driver.js';
import { SURMOUNT, SURMOUNT_COLOUR, V2Cmd } from './v2-session.js';
import type { V2Dialect, V2Session } from './v2-session.js';

/**
 * AJAZZ AK992 Three-Mode RGB (`320F:50C2` USB cable, `320F:50C3` 2.4 GHz Telink receiver).
 *
 * Uses second-generation EVision firmware on usage page 0xFF1C (report ID 4, 63-byte payload)
 * with four model-specific facts observed from the official “AK992 RGB Keyboard” driver and
 * verified on a real `320F:50C2` keyboard:
 *
 * - each profile in config storage is 29 bytes (`0x1D`, byte 0 = profile index 0..2), and the
 *   firmware requires writing the entire 29-byte block from `profile * 0x1D` inside `0x01..0x02`
 *   with a 10 ms pause before `0x02 END` and with `0x05 READ_CONFIG` kept outside `0x01..0x02`
 *   (partial writes at offset 1 corrupt flash without sector erase, and `0x05` inside `0x01..0x02`
 *   stalls the LED engine until power-cycle);
 * - custom per-key RGB mode is `0x13` (19), speed ranges 0..4 (inverted on the wire), colour sets
 *   are spaced by `0x180` (384 B, 128 LEDs × 3) written via `0x0B` outside `0x01..0x02`, and the
 *   active custom colour-set index sits at offset `0x18` from the effect byte (byte 25);
 * - `0x07` returns 128 × 3 factory key codes and `0x1B` returns 128 LED indices; the firmware's
 *   `0x1B` table swaps Del (slot 101 → LED 102) and Home (slot 102 → LED 101), which the official
 *   driver swaps back so every key uses `light === slot`;
 * - `0x1A` reports battery level (0..100) and status; `0x08` (read keys) is not supported.
 */
export const AK992_VENDOR_ID = 0x320f;
export const AK992_WIRED_PID = 0x50c2;
export const AK992_RECEIVER_PID = 0x50c3;
export const AK992_SLOTS = 128;
export const AK992_PROFILE_BYTES = 0x1d;
export const AK992_COLOUR_SET_BYTES = 0x180;
export const AK992_CUSTOM = 0x13;
export const AK992_HW_FIXTURE = 'fixtures/verification/ajazz-ak992-rgb-owner-test-hw.json';
export const AK992_SOURCE =
  'Official AJAZZ “AK992 RGB Keyboard” driver (facts only) and owner hardware test on 320F:50C2';

const SETTINGS_BYTES = AK992_PROFILE_BYTES - 1;
const MIN_KEYS = 90;
const wave: Direction[] = ['left', 'right'];

export const AK992_COMMANDS: ReadonlySet<number> = new Set([
  V2Cmd.BEGIN,
  V2Cmd.END,
  V2Cmd.CAPABILITIES,
  V2Cmd.READ_CONFIG,
  V2Cmd.WRITE_CONFIG,
  V2Cmd.READ_FACTORY_KEYS,
  V2Cmd.WRITE_KEYS,
  V2Cmd.READ_COLOURS,
  V2Cmd.WRITE_COLOURS,
  V2Cmd.WRITE_MACROS,
  V2Cmd.BATTERY,
  V2Cmd.READ_LED_MAP,
  V2Cmd.ONLINE,
]);

export const ak992Dialect = (receiver: boolean): V2Dialect => ({
  chunk: receiver ? 24 : 56,
  lenient: false,
  custom: AK992_CUSTOM,
  profileBytes: AK992_PROFILE_BYTES,
  wholeBlock: true,
  colourSetOffset: 0x18,
  colourSetBytes: AK992_COLOUR_SET_BYTES,
  readOutsideTx: true,
  coloursOutsideTx: true,
  endDelayMs: 10,
  settleDelayMs: 30,
  commands: AK992_COMMANDS,
  exact: true,
});

export const AK992_EFFECTS: readonly V2Effect[] = [
  [1, 'Corrugated', true, true, wave],
  [2, 'Cloud', true, true, wave],
  [3, 'Serpentine', true, true, wave],
  [4, 'Spectrum', false, true, []],
  [5, 'Breath', true, true, []],
  [6, 'Normal', true, false, []],
  [7, 'Reaction', true, true, []],
  [8, 'Ripples', true, true, []],
  [9, 'Traverse', true, true, []],
  [10, 'Stars', true, true, []],
  [11, 'Flowers', false, true, []],
  [12, 'Roll', false, true, ['up', 'down']],
  [13, 'Wave', true, true, []],
  [14, 'Cartoon', true, true, []],
  [15, 'Rain', true, true, []],
  [16, 'Scan', true, true, []],
  [SURMOUNT, 'Surmount (keeps its own colour)', false, false, []],
  [18, 'Speed', false, true, wave],
  [AK992_CUSTOM, 'Custom (per-key colours)', false, false, []],
];

const Setting = { SWAP_ARROWS: 18, ROLLOVER: 19, WIN_LOCK: 20, POLLING: 21 } as const;
const POLLING_HZ = [1000, 500, 250, 125] as const;
const MIRROR = { keymap: 'keymap', macros: 'macros' };

export function ak992RgbMatch(
  vendorId: number,
  productId: number,
): { receiver: boolean; model: string } | undefined {
  if (vendorId !== AK992_VENDOR_ID) return undefined;
  if (productId === AK992_WIRED_PID) return { receiver: false, model: 'AJAZZ AK992 RGB' };
  if (productId === AK992_RECEIVER_PID)
    return { receiver: true, model: 'AJAZZ AK992 RGB (2.4 GHz receiver)' };
  return undefined;
}

const unplaced = (layout: KeyboardLayout): KeyboardLayout => ({
  ...layout,
  keys: layout.keys.map((k) => ({ ...k, slot: -1, light: null })),
});

const codeAt = (table: Uint8Array, slot: number) => table.subarray(slot * 3, slot * 3 + 3);

function colorBytes({ r, g, b }: Rgb): [number, number, number] {
  if (![r, g, b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
    throw new ProtocolError('Invalid RGB colour.');
  return [r, g, b];
}

export class Ak992RgbDriver extends EVisionV2Driver {
  protected override readonly effects = AK992_EFFECTS;
  protected override readonly maxSpeed = 4;
  protected override readonly turned = 1;
  private readonly store: StateStore;
  private readonly receiver: boolean;
  private factory: Uint8Array | null = null;
  private macroBytes = 0;

  constructor(
    group: HidDeviceGroup,
    iface: HidInterfaceInfo,
    receiver: boolean,
    open: (i: HidInterfaceInfo) => Promise<HidTransport>,
    store: StateStore,
  ) {
    super(
      group,
      iface,
      receiver ? 'AJAZZ AK992 RGB (2.4 GHz receiver)' : 'AJAZZ AK992 RGB',
      unplaced(getLayout('ajazz-ak992-rgb')),
      open,
      ak992Dialect(receiver),
      receiver ? '2.4ghz' : 'usb',
    );
    this.receiver = receiver;
    const { serialNumber } = group.identity;
    this.store = new ScopedStateStore(
      store,
      `evision-v2:ak992-rgb:${AK992_VENDOR_ID}:${AK992_WIRED_PID}:${serialNumber ?? ''}`,
    );
  }

  protected override async prepare(session: V2Session, macroBytes: number): Promise<void> {
    this.macroBytes = macroBytes;
    try {
      const [factory, leds] = await session.tables([
        [V2Cmd.READ_FACTORY_KEYS, 0, this.slots * 3],
        [V2Cmd.READ_LED_MAP, 0, this.slots],
      ]);
      const placed = this.place(factory!, leds!);
      if (placed.keys.length < MIN_KEYS) return this.useVerifiedLights();
      this.factory = factory!;
      this.layout = placed;
    } catch (e) {
      if (!(e instanceof ProtocolError)) throw e;
      this.useVerifiedLights();
    }
  }

  private useVerifiedLights(): void {
    const picture = getLayout('ajazz-ak992-rgb');
    if (picture.keys.every((k) => (k.light ?? 0) < this.slots))
      this.layout = { ...picture, keys: picture.keys.map((k) => ({ ...k, slot: -1 })) };
  }

  private place(factory: Uint8Array, leds: Uint8Array): KeyboardLayout {
    const picture = getLayout('ajazz-ak992-rgb');
    const find = (code: Code) => {
      for (let slot = 0; slot < this.slots; slot++)
        if (sameCode(codeAt(factory, slot), code)) return slot;
      return undefined;
    };
    const found = picture.keys.flatMap((k) => {
      const slot = find(factoryCode(k));
      return slot === undefined ? [] : [{ ...k, slot }];
    });
    // The official driver swaps the Del/Home LED pair reported by 0x1B so each key addresses its
    // own LED (`light === slot`). Apply the exact same correction if firmware reports them swapped.
    const fixedLeds = leds.slice();
    const del = found.find((k) => k.usage === 0x4c);
    const home = found.find((k) => k.usage === 0x4a);
    if (del && home && fixedLeds[del.slot] === home.slot && fixedLeds[home.slot] === del.slot) {
      fixedLeds[del.slot] = del.slot;
      fixedLeds[home.slot] = home.slot;
    }
    const lights = found.map((k) => fixedLeds[k.slot]!).filter((led) => led !== 0xff);
    const mapped =
      lights.length > 0 &&
      lights.every((led) => led < this.slots) &&
      new Set(lights).size === lights.length;
    return {
      ...picture,
      keys: found.map((k) => {
        const led = mapped ? fixedLeds[k.slot]! : k.slot;
        return {
          ...k,
          slot: sameCode(codeAt(factory, k.slot), FN) ? -1 : k.slot,
          light: led === 0xff ? null : led,
        };
      }),
    };
  }

  // ── Capabilities & Device Info ──────────────────────────────────────────────────────────────────

  override getCapabilities(): Capabilities {
    const c = super.getCapabilities();
    const evidence = Evidence.OBSERVED;
    const source = this.receiver ? AK992_SOURCE : `${AK992_SOURCE} (${AK992_HW_FIXTURE})`;
    const checked = {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source,
      note: 'Stored by the keyboard in its 29-byte profile block and read back after writing; kept behind the experimental switch until full end-to-end verification.',
    };
    const blind = {
      safety: SafetyLevel.CAUTION,
      source: AK992_SOURCE,
      note: 'The keyboard confirms the change but cannot report its stored keys/macros. OpenKey shows what it last wrote.',
    };
    const untold = (what: string) =>
      feature(FeatureStatus.UNKNOWN, {
        source: AK992_SOURCE,
        note: `This keyboard did not report its key matrix, so OpenKey leaves ${what} alone.`,
      });

    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: evidence,
      source,
    });
    c.battery = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: evidence,
      source,
    });
    c.rgb = configurable('device', true, evidence, checked);
    if (this.lit().length)
      c.perKeyRgb = configurable('device', true, evidence, {
        ...checked,
        value: `${this.lit().length} keys`,
      });
    else c.perKeyRgb = untold('the colours of single keys');

    if (this.factory) {
      c.keymap = configurable('mirror', true, Evidence.OBSERVED, {
        ...blind,
        note: `${blind.note} The first write replaces any remaps saved by the AJAZZ Windows driver.`,
      });
      if (this.macroBytes) c.macros = configurable('mirror', true, Evidence.OBSERVED, blind);
    } else {
      c.keymap = c.macros = untold('them');
    }

    for (const f of ['winLock', 'nKeyRollover', 'arrowSwap', 'pollingRate'] as const)
      c[f] = configurable('device', true, evidence, checked);

    c.encoder = feature(FeatureStatus.NOT_SUPPORTED, {
      confidence: Evidence.OBSERVED,
      source: AK992_SOURCE,
      note: 'The volume knob is handled directly by firmware; the official driver has no knob setting.',
    });
    return c;
  }

  override async getDeviceInfo(): Promise<DeviceInfo> {
    const info = await super.getDeviceInfo();
    return {
      ...info,
      battery: await this.getBattery().catch(() => null),
      protocol: {
        ...info.protocol,
        name: 'EVision keyboard firmware, second generation (AJAZZ AK992 RGB)',
      },
      fields: info.fields.map((f) => ({ ...f, confidence: Evidence.OBSERVED })),
    };
  }

  override async getBattery(): Promise<BatteryStatus | null> {
    const answer = await this.live().ask(V2Cmd.BATTERY, 6);
    const level = answer[7];
    const status = answer[8];
    if (level === undefined || level > 100) return null;
    return {
      level,
      charging: status === 1 ? true : status === 0 ? false : null,
    };
  }

  // ── Lighting ────────────────────────────────────────────────────────────────────────────────────

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    const { effect, brightness, speed, direction, colorful, color } = c;
    const entry = this.getRgbEffects().effects.find((e) => e.id === effect);
    if (!entry) throw new ProtocolError(`Effect ${effect} is not offered.`);
    const { controls } = entry;
    if (controls.direction.length && !controls.direction.includes(direction))
      throw new ProtocolError('Invalid effect direction.');
    if (
      !Number.isInteger(brightness) ||
      brightness < 0 ||
      brightness > 4 ||
      !Number.isInteger(speed) ||
      speed < 0 ||
      speed > this.maxSpeed
    )
      throw new ProtocolError('Invalid brightness or speed.');
    const [r, g, b] = colorBytes(color);
    const dir = direction === 'left' || direction === 'up' ? this.turned : 0;
    const multi = controls.colorful && colorful ? 1 : 0;
    await this.live().change((mode) => {
      const wasSurmount = mode[0] === SURMOUNT;
      mode.set([effect, brightness, this.maxSpeed - speed, dir, multi, r, g, b]);
      if (!(wasSurmount && effect === SURMOUNT)) mode[SURMOUNT_COLOUR] = 0;
    });
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const lit = this.lit();
    if (!lit.length) throw new ProtocolError('This keyboard did not say where its lights are.');
    const allowed = new Set(lit);
    const snapshot = new Map<number, [number, number, number]>();
    for (const [key, color] of Object.entries(colors)) {
      const light = Number(key);
      if (!allowed.has(light)) throw new ProtocolError('Unknown key light.');
      snapshot.set(light, colorBytes(color));
    }
    await this.live().change(
      (mode) => {
        mode[0] = this.dialect.custom;
        mode[1] ||= 4;
        mode[4] = 0;
        mode[SURMOUNT_COLOUR] = 0;
      },
      (colours) => {
        for (const light of lit) {
          const rgb = snapshot.get(light) ?? [0, 0, 0];
          colours.set(rgb, light * 3);
        }
      },
    );
  }

  // ── Keymap ──────────────────────────────────────────────────────────────────────────────────────

  override canAssign(action: KeyAction): boolean {
    return encodes(action, (a) => encodeCode(a, false));
  }

  override getKeyActionKinds(): readonly KeyActionKind[] {
    return ['default', 'disabled', 'keyboard', 'consumer', 'mouse', 'macro'];
  }

  private matrix(): Uint8Array {
    if (!this.factory) throw new ProtocolError('This keyboard did not say where its keys are.');
    return this.factory;
  }

  private remappable(): number[] {
    return this.layout.keys.flatMap((k) => (k.slot < 0 ? [] : [k.slot]));
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    if (layer !== 'base') throw new ProtocolError(`This keyboard has no ${layer} layer.`);
    const kept = await this.store.get<Record<number, KeyAction>>(MIRROR.keymap);
    return { layer, slots: kept ?? {}, provenance: kept ? 'mirror' : 'assumed-default' };
  }

  override async setKeymap({ layer, slots }: KeymapState): Promise<void> {
    if (layer !== 'base') throw new ProtocolError(`This keyboard has no ${layer} layer.`);
    const allowed = new Set(this.remappable());
    const factory = this.matrix();
    const kept = (await this.getKeymap(layer)).slots;
    const wanted = withoutDefaults({ ...kept, ...slots });
    const table = factory.slice();
    for (const [key, action] of Object.entries(wanted)) {
      const slot = Number(key);
      if (!allowed.has(slot))
        throw new ProtocolError(`Key ${slot} of this keyboard cannot be changed.`);
      table.set(
        action.kind === 'default' ? codeAt(factory, slot) : encodeCode(action, false),
        slot * 3,
      );
    }
    await this.live().store(V2Cmd.WRITE_KEYS, 0, table);
    await this.store.set(MIRROR.keymap, wanted);
  }

  // ── Macros ──────────────────────────────────────────────────────────────────────────────────────

  override getMacroPlayModes(): readonly MacroPlayMode[] {
    return PLAY_MODES;
  }

  override getMacroLimits(): MacroLimits {
    return macroLimits(this.macroBytes);
  }

  override async getMacros(): Promise<Macro[]> {
    return (await this.store.get<Macro[]>(MIRROR.macros)) ?? [];
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    this.matrix();
    const limits = this.getMacroLimits();
    for (const m of macros) {
      const problems = validateMacro(m, limits);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    await this.live().store(V2Cmd.WRITE_MACROS, 0, encodeMacros(macros, limits.storageBytes));
    await this.store.set(MIRROR.macros, macros);
  }

  // ── Settings ────────────────────────────────────────────────────────────────────────────────────

  override getSettingsSchema(): SettingsSchema {
    return { pollingRateHz: POLLING_HZ.map((value) => ({ value, label: `${value} Hz` })) };
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const s = await this.live().readSettings(SETTINGS_BYTES);
    const rate = POLLING_HZ[s[Setting.POLLING]!];
    return {
      disableWinKey: s[Setting.WIN_LOCK] !== 0,
      nKeyRollover: s[Setting.ROLLOVER] !== 0,
      swapArrows: s[Setting.SWAP_ARROWS] !== 0,
      ...(rate ? { pollingRateHz: rate } : {}),
    };
  }

  override async setSystemSettings(next: SystemSettings): Promise<void> {
    const { pollingRateHz: hz } = next;
    const rate = POLLING_HZ.findIndex((v) => v === hz);
    if (hz !== undefined && rate < 0)
      throw new ProtocolError(`${hz} Hz is not a setting of this keyboard.`);
    await this.live().changeSettings(SETTINGS_BYTES, (s) => {
      const put = (at: number, on: boolean | undefined) => {
        if (on !== undefined && (s[at] !== 0) !== on) s[at] = on ? 1 : 0;
      };
      put(Setting.WIN_LOCK, next.disableWinKey);
      put(Setting.ROLLOVER, next.nKeyRollover);
      put(Setting.SWAP_ARROWS, next.swapArrows);
      if (rate >= 0) s[Setting.POLLING] = rate;
    });
  }

  override async getPollingRate(): Promise<number> {
    const hz = (await this.getSystemSettings()).pollingRateHz;
    if (!hz) throw new ProtocolError('This keyboard did not report a known rate.');
    return hz;
  }

  override setPollingRate(hz: number): Promise<void> {
    return this.setSystemSettings({ pollingRateHz: hz });
  }
}
