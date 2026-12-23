import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  ScopedStateStore,
  TftUploadError,
  UnsupportedFeatureError,
  clamp,
  configurable,
  emptyCapabilities,
  feature,
  hex16,
  travelScale,
  usageName,
} from '@openkey/core';
import type {
  BatteryStatus,
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyAction,
  KeyActionKind,
  KeyTravel,
  KeyboardLayout,
  KeymapState,
  LayerId,
  LightZone,
  Macro,
  MacroLimits,
  PacketLog,
  PerKeyRgb,
  ProgressCallback,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TftFrame,
  TftInfo,
  TftStatus,
  TransportMode,
  UploadOptions,
} from '@openkey/core';
import { LoggingTransport, findInterface, maxReportSize } from '@openkey/hid';
import type { HidDeviceGroup, HidTransport } from '@openkey/hid';
import { getLayout, getProfile } from '@openkey/devices';
import type { DriverOptions } from '../../registry.js';
import { Page } from '../common/key-slot.js';
import { decodePerKeyEntries } from '../common/per-key.js';
import {
  CUSTOM_LED_BYTES,
  Cmd,
  DEVICE_INFO_BYTES,
  DKS_BYTES,
  GAME_MODE_BYTES,
  KEY_TABLE_BYTES,
  LED_EFFECT_BYTES,
  LIGHT_BOX_BYTES,
  MACRO_INDEX_BYTES,
  MACRO_SLOTS,
  MAGNETIC_RT_BYTES,
  MAGNETIC_RT_SLOTS,
  TFT_DEFAULT_REPORT_BYTES,
  TFT_USAGE_PAGE,
} from './constants.js';
import {
  LED_OFFSETS,
  SENSOR_HUB,
  SENSOR_MOUSE,
  SOCD_MODES,
  TFT_NONE,
  TFT_PORTRAIT,
  aa55CodeToHz,
  aa55HzToCode,
  aa55MmToScale255,
  buildAa55TftPayload,
  decodeDeviceInfo,
  decodeGameMode,
  decodeLedEffect,
  decodeMacroBlock,
  decodeMagneticAxisRt,
  encodeGameMode,
  encodeLedEffect,
  encodeMacrosAa55,
  encodeMagneticAxisRt,
  hasValidMagneticRt,
  macroSpace,
  rtOn,
  scale255ToAa55Mm,
  tftChunkHeader,
} from './codecs.js';
import type {
  Aa55Actuation,
  Aa55DeviceInfo,
  Aa55GameMode,
  Aa55MagneticEntry,
  SocdMode,
} from './codecs.js';
import { LIGHTS_OFF, PER_KEY_EFFECT, aa55Effects } from './effects.js';
import { offeredFunctions } from './functions.js';
import { changeKeyTable, decodeKeyTable, lostKeys, socdPairs } from './keymap.js';
import type { KeyTableContext } from './keymap.js';
import { commandChannel } from './match.js';
import { Aa55Link } from './transfer.js';
import { boardId, boardName, boardSource, loadWebBoard, webLayout } from './webboards.js';
import type { WebBoard, WebIdentity } from './webboards.js';

export const SONIX_AA55_PROTOCOL_ID = 'sonix-aa55';

/** The web driver's own limits for the time before the lights and the radio go to sleep. */
const SLEEP_MAX_MINUTES = 30;
const SLEEP_OPTIONS = [0, 1, 2, 3, 5, 10, 15, 20, SLEEP_MAX_MINUTES];
/** Top and bottom dead zones go up to half a millimetre in the web driver. */
const DEAD_ZONE_MAX_MM = 0.5;
/** Travel at the end of the actuation editor's 0–255 scale. */
const FULL_SCALE_MM = 4;

/** Like `clamp`, without rounding to whole numbers. */
const within = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const SRC = 'AJAZZ web driver (ajazz.driveall.cn)';
const MAKER_SRC = 'The makers’ own app (AULA F99 MAX driver 1.0.3), which speaks the same protocol';
/** Boards on which a public project has used these commands, with what it covers. */
const TESTED: Record<string, string> = {
  'ajazz-web-0c45-8043':
    'fraustiz/freejazz (MIT) used it on an AK980 MAX, firmware 1.28: keys, lighting, per-key colours, macros, settings and magnetic switches',
  'ajazz-web-0c45-8047':
    'w32394045-dotcom/ajazz-mk87 (MIT) used it on an MK87, firmware 1.19: keys, lighting, macros and settings',
  'ajazz-rx-0c45-fefe-18':
    'w32394045-dotcom/ajazz-mk87 (MIT) used it on an MK87 through the receiver: keys, lighting, macros and settings',
};

export interface KeyPairSetting {
  /** HID usages of the two keys. */
  a: number;
  b: number;
  mode: SocdMode;
}

export interface Aa55Boards {
  /** The web driver's entry for the USB identity. A receiver's board is known after connecting. */
  identity?: WebIdentity | undefined;
  board?: WebBoard | null;
  /** The AK820 Pro this adapter was first built for has its own profile and layout. */
  curated?: boolean;
}

