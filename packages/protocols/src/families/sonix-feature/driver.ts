import {
  BaseKeyboardDriver,
  Evidence,
  ProtocolError,
  SafetyBlockedError,
  ScopedStateStore,
  TftUploadError,
  UnsupportedFeatureError,
  formatBcd,
  toHex,
} from '@openkey/core';
import type { FeatureId, KeyActionKind } from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyboardLayout,
  KeymapState,
  LayerId,
  Macro,
  MacroLimits,
  PacketLog,
  PerKeyRgb,
  ProgressCallback,
  RgbConfig,
  Rgb,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TftFrame,
  TftInfo,
  TftStatus,
  TransportMode,
  UploadOptions,
} from '@openkey/core';
import { LoggingTransport, findInterface } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { getLayout, sonixBoard } from '@openkey/devices';
import type { DriverOptions } from '../../registry.js';
import {
  CONTROL_USAGE_PAGE,
  CUSTOM_EFFECT,
  Cmd,
  DATA_CHUNK_SIZE,
  DATA_USAGE_PAGE,
  MACRO_SLOTS,
  PRO_ANIMATION_SUB,
  PRO_STILL_SUB,
  TABLE_PACKETS,
  TFT_DELAY_UNIT_MS,
  REPORT_ID,
} from './constants.js';
import { encodeKeymapTable } from './codecs/keymap.js';
import {
  ENDORFY_DIRECTION_CODES,
  customModePacket,
  customModePacketWithLevels,
  decodePerKeyTable,
  effectCatalog,
  endorfyEffectCatalog,
  encodeLightingData,
  encodePerKeyTable,
  encodeRealtimeTable,
} from './codecs/lighting.js';
import { MACRO_LIMITS, encodeMacroStorage } from './codecs/macros.js';
import {
  DEFAULT_SETTINGS,
  ENDORFY_DEFAULT_SETTINGS,
  ENDORFY_SETTINGS_SCHEMA,
  SETTINGS_ENABLE,
  SETTINGS_SCHEMA,
  SETTINGS_SUB,
  encodeEndorfySettings,
  encodeSettingsData,
} from './codecs/settings.js';
import { encodeTimeData } from './codecs/time.js';
import { planTftUpload, proStillChunks, tftChunks } from './codecs/tft.js';
import { commandPacketU16 } from './frame.js';
import { SonixFeatureSession } from './session.js';
import type { CommandGroup, SonixFeatureVariant } from './variants.js';
import { SCREEN_CHOICES, isKnown, modelChoices, resolveVariant } from './variants.js';
import { sonixFeatureCapabilities } from './capabilities.js';

export const SONIX_FEATURE_PROTOCOL_ID = 'sonix-feature';

/** Report ID of the first report of the given kind in the interface's collections (0 if none declared). */
export function descriptorReportId(
  iface: HidInterfaceInfo,
  kind: 'featureReports' | 'outputReports',
): number {
  for (const c of iface.collections) {
    const r = c[kind][0];
    if (r) return r.reportId;
  }
  return REPORT_ID;
}

/** Boards whose commands go to the keyboard interface itself, by their exact USB identity. */
export const usesKeyboardInterface = (group: HidDeviceGroup): boolean => {
  const { vendorId, productId, productName } = group.identity;
  return !!sonixBoard(vendorId, productId, productName)?.endorfy;
};

/** The interface that takes the commands, whatever report sizes this platform can tell. */
export const controlInterface = (group: HidDeviceGroup): HidInterfaceInfo | undefined =>
  findInterface(
    group,
    usesKeyboardInterface(group)
      ? (c) => c.usagePage === 0x01 && c.usage === 0x06
      : (c) => c.usagePage === CONTROL_USAGE_PAGE,
  );

const MIRROR = {
  keymap: (layer: LayerId) => `keymap/${layer}`,
  rgb: 'rgb',
  perKey: 'perKeyRgb',
  macros: 'macros',
  settings: 'settings',
  tft: 'tft',
  /** Screen size chosen for an unrecognised model (not a device setting). */
  geometry: 'tftGeometry',
  /** Model named by the owner of a keyboard with a generic USB name (not a device setting). */
  model: 'model',
} as const;

/** Local storage of one physical identity: what OpenKey wrote last, and the choices made for it. */
function identityStore(group: HidDeviceGroup, opts: DriverOptions): StateStore {
  const id = group.identity;
  return new ScopedStateStore(
    opts.store,
    `${SONIX_FEATURE_PROTOCOL_ID}:${id.vendorId}:${id.productId}:${id.productName}:${id.serialNumber ?? ''}`,
  );
}

/** The variant to drive, taking the model the owner named earlier into account. Sends nothing. */
export async function storedVariant(
  group: HidDeviceGroup,
  opts: DriverOptions,
): Promise<SonixFeatureVariant> {
  const chosen = await identityStore(group, opts).get<string>(MIRROR.model);
  return resolveVariant(group.identity, chosen);
}

export class SonixFeatureDriver extends BaseKeyboardDriver {
  readonly protocolId = SONIX_FEATURE_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: SonixFeatureSession | null = null;
  private transports: HidTransport[] = [];
  private readonly identity: StateStore;
  private store!: StateStore;
  private readonly log: PacketLog;
  private layout!: KeyboardLayout;
  private catalog!: EffectCatalog;

  constructor(
    private readonly group: HidDeviceGroup,
    public variant: SonixFeatureVariant,
    private readonly opts: DriverOptions,
  ) {
    super();
    this.transport = group.transportHint;
    this.identity = identityStore(group, opts);
    this.log = opts.log;
    this.use(variant);
  }

  /** Switches the model tables. Nothing is sent; each chosen model keeps its own mirrors. */
  private use(variant: SonixFeatureVariant): void {
    this.variant = variant;
    this.store = variant.chosen
      ? new ScopedStateStore(this.identity, variant.profile.id)
      : this.identity;
    this.layout = getLayout(variant.profile.layout);
    const rgb = variant.profile.rgb;
    const levels = [rgb?.brightnessMax ?? 5, rgb?.speedMax ?? 5] as const;
    this.catalog = {
      ...(variant.limits?.endorfy
        ? endorfyEffectCatalog(...levels, variant.id)
        : effectCatalog(...levels)),
      ...(variant.limits?.whiteCapsLock ? { capsLockTurnsWhite: true } : {}),
    };
  }

  /** The owner names the model of a keyboard that only reports a generic USB name. */
  async chooseModel(id: string | null): Promise<void> {
    if (this.variant.known)
      throw new UnsupportedFeatureError('deviceInfo', 'this keyboard reports its model');
    if (id !== null && !modelChoices(this.group.identity).some((m) => m.id === id))
      throw new UnsupportedFeatureError('deviceInfo', `unknown model ${id}`);
    if (id === null) await this.identity.delete(MIRROR.model);
    else await this.identity.set(MIRROR.model, id);
    this.use(resolveVariant(this.group.identity, id));
  }

  async connect(): Promise<void> {
    if (this.session) return;
    if (this.transport === 'bluetooth') {
      throw new UnsupportedFeatureError(
        'configuration',
        'the firmware does not accept configuration over Bluetooth; connect by USB cable',
      );
    }
    const ctrlIface = controlInterface(this.group);
    if (!ctrlIface)
      throw new UnsupportedFeatureError('configuration', 'control interface not present');
    const dataIface = findInterface(this.group, (c) => c.usagePage === DATA_USAGE_PAGE);
    const control = new LoggingTransport(await this.group.openInterface(ctrlIface), this.log);
    this.transports.push(control);
    let data: HidTransport | null = null;
    if (dataIface) {
      data = new LoggingTransport(await this.group.openInterface(dataIface), this.log);
      this.transports.push(data);
    }
    this.session = new SonixFeatureSession(control, data, {
      featureReportId: descriptorReportId(ctrlIface, 'featureReports'),
      dataReportId: dataIface ? descriptorReportId(dataIface, 'outputReports') : REPORT_ID,
      ...(this.opts.cmdDelayMs !== undefined ? { cmdDelayMs: this.opts.cmdDelayMs } : {}),
      ...(this.opts.sleep ? { sleep: this.opts.sleep } : {}),
    });
  }