export class SonixAa55Driver extends BaseKeyboardDriver {
  readonly protocolId = SONIX_AA55_PROTOCOL_ID;
  readonly transport: TransportMode;
  private link: Aa55Link | null = null;
  private tftLink: Aa55Link | null = null;
  private transports: HidTransport[] = [];
  private info: Aa55DeviceInfo | null = null;
  private board: WebBoard | null;
  private readonly identity: WebIdentity | undefined;
  private layout: KeyboardLayout | null = null;
  private readonly profile;
  private hasMagnetism = false;
  /** Factory table of the Fn layer: it names the functions the keyboard has. */
  private factoryFn: Uint8Array | null = null;
  private settings: Aa55GameMode | null = null;
  /** Highest brightness and speed seen: some firmware uses one step more than its web page shows. */
  private seen = { brightness: 0, speed: 0 };
  private readonly store: StateStore;
  private readonly log: PacketLog;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly opts: DriverOptions,
    boards: Aa55Boards = {},
  ) {
    super();
    this.identity = boards.identity;
    this.profile = boards.curated ? getProfile('ak820-pro-online') : undefined;
    this.board = null;
    this.useBoard(boards.board ?? null);
    this.transport = this.identity?.wireless ? '2.4ghz' : group.transportHint;
    this.store = new ScopedStateStore(opts.store, `${SONIX_AA55_PROTOCOL_ID}:${group.key}`);
    this.log = opts.log;
  }

  private useBoard(board: WebBoard | null): void {
    this.board = board;
    this.layout = this.profile ? getLayout(this.profile.layout) : board ? webLayout(board) : null;
  }

  async connect(): Promise<void> {
    if (this.link) return;
    const channel = commandChannel(this.group, !!this.identity);
    if (!channel)
      throw new UnsupportedFeatureError(
        'configuration',
        'no online-driver configuration collection',
      );
    const sleep = this.opts.sleep ? { sleep: this.opts.sleep } : {};
    const t = new LoggingTransport(await this.group.openInterface(channel.iface), this.log);
    this.transports.push(t);
    const link = new Aa55Link(t, { ...sleep, collection: channel.collection });
    this.info = decodeDeviceInfo(await link.read(Cmd.GET_DEVICE_INFO, DEVICE_INFO_BYTES));
    this.link = link;
    const info = this.info;
    if (info.sensor === SENSOR_MOUSE || info.sensor === SENSOR_HUB)
      throw new UnsupportedFeatureError('configuration', 'this is not a keyboard');
    if (info.frameVersion === 1) link.minTimeoutMs = 2000;
    // One receiver model serves many keyboards: the answer says which one is behind it.
    if (this.identity?.wireless)
      this.useBoard(await loadWebBoard(this.identity, [info.manufacturer, info.product]));
    if (this.updating) return;

    const optional = (cmd: number, bytes: number) =>
      link.read(cmd, bytes, { maxRetries: 1 }).catch(() => null);
    const b = this.board;
    if (b && (b.fn || b.baseFunctions))
      this.factoryFn = await optional(Cmd.GET_DEFAULT_FN_KEY_MATRIX, KEY_TABLE_BYTES);
    if (b?.routes.includes('performance'))
      this.hasMagnetism = hasValidMagneticRt(
        await optional(Cmd.GET_MAGNETIC_AXIS_RT, MAGNETIC_RT_BYTES),
        info.rtPrecision,
      );
    const settings = await optional(Cmd.GET_GAME_MODE, GAME_MODE_BYTES);
    this.settings = settings && decodeGameMode(settings);

    const tftIface = findInterface(this.group, (c) => c.usagePage === TFT_USAGE_PAGE);
    if (tftIface && this.screen) {
      const tt = new LoggingTransport(await this.group.openInterface(tftIface), this.log);
      this.transports.push(tt);
      this.tftLink = new Aa55Link(tt, {
        ...sleep,
        packetSize:
          maxReportSize(tftIface.collections[0]?.outputReports ?? []) || TFT_DEFAULT_REPORT_BYTES,
      });
    }
  }

  async disconnect(): Promise<void> {
    this.link = null;
    this.tftLink = null;
    for (const t of this.transports.splice(0)) await t.close().catch(() => undefined);
  }

  private l(): Aa55Link {
    if (!this.link) throw new UnsupportedFeatureError('configuration', 'not connected');
    if (this.updating)
      throw new ProtocolError(
        'The keyboard waits for a firmware update. Finish it with its maker’s own driver first.',
      );
    return this.link;
  }

  /** The keyboard is in the middle of a firmware update: nothing but its identity can be read. */
  private get updating(): boolean {
    return this.info?.firmwareStatus === 1;
  }

  private write(cmd: number, data: Uint8Array, timeoutMs?: number) {
    return this.l().transfer({
      cmd,
      contentSize: data.length,
      data,
      ...(timeoutMs ? { timeoutMs } : {}),
    });
  }

  private routed(page: string): boolean {
    return !!this.board?.routes.includes(page);
  }

  private get advanced(): readonly string[] {
    return this.board?.advanced ?? [];
  }

  private get perKey(): boolean {
    return (
      this.routed('lighting') &&
      !this.board!.hiddenEffects?.includes(PER_KEY_EFFECT) &&
      this.getLayout().keys.some((k) => k.light !== null)
    );
  }

  /** Screen size as the picture must be drawn, or null without a screen. */
  private get screen(): { width: number; height: number } | null {
    const size = this.board?.screen;
    if (!size || !this.info || this.info.tftDirection === TFT_NONE) return null;
    const [width, height] = size;
    return this.info.tftDirection === TFT_PORTRAIT
      ? { width: height, height: width }
      : { width, height };
  }

  getLayout(): KeyboardLayout {
    return (
      this.layout ?? {
        id: 'sonix-aa55',
        name: 'AJAZZ keyboard',
        width: 1,
        height: 1,
        keys: [],
        source: 'this keyboard is not in its maker’s driver, so its keys are not known',
      }
    );
  }

  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    const kinds: KeyActionKind[] = ['default', 'keyboard', 'consumer', 'mouse', 'disabled'];
    if (this.routed('macro')) kinds.push('macro');
    if (this.advanced.includes('MT')) kinds.push('tap-hold');
    if (this.advanced.includes('TGL')) kinds.push('key-toggle');
    if (layer === 'base' && this.dynamicKeyMm) kinds.push('dynamic');
    if (this.getSpecialActions('fn').length || this.getSpecialActions('base').length)
      kinds.push('special');
    return kinds;
  }

  override getSpecialActions(layer: LayerId = 'base') {
    const b = this.board;
    if (!b || !this.info || !(layer === 'fn' ? b.fn : b.baseFunctions)) return [];
    return offeredFunctions(this.factoryFn, b.functions ?? [], this.info.frameVersion);
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const S = Evidence.OBSERVED;
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: S,
      source: 'GET_DEVICE_INFO (_n)',
    });
    if (this.hasBattery)
      c.battery = feature(FeatureStatus.READ_ONLY, {
        read: 'device',
        confidence: S,
        source: 'GET_DEVICE_INFO byte 17',
      });
    if (this.updating) return c;
    const b = this.board;
    const tested = b && TESTED[boardId(b)];
    const write = (extra: { note?: string; value?: string; source?: string } = {}) =>
      configurable('device', true, S, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: b?.maker ? MAKER_SRC : SRC,
        ...(tested ? { note: tested } : {}),
        ...extra,
      });
    // The lighting block is the same on every keyboard of the family, the rest needs its key numbers.
    if (!b || this.routed('lighting')) c.rgb = write();
    if (!b) {
      c.keymap = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.INFERRED,
        note: this.identity?.wireless
          ? 'The receiver relays a keyboard its maker’s driver does not list; its keys are not known.'
          : 'No maker’s driver OpenKey has read lists this keyboard; its keys are not known.',
      });
      return c;
    }
    c.keymap = write();
    if (b.fn) c.fnLayer = write();
    if (this.routed('macro')) c.macros = write();
    if (this.perKey)
      c.perKeyRgb = write(
        this.profile || boardId(b) === 'ajazz-web-0c45-8043'
          ? {}
          : {
              note: `LEDs are taken to be numbered like the keys, as ${boardSource(b)} does; not confirmed on this board.`,
            },
      );
    if (b.lightBox) c.lightZones = write({ value: 'Light box' });
    if (this.sleepOffered) c.sleep = write();
    if (b.keyDelay && this.settings) c.keyResponse = write();
    if (b.rates?.length && this.settings)
      c.pollingRate = write({
        value: b.rates.map((r) => `${r}`).join(' / ') + ' Hz',
        note: 'The keyboard may disconnect for a moment when the rate changes.',
      });
    if (this.hasMagnetism) {
      const range = b.travel ? ` (${b.travel[0]}–${b.travel[1]} mm)` : '';
      c.actuation = write({
        note: `Actuation point per key${range}, read from the keyboard and read back after writing.`,
      });
      c.rapidTrigger = write({
        note: 'Press and release distance per key, and continuous Rapid Trigger; read back after writing.',
      });
    }
    if (b.wheel)
      c.encoder = write({
        value:
          b.wheel.center === undefined ? 'Turn left, turn right' : 'Turn left, turn right, press',
        note: 'Each of them is a key of the key map.',
      });
    else if (this.profile)
      c.encoder = feature(FeatureStatus.PHYSICALLY_PRESENT, {
        confidence: S,
        value: 'Volume up / down, mute',
        note: 'wheelKeys is empty for the AK820 Pro in the online driver.',
      });
    if (this.tftLink) {
      c.tft = configurable('none', true, Evidence.INFERRED, {
        safety: SafetyLevel.HIGH_RISK,
        note: 'Chunk format from the online driver; not hardware-verified by OpenKey (experimental).',
      });
      c.tftGif = { ...c.tft };
      c.tftClock = configurable('none', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
      });
      c.tftBuiltIn = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.INFERRED,
        note: 'SET_TFT_BUILT_IN_INDEX exists; built-in count unknown.',
      });
    }
    c.factoryDefaults = configurable('none', true, S, {
      safety: SafetyLevel.HIGH_RISK,
      note: 'Gives every key its factory function back. The keyboard’s own factory-reset command is blocked by policy.',
    });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const i = this.info;
    if (!i) throw new UnsupportedFeatureError('deviceInfo', 'not connected');
    const S = Evidence.OBSERVED;
    const b = this.board;
    const field = (
      key: string,
      label: string,
      value: string | number,
      confidence: Evidence = S,
    ) => ({
      key,
      label,
      value,
      confidence,
      source: 'GET_DEVICE_INFO',
    });
    return {
      model:
        this.profile?.model ??
        (b ? boardName(b) : this.group.identity.productName || 'AJAZZ keyboard'),
      profileId: this.profile?.id ?? (b ? boardId(b) : 'sonix-aa55'),
      identity: this.group.identity,
      firmware: { version: i.version, source: 'GET_DEVICE_INFO', confidence: S },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name: 'Sonix online-driver protocol (AA/55 output reports)',
        revision: `frameVersion ${i.frameVersion}`,
      },
      battery: this.battery(i),
      fields: [
        field('vidpid', 'VID/PID reported by firmware', `${hex16(i.vid)}:${hex16(i.pid)}`),
        ...(this.updating
          ? [field('update', 'State', 'waiting for a firmware update in its maker’s driver')]
          : []),
        ...(this.identity?.wireless
          ? [field('relays', 'Keyboard behind the receiver', `${i.manufacturer}-${i.product}`)]
          : []),
        field('macroSpace', 'Macro space', macroSpace(i, !!b?.macroSpace)),
        field('profile', 'Current profile', i.currentProfile),
        ...(this.screen ? [field('tftMaxFrames', 'TFT max frames', i.tftMaxFrames)] : []),
        field('workMode', 'Work mode', i.workMode, Evidence.INFERRED),
      ],
    };
  }

  /** Keyboards without a battery report 0 (or an impossible level). */
  private get hasBattery(): boolean {
    const level = this.info?.batteryLevel ?? 0;
    return level >= 1 && level <= 100;
  }

  private battery(i: Aa55DeviceInfo): BatteryStatus | null {
    return i.batteryLevel >= 1 && i.batteryLevel <= 100
      ? { level: i.batteryLevel, charging: i.chargeStatus === 1 }
      : null;
  }

  override async getBattery(): Promise<BatteryStatus | null> {
    return this.battery(
      decodeDeviceInfo(await this.l().read(Cmd.GET_DEVICE_INFO, DEVICE_INFO_BYTES)),
    );
  }

  // ── Keys ──────────────────────────────────────────────────────────────────────────────────────

  private keyTable(layer: LayerId): KeyTableContext & { read: number; write: number } {
    if (!this.board) throw new ProtocolError('The keys of this keyboard are not known.');
    if (layer === 'base')
      return {
        layout: this.getLayout(),
        layer,
        factory: null,
        read: Cmd.GET_KEY,
        write: Cmd.SET_KEY,
      };
    if (layer === 'fn' && this.board.fn)
      return {
        layout: this.getLayout(),
        layer,
        factory: this.factoryFn,
        read: Cmd.GET_FN_KEY,
        write: Cmd.SET_FN_KEY,
      };
    throw new ProtocolError(`This keyboard has no ${layer} layer to edit.`);
  }

  get dynamicKeyMm(): number | undefined {
    return !this.updating && this.hasMagnetism && this.advanced.includes('DKS')
      ? this.board?.travel?.[1]
      : undefined;
  }

  /** The records behind the dynamic keystrokes of a key table; null where it can have none. */
  private async dksStore(layer: LayerId): Promise<Uint8Array | null> {
    return layer === 'base' && this.dynamicKeyMm
      ? this.l().read(Cmd.GET_MAGNETIC_AXIS_DKS, DKS_BYTES)
      : null;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const t = this.keyTable(layer);
    const table = await this.l().read(t.read, KEY_TABLE_BYTES);
    return decodeKeyTable(table, { ...t, dks: await this.dksStore(layer) });
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    const t = this.keyTable(state.layer);
    const before = await this.l().read(t.read, KEY_TABLE_BYTES);
    const store = await this.dksStore(state.layer);
    const { table, changed, dks } = changeKeyTable(
      before,
      state,
      { ...t, dks: store },
      {
        functions: new Set(this.getSpecialActions(state.layer).map((f) => f.code)),
        advanced: this.advanced,
        ...(this.dynamicKeyMm ? { travelMm: this.dynamicKeyMm } : {}),
      },
    );
    if (!changed.length) return;
    if (dks.first) await this.write(Cmd.SET_MAGNETIC_AXIS_DKS, dks.first, 2000);
    if (!before.every((v, i) => v === table[i])) await this.write(t.write, table, 1000);
    if (dks.last) await this.write(Cmd.SET_MAGNETIC_AXIS_DKS, dks.last, 2000);
    const lost = lostKeys(table, await this.l().read(t.read, KEY_TABLE_BYTES), changed, t, {
      wrote: dks.last ?? dks.first ?? store,
      back: await this.dksStore(state.layer),
    });
    if (lost.length)
      throw new ReadbackMismatchError(`The keyboard did not keep ${lost.length} key(s).`, {
        keys: lost,
      });
  }

  override async restoreDefaults(
    scope: 'keymap' | 'fnLayer' | 'macros' | 'lighting',
  ): Promise<void> {
    if (scope === 'keymap' || scope === 'fnLayer')
      return this.setKeymap({
        layer: scope === 'keymap' ? 'base' : 'fn',
        slots: Object.fromEntries(
          this.getLayout()
            .keys.filter((k) => k.slot >= 0 && !(scope === 'fnLayer' && k.fnLocked))
            .map((k) => [k.slot, { kind: 'default' as const }]),
        ),
        provenance: 'mirror',
      });
    if (scope === 'macros') return this.setMacros([]);
    return super.restoreDefaults(scope);
  }

  /** Whether two opposing keys can be made a SOCD pair ("Snap Tap"). */
  get socdPairs(): boolean {
    return !this.updating && this.advanced.includes('SOCD');
  }

  /** Duck-typed: the pairs set on the main layer. */
  async getSocdPairs(): Promise<KeyPairSetting[]> {
    const table = await this.l().read(Cmd.GET_KEY, KEY_TABLE_BYTES);
    return socdPairs(table).flatMap(({ a, b, mode }) => {
      const m = (Object.entries(SOCD_MODES) as [SocdMode, number][]).find(([, v]) => v === mode);
      return m ? [{ a, b, mode: m[0] }] : [];
    });
  }

  /**
   * Duck-typed: makes two keys (HID usages) a pair, or with `off` ordinary keys again. Like the web
   * driver, both keys of a magnetic pair get the first key's switch settings before the pair is set.
   */
  async setSocdPair(a: number, b: number, mode: SocdMode | 'off'): Promise<void> {
    if (!this.socdPairs) throw new ProtocolError('This keyboard has no key pairs.');
    const t = this.keyTable('base');
    const slotOf = (usage: number) => {
      const k = t.layout.keys.find((x) => x.usage === usage && x.slot >= 0);
      if (!k) throw new ProtocolError(`This keyboard has no ${usageName(0x07, usage)} key.`);
      return k.slot;
    };
    const [sa, sb] = [slotOf(a), slotOf(b)];
    if (sa === sb) throw new ProtocolError('A pair needs two different keys.');
    const table = await this.l().read(t.read, KEY_TABLE_BYTES);
    const slots: KeymapState['slots'] = {};
    // A key that already belongs to another pair releases its old partner.
    for (const p of socdPairs(table))
      if ([p.a, p.b].some((u) => u === a || u === b))
        for (const u of [p.a, p.b]) slots[slotOf(u)] = { kind: 'default' };
    const pair: KeyAction =
      mode === 'off'
        ? { kind: 'default' }
        : { kind: 'raw', bytes: [Page.SOCD, SOCD_MODES[mode], a, b] };
    slots[sa] = pair;
    slots[sb] = pair;
    if (mode !== 'off' && this.hasMagnetism) {
      const entries = await this.magnetics();
      entries[sb] = { ...entries[sa]! };
      await this.writeMagnetics(entries, [sa, sb]);
    }
    await this.setKeymap({ layer: 'base', slots, provenance: 'mirror' });
  }

  // ── Lighting ──────────────────────────────────────────────────────────────────────────────────

  override getRgbEffects(): EffectCatalog {
    const cat = aa55Effects(this.board);
    const { customEffect: _unused, ...plain } = cat;
    return {
      ...(this.perKey ? cat : plain),
      brightness: { ...cat.brightness, max: Math.max(cat.brightness.max, this.seen.brightness) },
      speed: { ...cat.speed, max: Math.max(cat.speed.max, this.seen.speed) },
    };
  }

  private async lightBlock(): Promise<Uint8Array> {
    const raw = await this.l().read(Cmd.GET_LED_EFFECT, LED_EFFECT_BYTES);
    // One step above the web page's range is real on some firmware; anything higher is not a level.
    const cat = aa55Effects(this.board);
    for (const [key, at] of [
      ['brightness', LED_OFFSETS.brightness],
      ['speed', LED_OFFSETS.speed],
    ] as const)
      if (raw[at] === cat[key].max + 1) this.seen[key] = raw[at];
    return raw;
  }

  /**
   * After any change some firmware answers "white, multicolour" whatever colour it shows
   * (fraustiz/freejazz, AK980 MAX). The colour OpenKey wrote last is given back in that case, as long
   * as everything else still is as written.
   */
  override async getRgbConfig(): Promise<RgbConfig> {
    const now = decodeLedEffect(await this.lightBlock());
    const last = await this.store.get<RgbConfig>('rgb');
    const masked = now.colorful && [now.color.r, now.color.g, now.color.b].every((v) => v === 255);
    const unchanged =
      last &&
      (['effect', 'brightness', 'speed', 'direction'] as const).every((k) => last[k] === now[k]);
    return masked && unchanged ? { ...now, color: last.color, colorful: last.colorful } : now;
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const base = await this.lightBlock();
    const cat = this.getRgbEffects();
    const known =
      config.effect === LIGHTS_OFF ||
      config.effect === base[LED_OFFSETS.mode] ||
      config.effect === cat.customEffect ||
      cat.effects.some((e) => e.id === config.effect);
    if (!known) throw new ProtocolError(`Effect ${config.effect} is not offered on this keyboard.`);
    if (config.brightness > cat.brightness.max || config.speed > cat.speed.max)
      throw new ProtocolError('Brightness or speed is above what this keyboard has.');
    await this.write(Cmd.SET_LED_EFFECT, encodeLedEffect(config, base));
    await this.store.set('rgb', config);
  }

  private ledIndices(): number[] {
    return this.getLayout()
      .keys.map((k) => k.light)
      .filter((n): n is number => n !== null && n < CUSTOM_LED_BYTES / 4);
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    if (!this.perKey) return super.getPerKeyRgb();
    return decodePerKeyEntries(
      await this.l().read(Cmd.GET_CUSTOM_LED_DATA, CUSTOM_LED_BYTES, { timeoutMs: 2000 }),
      this.ledIndices(),
    );
  }

  /** Writes the table with the given keys changed, then shows it at the present brightness. */
  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (!this.perKey) return super.setPerKeyRgb(colors);
    const leds = new Set(this.ledIndices());
    const table = await this.l().read(Cmd.GET_CUSTOM_LED_DATA, CUSTOM_LED_BYTES, {
      timeoutMs: 2000,
    });
    for (let n = 0; n < CUSTOM_LED_BYTES / 4; n++) table[n * 4] = n;
    for (const [key, c] of Object.entries(colors)) {
      const n = Number(key);
      if (!leds.has(n)) throw new ProtocolError(`Light ${key} is not a key of this keyboard.`);
      table.set(
        [c.r, c.g, c.b].map((v) => clamp(Math.round(v), 0, 255)),
        n * 4 + 1,
      );
    }
    await this.write(Cmd.SET_CUSTOM_LED_DATA, table, 2000);
    const now = await this.getRgbConfig();
    if (now.effect !== PER_KEY_EFFECT || now.brightness === 0)
      await this.setRgbConfig({
        ...now,
        effect: PER_KEY_EFFECT,
        brightness: now.brightness || this.getRgbEffects().brightness.max,
      });
  }

  override async getLightZones(): Promise<LightZone[]> {
    if (!this.board?.lightBox) return super.getLightZones();
    const [, r, g, b] = await this.l().read(Cmd.GET_LIGHT_BOX, LIGHT_BOX_BYTES);
    return [{ id: 'light-box', name: 'Light box', color: { r: r!, g: g!, b: b! } }];
  }

  /** Changes the light box's colour and turns its rainbow mode off; mode and levels stay. */
  override async setLightZones(zones: Pick<LightZone, 'id' | 'color'>[]): Promise<void> {
    if (!this.board?.lightBox) return super.setLightZones(zones);
    for (const { id, color } of zones) {
      if (id !== 'light-box') throw new ProtocolError(`Zone “${id}” is not on this keyboard.`);
      const block = await this.l().read(Cmd.GET_LIGHT_BOX, LIGHT_BOX_BYTES);
      block.set([color.r, color.g, color.b], LED_OFFSETS.r);
      block[LED_OFFSETS.colorMode] = 0;
      await this.write(Cmd.SET_LIGHT_BOX, block);
      const back = await this.l().read(Cmd.GET_LIGHT_BOX, LIGHT_BOX_BYTES);
      if ([LED_OFFSETS.r, LED_OFFSETS.g, LED_OFFSETS.b].some((i) => back[i] !== block[i]))
        throw new ReadbackMismatchError('The keyboard did not keep the colour of its light box.');
    }
  }

  // ── Macros ────────────────────────────────────────────────────────────────────────────────────

  private get macroBytes(): number {
    return this.info ? macroSpace(this.info, !!this.board?.macroSpace) : 0;
  }

  override getMacroLimits(): MacroLimits {
    return {
      slots: MACRO_SLOTS,
      // The web driver counts the macros alone; `storageBytes` includes the index table.
      storageBytes: MACRO_INDEX_BYTES + this.macroBytes,
      minDelayMs: 0,
      maxDelayMs: 0xffff,
    };
  }

  override async getMacros(): Promise<Macro[]> {
    const l = this.l();
    const index = await l.read(Cmd.GET_MACRO, MACRO_INDEX_BYTES, { addrStart: 0 });
    const view = new DataView(index.buffer, index.byteOffset, index.byteLength);
    const out: Macro[] = [];
    for (let i = 0; i < MACRO_SLOTS; i++) {
      const addr = view.getUint32(i * 4, true);
      // Never written storage reads as zeros or as erased flash.
      if (!addr || addr === 0xffffffff) continue;
      const outside = () => new ProtocolError(`Macro ${i + 1} points outside the macro storage.`);
      if (addr < MACRO_INDEX_BYTES || addr + 4 > 0x10000) throw outside();
      const head = await l.read(Cmd.GET_MACRO, 4, { addrStart: addr });
      const count = Math.floor((head[0]! | (head[1]! << 8)) / 2);
      if (addr + 4 + count * 4 > 0x10000) throw outside();
      const actions = count
        ? await l.read(Cmd.GET_MACRO, count * 4, { addrStart: addr + 4 })
        : new Uint8Array();
      out.push({ index: i, events: decodeMacroBlock(actions, count) });
    }
    return out;
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    if (!this.routed('macro')) return super.setMacros(macros);
    const { index, data } = encodeMacrosAa55(macros);
    if (data.length > this.macroBytes)
      throw new UnsupportedFeatureError(
        'macros',
        `the macros need ${data.length} bytes; this keyboard has ${this.macroBytes}`,
      );
    const l = this.l();
    await l.transfer({
      cmd: Cmd.SET_MACRO,
      contentSize: MACRO_INDEX_BYTES,
      isNeedLastPacketFlag: false,
      addrStart: 0,
      data: index,
    });
    if (data.length)
      await l.transfer({
        cmd: Cmd.SET_MACRO,
        contentSize: data.length,
        isNeedLastPacketFlag: true,
        addrStart: MACRO_INDEX_BYTES,
        data,
      });
  }

  // ── Settings ──────────────────────────────────────────────────────────────────────────────────

  /**
   * AJAZZ offers the sleep time with every radio keyboard. A wired one gets it only when it already
   * reports a sensible time, because on others the byte may mean nothing.
   */
  private get sleepOffered(): boolean {
    const minutes = this.settings?.sleepTime ?? 0;
    return !!this.settings && (!!this.identity?.wireless || (minutes >= 1 && minutes <= 60));
  }

  override getSettingsSchema(): SettingsSchema {
    const b = this.board;
    const minutes = new Set(SLEEP_OPTIONS);
    if (this.settings?.sleepTime) minutes.add(this.settings.sleepTime);
    return {
      ...(this.sleepOffered
        ? {
            sleepTime: [...minutes]
              .sort((x, y) => x - y)
              .map((m) => ({
                value: m,
                label: m === 0 ? 'Never' : m === 1 ? '1 minute' : `${m} minutes`,
              })),
          }
        : {}),
      ...(b?.keyDelay && this.settings
        ? {
            keyResponseTime: [1, 2, 3, 4, 5].map((n) => ({ value: n, label: `Level ${n}` })),
          }
        : {}),
      ...(b?.rates?.length && this.settings
        ? { pollingRateHz: b.rates.map((hz) => ({ value: hz, label: `${hz} Hz` })) }
        : {}),
    };
  }

  private async gameMode(): Promise<Aa55GameMode> {
    this.settings = decodeGameMode(await this.l().read(Cmd.GET_GAME_MODE, GAME_MODE_BYTES));
    return this.settings;
  }

  /** Receivers with their own rate keep it in Hz; everything else uses the rate codes. */
  private rateOf(g: Aa55GameMode): number | undefined {
    return this.identity?.wireless && g.wirelessReportRate
      ? g.wirelessReportRate
      : aa55CodeToHz(g.reportRate);
  }

  override async getPollingRate(): Promise<number> {
    const hz = this.rateOf(await this.gameMode());
    if (hz === undefined) throw new ProtocolError('The keyboard reports an unknown polling rate.');
    return hz;
  }

  override async setPollingRate(hz: number): Promise<void> {
    await this.setSystemSettings({ pollingRateHz: hz });
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const g = await this.gameMode();
    const schema = this.getSettingsSchema();
    const hz = this.rateOf(g);
    return {
      ...(schema.sleepTime ? { sleepTime: g.sleepTime } : {}),
      ...(schema.keyResponseTime ? { keyResponseTime: g.keyDelay } : {}),
      ...(schema.pollingRateHz && hz !== undefined ? { pollingRateHz: hz } : {}),
    };
  }

  /** Reads the settings block, changes the given fields, writes it whole and reads it again. */
  override async setSystemSettings(s: SystemSettings): Promise<void> {
    const g = await this.gameMode();
    const schema = this.getSettingsSchema();
    const next: Aa55GameMode = { ...g };
    const take = (options: { value: number }[] | undefined, v: number, what: string) => {
      if (!options?.some((o) => o.value === v))
        throw new ProtocolError(`This keyboard has no ${what} ${v}.`);
      return v;
    };
    if (s.sleepTime !== undefined && s.sleepTime !== g.sleepTime)
      next.sleepTime = take(schema.sleepTime, s.sleepTime, 'sleep time');
    if (s.keyResponseTime !== undefined && s.keyResponseTime !== g.keyDelay)
      next.keyDelay = take(schema.keyResponseTime, s.keyResponseTime, 'key response');
    if (s.pollingRateHz !== undefined && s.pollingRateHz !== this.rateOf(g)) {
      const hz = take(schema.pollingRateHz, s.pollingRateHz, 'polling rate');
      if (this.identity?.wireless && g.wirelessReportRate) next.wirelessReportRate = hz;
      else next.reportRate = aa55HzToCode(hz)!;
    }
    await this.writeSettings(g, next, [
      'sleepTime',
      'keyDelay',
      'reportRate',
      'wirelessReportRate',
    ]);
  }

  private async writeSettings(
    before: Aa55GameMode,
    next: Aa55GameMode,
    fields: (keyof Omit<Aa55GameMode, 'raw'>)[],
  ): Promise<void> {
    if (fields.every((f) => before[f] === next[f])) return;
    await this.write(Cmd.SET_GAME_MODE, encodeGameMode(next));
    const back = await this.gameMode();
    if (fields.some((f) => back[f] !== next[f]))
      throw new ReadbackMismatchError('The keyboard did not keep the new settings.');
  }

  // ── Magnetic switches ─────────────────────────────────────────────────────────────────────────

  /** Duck-typed: what the switches accept, for the actuation editor. */
  get travelMm(): KeyTravel | undefined {
    const t = this.board?.travel;
    return t && { full: FULL_SCALE_MM, min: t[0], max: Math.min(t[1], FULL_SCALE_MM), step: 0.02 };
  }
  /** Duck-typed: Rapid Trigger can stay on until the key is fully released. */
  readonly continuousRt = true;

  private async magnetics(): Promise<Aa55MagneticEntry[]> {
    if (!this.hasMagnetism)
      throw new ProtocolError('This AJAZZ keyboard does not report a magnetic RT table.');
    return decodeMagneticAxisRt(
      await this.l().read(Cmd.GET_MAGNETIC_AXIS_RT, MAGNETIC_RT_BYTES, { timeoutMs: 2000 }),
      this.info?.rtPrecision ?? 0,
    );
  }

  private async writeMagnetics(entries: Aa55MagneticEntry[], slots: number[]): Promise<void> {
    const block = encodeMagneticAxisRt(entries, this.info?.rtPrecision ?? 0);
    await this.write(Cmd.SET_MAGNETIC_AXIS_RT, block, 2000);
    const back = await this.l().read(Cmd.GET_MAGNETIC_AXIS_RT, MAGNETIC_RT_BYTES, {
      timeoutMs: 2000,
    });
    const lost = slots.filter((s) => {
      const at = s * 8;
      return block.subarray(at, at + 8).some((v, i) => v !== back[at + i]);
    });
    if (lost.length)
      throw new ReadbackMismatchError(
        `The keyboard did not keep the switch settings of ${lost.length} key(s).`,
        { keys: lost },
      );
  }

  /** Duck-typed Hall-effect actuation reader (`GET_MAGNETIC_AXIS_RT`, cmd 23). */
  async getActuations(): Promise<Aa55Actuation[]> {
    return (await this.magnetics()).map((e) => ({
      actuationPoint: aa55MmToScale255(e.triggerKeyStroke),
      rtDown: aa55MmToScale255(e.pressRT),
      rtUp: aa55MmToScale255(e.releaseRT),
      continuous: rtOn(e) && e.isWholeFast,
    }));
  }

  /** Duck-typed Hall-effect actuation writer (`SET_MAGNETIC_AXIS_RT`, cmd 39) with read-back. */
  async setActuations(changes: Record<number, Aa55Actuation>): Promise<void> {
    const entries = await this.magnetics();
    const range = this.travelMm;
    const scale = range && travelScale(range);
    // A distance the user did not move keeps its exact value: the editor's scale is coarser.
    const mm = (v: number, now: number, min = 0) =>
      aa55MmToScale255(now) === v
        ? now
        : within(
            scale ? scale.mm(scale.toStep(v)) : scale255ToAa55Mm(v),
            min,
            range?.max ?? FULL_SCALE_MM,
          );
    const slots: number[] = [];
    for (const [key, v] of Object.entries(changes)) {
      const slot = Number(key);
      if (!Number.isInteger(slot) || slot < 0 || slot >= MAGNETIC_RT_SLOTS) continue;
      const now = entries[slot]!;
      const next = {
        ...now,
        triggerKeyStroke: mm(v.actuationPoint, now.triggerKeyStroke, range?.min ?? 0.1),
        pressRT: mm(v.rtDown, now.pressRT),
        releaseRT: mm(v.rtUp, now.releaseRT),
      };
      entries[slot] = { ...next, isWholeFast: rtOn(next) ? v.continuous : now.isWholeFast };
      slots.push(slot);
    }
    if (slots.length) await this.writeMagnetics(entries, slots);
  }

  /** Duck-typed: dead zones at the top and bottom of the travel, for the whole keyboard. */
  get deadZoneRangeMm(): { min: number; max: number } | undefined {
    return this.hasMagnetism && this.board?.deadZone && this.settings
      ? { min: 0, max: DEAD_ZONE_MAX_MM }
      : undefined;
  }

  async getGlobalDb(): Promise<{
    globalTouchTravelMm: number;
    pressDeadMm: number;
    releaseDeadMm: number;
  }> {
    if (!this.deadZoneRangeMm) throw new ProtocolError('This keyboard has no dead-zone setting.');
    const g = await this.gameMode();
    if (Math.max(g.topDeadZone, g.bottomDeadZone) > DEAD_ZONE_MAX_MM)
      throw new ProtocolError('This keyboard does not report its dead zones.');
    return { globalTouchTravelMm: 0, pressDeadMm: g.topDeadZone, releaseDeadMm: g.bottomDeadZone };
  }

  async setGlobalDb(db: { pressDeadMm: number; releaseDeadMm: number }): Promise<void> {
    await this.getGlobalDb();
    const g = this.settings!;
    const zone = (v: number) => Math.round(within(v, 0, DEAD_ZONE_MAX_MM) * 100) / 100;
    await this.writeSettings(
      g,
      { ...g, topDeadZone: zone(db.pressDeadMm), bottomDeadZone: zone(db.releaseDeadMm) },
      ['topDeadZone', 'bottomDeadZone'],
    );
  }

  // ── Screen ────────────────────────────────────────────────────────────────────────────────────

  override async getTftInfo(): Promise<TftInfo> {
    if (!this.tftLink || !this.screen)
      throw new UnsupportedFeatureError('tft', 'no FF67 TFT pipe on this device');
    return {
      ...this.screen,
      pixelFormat: 'rgb565le',
      maxFrames: this.info?.tftMaxFrames || 1,
      slots: 1,
      delayUnitMs: 2,
      minDelayMs: 2,
      maxDelayMs: 510,
      chunkBytes: this.tftLink.packetSize - 8,
    };
  }

  override async uploadTftImage(
    frame: TftFrame,
    onProgress?: ProgressCallback,
    opts?: UploadOptions,
  ): Promise<void> {
    return this.uploadTftGif([frame], onProgress, opts);
  }

  override async uploadTftGif(
    frames: TftFrame[],
    onProgress?: ProgressCallback,
    opts: UploadOptions = {},
  ): Promise<void> {
    if (!this.opts.allowExperimental) {
      throw new UnsupportedFeatureError(
        'tft',
        'the online-protocol TFT upload is not hardware-verified; enable experimental mode to try it',
      );
    }
    this.l();
    const info = await this.getTftInfo();
    const used = frames.slice(0, info.maxFrames);
    if (!used.length) throw new TftUploadError('No frames');
    const frameBytes = info.width * info.height * 2;
    if (used.some((f) => f.pixels.length !== frameBytes))
      throw new TftUploadError(`The screen needs ${info.width}×${info.height} pictures.`);
    const pixels = new Uint8Array(used.length * frameBytes);
    used.forEach((f, i) => pixels.set(f.pixels, i * frameBytes));
    if (this.info?.tftColorByteOrder === 1)
      for (let i = 0; i < pixels.length; i += 2)
        [pixels[i], pixels[i + 1]] = [pixels[i + 1]!, pixels[i]!];
    const payload = buildAa55TftPayload(
      used.map((f) => f.delayMs),
      pixels,
    );
    const per = info.chunkBytes;
    const total = Math.ceil(payload.length / per);
    for (let i = 0; i < total; i++) {
      if (opts.signal?.aborted) throw new TftUploadError('Upload cancelled');
      await this.tftLink!.transfer({
        cmd: Cmd.SET_TFT_USER_ANIMATION,
        contentSize: per,
        data: payload.subarray(i * per, (i + 1) * per),
        headerCount: 8,
        customHeader: tftChunkHeader(i, total),
        timeoutMs: 2000,
        responseCmd: Cmd.SET_LED_USER_ANIMATION,
        checkAddr: false,
      });
      onProgress?.({ phase: 'transfer', sent: i + 1, total });
    }
    await this.store.set('tft', { frames: used.length, at: new Date().toISOString() });
    onProgress?.({ phase: 'done', sent: total, total });
  }

  override async getTftStatus(): Promise<TftStatus> {
    const last = await this.store.get<{ frames: number; at: string }>('tft');
    return { activeSlot: null, ...(last ? { lastUpload: last } : {}) };
  }

  override async syncClock(date = new Date()): Promise<void> {
    // setTftDateTime (`rk`): SET_TEMPORARY_COMMAND_DATA, [5A 01 5A yy mm dd hh mm ss weekday].
    const d = Uint8Array.of(
      0x5a,
      1,
      0x5a,
      date.getFullYear() % 100,
      date.getMonth() + 1,
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
      date.getDay(),
    );
    await this.l().transfer({ cmd: Cmd.SET_TEMPORARY_COMMAND_DATA, data: d });
  }
}