  async disconnect(): Promise<void> {
    const ts = this.transports.splice(0);
    this.session = null;
    for (const t of ts) await t.close().catch(() => undefined);
  }

  private s(): SonixFeatureSession {
    if (!this.session) throw new SafetyBlockedError('Not connected');
    return this.session;
  }

  /** Never lifted by the experimental opt-in: these commands were not seen on this model. */
  private requireCaptured(group: CommandGroup, what: string): void {
    if (!isKnown(this.variant.limits, group))
      throw new SafetyBlockedError(
        `${what} is blocked on the ${this.variant.profile.model}: nobody has published this command for it.`,
      );
  }

  /** Never lifted either: the vendor program of this model has no such command. */
  private requireOffered(feature: FeatureId): void {
    if (this.variant.limits?.missing?.includes(feature))
      throw new UnsupportedFeatureError(feature, `the ${this.variant.profile.model} has none`);
  }

  private requireKnownVariant(what: string): void {
    if (!this.variant.known && !this.opts.allowExperimental) {
      throw new SafetyBlockedError(
        `${what} is disabled for unrecognised product "${this.group.identity.productName}". The protocol matches, but key positions and limits are not verified for this model. Enable experimental mode to proceed.`,
      );
    }
  }

  /** Slot encodings of FUN_00418070 (codecs/keymap.ts encodeSlot). */
  override getKeyActionKinds(): readonly KeyActionKind[] {
    return ['default', 'disabled', 'keyboard', 'consumer', 'mouse', 'macro', 'special'];
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  getCapabilities(): Capabilities {
    return sonixFeatureCapabilities(this.variant, this.transport, this.group.identity.productId);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const id = this.group.identity;
    const p = this.variant.profile;
    const fw = id.release !== undefined ? formatBcd(id.release) : null;
    return {
      model:
        this.variant.known || this.variant.chosen
          ? p.model
          : `Unrecognised AK820-family keyboard "${id.productName}"`,
      profileId: p.id,
      ...(this.variant.known
        ? {}
        : { modelChoices: modelChoices(id), chosenModel: this.variant.chosen ? p.id : null }),
      identity: id,
      firmware: {
        version: fw,
        source: fw ? 'USB bcdDevice' : 'not exposed by this platform (WebHID hides bcdDevice)',
        confidence: fw ? Evidence.INFERRED : Evidence.HYPOTHESIS,
      },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name: 'AJAZZ Windows-driver feature-report protocol',
        revision: 'DeviceDriver 1.0.0.5 command set',
      },
      battery: null,
      fields: [
        {
          key: 'productString',
          label: 'USB product string',
          value: id.productName,
          confidence: Evidence.VERIFIED,
          source: 'USB descriptor',
        },
        {
          key: 'manufacturer',
          label: 'Manufacturer',
          value: id.manufacturer ?? null,
          confidence: Evidence.VERIFIED,
          source: 'USB descriptor',
        },
        {
          key: 'tft',
          label: 'TFT',
          value: p.tft
            ? `${p.tft.width}×${p.tft.height} RGB565, ≤${p.tft.maxFrames} frames`
            : 'none',
          confidence: Evidence.OBSERVED,
          source: 'official driver layout <screen>',
        },
        {
          key: 'layout',
          label: 'Layout',
          value: this.layout.name,
          confidence: Evidence.OBSERVED,
          source: 'official driver key table',
        },
        ...(!isKnown(this.variant.limits, 'macros')
          ? []
          : [
              {
                key: 'macroSlots',
                label: 'Macro slots',
                value: MACRO_SLOTS,
                confidence: Evidence.OBSERVED,
                source: 'FUN_0042d6f0',
              },
            ]),
        {
          key: 'battery',
          label: 'Battery',
          value: 'not readable over this protocol',
          confidence: Evidence.INFERRED,
          source: 'no battery query in official wired driver',
        },
      ],
    };
  }

  // ---------------------------------------------------------------- keymap

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const m = await this.store.get<KeymapState>(MIRROR.keymap(layer));
    return m ?? { layer, slots: {}, provenance: 'assumed-default' };
  }

  override async setKeymap(state: KeymapState): Promise<void> {
    this.requireCaptured('keymap', 'Keymap writing');
    if (state.layer === 'fn') this.requireOffered('fnLayer');
    this.requireKnownVariant('Keymap writing');
    const table = encodeKeymapTable(state);
    const cmd = state.layer === 'fn' ? Cmd.KEYMAP_FN : Cmd.KEYMAP_BASE;
    const s = this.s();
    await s.transaction(async () => {
      await s.command(Cmd.START);
      await s.command(cmd, { arg8: TABLE_PACKETS });
      await s.sendTable(table);
      await s.command(Cmd.SAVE);
      await s.command(Cmd.FINISH);
    });
    await this.store.set(MIRROR.keymap(state.layer), {
      ...state,
      provenance: 'mirror',
      updatedAt: new Date().toISOString(),
    });
  }

  // ---------------------------------------------------------------- lighting

  override getRgbEffects(): EffectCatalog {
    return this.catalog;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const m = await this.store.get<RgbConfig>(MIRROR.rgb);
    if (m) return m;
    const d = this.variant.profile.rgb;
    return {
      effect: d?.defaultEffect ?? 1,
      color: { r: 255, g: 255, b: 255 },
      colorful: false,
      brightness: d?.brightnessMax ?? 5,
      speed: 3,
      direction: 'right',
    };
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    const directions = this.variant.limits?.endorfy ? ENDORFY_DIRECTION_CODES : undefined;
    const data = encodeLightingData(config, this.catalog, directions);
    const s = this.s();
    await s.transaction(async () => {
      await s.command(Cmd.START);
      await s.command(Cmd.LIGHT_MODE, { arg8: 1 });
      await s.sendPacket(data, false);
      await s.command(Cmd.SAVE);
      await s.command(Cmd.FINISH, {}, { handshake: !!this.variant.limits?.endorfy });
    });
    await this.store.set(MIRROR.rgb, config);
  }

  /** LED indices of this model, in the vendor driver's order. */
  private lights(): number[] {
    return this.layout.keys.map((k) => k.light).filter((n): n is number => n !== null);
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    this.requireCaptured('perKey', 'Per-key lighting');
    // The V4 answers this read with the colours it is showing now (dimmed by its brightness), so
    // the table OpenKey wrote is the better answer when there is one.
    if (this.variant.limits?.exact) {
      const last = await this.store.get<PerKeyRgb>(MIRROR.perKey);
      if (last) return last;
    }
    const s = this.s();
    const table = await s.transaction(async () => {
      const t = await s.readTable(Cmd.READ_PER_KEY_RGB, TABLE_PACKETS);
      // FUN_0042aee0 follows the read with SAVE; reproduced exactly. The V4 capture has no SAVE.
      if (!this.variant.limits?.exact) await s.command(Cmd.SAVE);
      return t;
    });
    return decodePerKeyTable(table, this.lights());
  }

  /** The V4 table lists every LED it has (black when unpainted) and leaves unused entries zero. */
  private everyLight(colors: PerKeyRgb): PerKeyRgb {
    const lights = this.lights();
    const unknown = Object.keys(colors).filter((n) => !lights.includes(Number(n)));
    if (unknown.length)
      throw new ProtocolError(`This keyboard has no LED ${unknown.slice(0, 5).join(', ')}`);
    return Object.fromEntries(lights.map((n) => [n, colors[n] ?? { r: 0, g: 0, b: 0 }]));
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    this.requireCaptured('perKey', 'Per-key lighting');
    const { exact, endorfy } = this.variant.limits ?? {};
    const table = encodePerKeyTable(exact ? this.everyLight(colors) : colors);
    const levels = this.variant.limits?.customLevels;
    const prev = await this.getRgbConfig();
    const mode = exact
      ? customModePacketWithLevels(CUSTOM_EFFECT, this.catalog.brightness.max)
      : levels
        ? customModePacketWithLevels(CUSTOM_EFFECT, levels, levels)
        : endorfy
          ? customModePacketWithLevels(CUSTOM_EFFECT, prev.brightness)
          : customModePacket(CUSTOM_EFFECT);
    const s = this.s();
    await s.transaction(async () => {
      // FUN_0044b900: switch the effect to the per-key table (0x80) first.
      await s.command(Cmd.START);
      await s.command(Cmd.LIGHT_MODE, { arg8: 1 });
      await s.sendPacket(mode, false);
      await s.command(Cmd.SAVE);
      await s.command(Cmd.FINISH, {}, { handshake: !!endorfy });
      // FUN_0044ba10: per-key table.
      await s.command(Cmd.START);
      await s.command(Cmd.PER_KEY_RGB, { arg8: TABLE_PACKETS });
      await s.sendTable(table);
      await s.command(Cmd.SAVE);
      await s.command(Cmd.FINISH, {}, { handshake: !exact });
    });
    await this.store.set(MIRROR.perKey, colors);
    await this.store.set(MIRROR.rgb, { ...prev, effect: CUSTOM_EFFECT });
  }

  /** Live colours without persisting (FUN_004329e0). */
  async streamRealtime(colors: [number, Rgb][]): Promise<void> {
    this.requireCaptured('perKey', 'Live lighting');
    this.requireOffered('realtimeRgb');
    let frame = colors;
    const exact = !!this.variant.limits?.exact;
    if (exact) {
      // The V4 vendor software always lists all LEDs in its own order, black ones included.
      const all = this.everyLight(Object.fromEntries(colors));
      frame = this.lights().map((n) => [n, all[n]!]);
    }
    const s = this.s();
    await s.transaction(async () => {
      await s.command(Cmd.REALTIME_RGB, { arg8: 8 }, { requireAck: exact });
      await s.sendTable(encodeRealtimeTable(frame));
      await s.command(Cmd.SAVE, {}, { requireAck: exact });
    });
  }

  // ---------------------------------------------------------------- macros

  override getMacroLimits(): MacroLimits {
    return MACRO_LIMITS;
  }

  override async getMacros(): Promise<Macro[]> {
    return (await this.store.get<Macro[]>(MIRROR.macros)) ?? [];
  }

  override async setMacros(macros: Macro[]): Promise<void> {
    this.requireCaptured('macros', 'Macro writing');
    const { image, packets } = encodeMacroStorage(macros);
    const s = this.s();
    await s.transaction(async () => {
      await s.command(Cmd.MACRO_BEGIN);
      await s.command(Cmd.MACRO_DATA, { arg8: packets });
      await s.delay(30);
      await s.sendTable(image);
      await s.delay(30);
      await s.command(Cmd.SAVE);
    });
    await this.store.set(MIRROR.macros, macros);
  }

  // ---------------------------------------------------------------- TFT

  override async getTftInfo(): Promise<TftInfo> {
    if (!isKnown(this.variant.limits, 'screen'))
      throw new UnsupportedFeatureError(
        'tft',
        'the screen upload of this model has not been captured',
      );
    const t = this.variant.profile.tft;
    if (!t || this.transport !== 'usb')
      throw new UnsupportedFeatureError(
        'tft',
        t ? 'the screen can only be updated over USB' : 'this model has no screen',
      );
    const base: TftInfo = {
      width: t.width,
      height: t.height,
      pixelFormat: 'rgb565le',
      maxFrames: t.maxFrames ?? 1,
      slots: t.slots,
      delayUnitMs: TFT_DELAY_UNIT_MS,
      minDelayMs: t.minDelayMs ?? TFT_DELAY_UNIT_MS,
      maxDelayMs: 255 * TFT_DELAY_UNIT_MS,
      chunkBytes: DATA_CHUNK_SIZE,
    };
    if (this.variant.known) return base;
    // An unrecognised board of this family: its screen size is the user's choice, never assumed.
    const id = await this.store.get<string>(MIRROR.geometry);
    const chosen = SCREEN_CHOICES.find((g) => g.id === id);
    const choices = SCREEN_CHOICES.map((g) => ({ ...g }));
    return chosen
      ? {
          ...base,
          width: chosen.width,
          height: chosen.height,
          maxFrames: chosen.maxFrames,
          geometryChoices: choices,
          geometryId: chosen.id,
        }
      : { ...base, geometryChoices: choices };
  }

  override async setTftGeometry(id: string): Promise<void> {
    this.requireCaptured('screen', 'Screen setup');
    if (this.variant.known)
      throw new UnsupportedFeatureError('tft', 'this model’s screen size is known');
    if (!SCREEN_CHOICES.some((g) => g.id === id))
      throw new TftUploadError(`Unknown screen size ${id}`);
    await this.store.set(MIRROR.geometry, id);
  }

  override async uploadTftImage(
    frame: TftFrame,
    onProgress?: ProgressCallback,
    opts?: UploadOptions,
  ): Promise<void> {
    return this.uploadTftGif([{ ...frame, delayMs: frame.delayMs || 0 }], onProgress, opts);
  }

  override async uploadTftGif(
    frames: TftFrame[],
    onProgress?: ProgressCallback,
    opts: UploadOptions = {},
  ): Promise<void> {
    this.requireCaptured('screen', 'Screen upload');
    const slot = opts.slot ?? 1;
    const info = await this.getTftInfo();
    if (info.geometryChoices && !info.geometryId)
      throw new SafetyBlockedError(
        'Choose this keyboard’s screen size first: OpenKey does not recognise the model, and the wrong size garbles the picture or overwrites the keyboard’s own screens.',
      );
    if (slot < 1 || slot > info.slots)
      throw new TftUploadError(`Slot ${slot} outside 1..${info.slots}`);
    const plan = planTftUpload(frames, info.width, info.height, info.maxFrames);
    const s = this.s();
    const aborted = () => {
      if (opts.signal?.aborted)
        throw new TftUploadError(
          'Upload cancelled; nothing was committed, the previous animation stays.',
        );
    };
    aborted();
    const pro = this.variant.profile.tft?.framing === 'pro';
    if (pro && plan.frames === 1) {
      await this.uploadProStill(frames[0]!, info, onProgress, aborted);
      return;
    }
    onProgress?.({ phase: 'prepare', sent: 0, total: plan.chunks });
    await s.transaction(async () => {
      await s.command(Cmd.START);
      const { ack, response } = await s.sendPacket(
        commandPacketU16(Cmd.IMAGE, pro ? PRO_ANIMATION_SUB : slot, plan.chunks),
        true,
      );
      if (ack && !ack.ok)
        throw new TftUploadError('Keyboard rejected the image header', {
          response: response ? toHex(response) : '',
        });
      let i = 0;
      for (const chunk of tftChunks(frames, plan)) {
        aborted();
        await s.sendDataChunk(chunk);
        onProgress?.({ phase: 'transfer', sent: ++i, total: plan.chunks });
      }
      aborted();
      onProgress?.({ phase: 'commit', sent: plan.chunks, total: plan.chunks });
      await s.command(Cmd.SAVE);
    });
    await this.store.set(MIRROR.tft, { frames: plan.frames, at: new Date().toISOString() });
    onProgress?.({ phase: 'done', sent: plan.chunks, total: plan.chunks });
  }

  /** AK820 Pro still image: START (enable 1), IMAGE 02, raw frame chunks, FINISH (enable 1). */
  private async uploadProStill(
    frame: TftFrame,
    info: TftInfo,
    onProgress: ProgressCallback | undefined,
    aborted: () => void,
  ): Promise<void> {
    const s = this.s();
    const chunks = proStillChunks(frame, info.width, info.height);
    onProgress?.({ phase: 'prepare', sent: 0, total: chunks.length });
    await s.transaction(async () => {
      await s.command(Cmd.START, { arg8: 1 });
      const { ack, response } = await s.sendPacket(
        commandPacketU16(Cmd.IMAGE, PRO_STILL_SUB, chunks.length),
        true,
      );
      if (ack && !ack.ok)
        throw new TftUploadError('Keyboard rejected the image header', {
          response: response ? toHex(response) : '',
        });
      let i = 0;
      for (const chunk of chunks) {
        aborted();
        await s.sendDataChunk(chunk);
        onProgress?.({ phase: 'transfer', sent: ++i, total: chunks.length });
      }
      aborted();
      onProgress?.({ phase: 'commit', sent: chunks.length, total: chunks.length });
      await s.command(Cmd.FINISH, { arg8: 1 });
    });
    await this.store.set(MIRROR.tft, { frames: 1, at: new Date().toISOString() });
    onProgress?.({ phase: 'done', sent: chunks.length, total: chunks.length });
  }

  override async getTftStatus(): Promise<TftStatus> {
    const last = await this.store.get<{ frames: number; at: string }>(MIRROR.tft);
    return { activeSlot: last ? 1 : null, ...(last ? { lastUpload: last } : {}) };
  }

  override async syncClock(date: Date = new Date()): Promise<void> {
    this.requireCaptured('clock', 'Setting the clock');
    const s = this.s();
    await s.transaction(async () => {
      await s.command(Cmd.START);
      await s.command(Cmd.TIME, { arg8: 1 });
      await s.sendPacket(encodeTimeData(date, 1), true);
      await s.command(Cmd.SAVE);
    });
  }

  // ---------------------------------------------------------------- settings

  override getSettingsSchema(): SettingsSchema {
    return this.variant.limits?.endorfy ? ENDORFY_SETTINGS_SCHEMA : SETTINGS_SCHEMA;
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    return (
      (await this.store.get<SystemSettings>(MIRROR.settings)) ??
      (this.variant.limits?.endorfy
        ? ENDORFY_DEFAULT_SETTINGS
        : { ...DEFAULT_SETTINGS, ...this.variant.limits?.settings })
    );
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    this.requireCaptured('settings', 'Changing keyboard settings');
    const merged = { ...(await this.getSystemSettings()), ...settings };
    const { endorfy, lockFlag } = this.variant.limits ?? {};
    const data = endorfy ? encodeEndorfySettings(merged) : encodeSettingsData(merged, lockFlag);
    const s = this.s();
    await s.transaction(async () => {
      await s.command(Cmd.START);
      await s.command(Cmd.SETTINGS, { sub: SETTINGS_SUB, arg8: SETTINGS_ENABLE });
      await s.sendPacket(data, !!endorfy);
      await s.command(Cmd.SAVE);
    });
    await this.store.set(MIRROR.settings, merged);
  }

  override async restoreDefaults(
    scope: 'keymap' | 'fnLayer' | 'macros' | 'lighting',
  ): Promise<void> {
    this.requireCaptured('keymap', 'Restoring defaults');
    if (scope === 'fnLayer') this.requireOffered('fnLayer');
    switch (scope) {
      case 'keymap':
        return this.setKeymap({ layer: 'base', slots: {}, provenance: 'mirror' });
      case 'fnLayer':
        return this.setKeymap({ layer: 'fn', slots: {}, provenance: 'mirror' });
      case 'macros':
        return this.setMacros([]);
      case 'lighting': {
        const d = this.variant.profile.rgb;
        return this.setRgbConfig({
          effect: d?.defaultEffect ?? 1,
          color: { r: 255, g: 255, b: 255 },
          colorful: true,
          brightness: d?.brightnessMax ?? 5,
          speed: 3,
          direction: 'right',
        });
      }
    }
  }
}
