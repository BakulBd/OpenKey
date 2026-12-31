import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  UnsupportedFeatureError,
  configurable,
  emptyCapabilities,
  feature,
  sleep as realSleep,
  toHex,
  validateMacro,
  encodes,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyAction,
  KeyActionKind,
  KeyShape,
  KeyboardLayout,
  KeymapState,
  LayerId,
  Macro,
  MacroLimits,
  PerKeyRgb,
  RgbConfig,
  SettingsSchema,
  StateStore,
  SystemSettings,
  TransportMode,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { BY_TECH_PROTOCOL_ID, Cmd, SINOWEALTH_VID, screenParams } from './constants.js';
import { aulaLayout, fittingTables, recogniseTable, tableShape } from './aula.js';
import { hivePicture } from './hive.js';
import type { AulaTable } from './aula.js';
import { MACRO_LIMITS, MacroCmd, encodeMacros, macroStoreDiff } from './macros.js';
import {
  AULA_DEBOUNCE,
  AULA_SELF_DEFINE,
  AULA_SLEEP,
  AULA_WIRELESS_CUSTOM,
  LEARNED_BRIGHTNESS_MAX,
  SELF_DEFINE,
  effectCatalog,
  identityHex,
} from './models.js';
import {
  PALETTE_BYTES,
  PaletteCmd,
  isValidPalette,
  paletteColor,
  withPaletteColor,
} from './palette.js';
import {
  COLOR_BYTES,
  MARKED_MATRIX_BYTES,
  MATRIX_BYTES,
  MATRIX_LAYERS,
  MatrixCmd,
  SPECIAL_ACTIONS,
  decodeAction,
  decodeMacroKey,
  encodeAction,
  encodeMacroKey,
  factoryCodes,
  hasMatrixMarker,
  isFnCode,
  matrixParameter,
  patchColors,
  patchMatrix,
  readColors,
  readMatrix,
  writeMatrix,
} from './matrix.js';
import type { ByTechModel } from './models.js';
import {
  COLOR_CYCLE,
  FIRMWARE_COLORS,
  assertValidPage,
  diffPages,
  isValidPage,
  nearestFirmwareColor,
  patchPage,
  readSlot,
} from './page.js';
import { BY_TECH_LAYOUT } from './page.js';
import type { PageLayout } from './page.js';
import { ByTechSession } from './session.js';
import type { ByTechSessionOptions } from './session.js';
import { rkByTechLayout, rkFactory } from './rkkeys.js';
import type { RkByTechKeys } from './rkkeys.js';
import { rkWebFactory, rkWebLayout } from './rkweb.js';
import type { RkWebBoard } from './rkweb.js';

/** Where a settings-page layout confirmed by the owner's own key presses is kept (per model code). */
export const learnedLayoutKey = (identity: Uint8Array): string =>
  `by-tech/layout/${identityHex(identity).replace(/ /g, '')}`;

export interface LearnedLayout extends PageLayout {
  /** ISO date of the confirmation; the evidence is the owner's key press observed by a read. */
  confirmedAt: string;
}

/** The vendor's driver waits this long after a settings write before it sends the key colours. */
const REPAINT_MS = 400;
/** Time the keyboard needs to store keys, colours or macros before they read back. */
const STORE_MS = 400;

export interface ByTechDriverOptions extends ByTechSessionOptions {
  /** RK's key table for the model, when it has one (`ByTechModel.rkKeys`). */
  rkKeys?: RkByTechKeys | null;
  /** Key tables the board may have (`ByTechModel.aulaTables`); the keyboard's own keys decide. */
  aula?: readonly AulaTable[] | null;
  /** The board's entry in RK's web driver, when it has one (factory tables of every layer). */
  rkWeb?: RkWebBoard | null;
  store: StateStore;
  open: (iface: HidInterfaceInfo) => Promise<HidTransport>;
}

const READ_ONLY_NOTE =
  'OpenKey only reads this model: a real one did not keep a change and had to be unplugged.';

/**
 * Driver for the BY Tech OEM protocol. Lighting and sleep are read from the keyboard's own settings
 * page and written back with only the changed bytes patched; every write is followed by a read-back.
 * Models whose page layout is unknown are read-only until the owner confirms the layout by pressing
 * the keyboard's own lighting shortcuts (see `learnLayout`).
 */
export class ByTechDriver extends BaseKeyboardDriver {
  readonly protocolId = BY_TECH_PROTOCOL_ID;
  readonly transport: TransportMode;
  private session: ByTechSession | null = null;
  private learned: LearnedLayout | null = null;
  /** The key table that fits this keyboard, once it has been read (AULA and AJAZZ boards). */
  private aula: AulaTable | null = null;
  /** Every table that fits: more than one when the keyboard cannot tell its own shape. */
  private shapes: readonly AulaTable[] = [];
  private palette = false;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly reportId: number,
    readonly identity: Uint8Array,
    readonly model: ByTechModel | null,
    private readonly opts: ByTechDriverOptions,
  ) {
    super();
    this.transport = group.transportHint;
  }

  async connect(): Promise<void> {
    const t = await this.opts.open(this.iface);
    this.session = new ByTechSession(t, this.reportId, this.opts);
    this.session.readOnly = !!this.model?.readOnly;
    if (!this.model?.pageLayout)
      this.learned =
        (await this.opts.store.get<LearnedLayout>(learnedLayoutKey(this.identity))) ?? null;
    if (this.fw24 && this.transport === 'usb') {
      const codes = await this.readCodes(0).catch(() => null);
      this.shapes = codes ? fittingTables(this.opts.aula ?? [], codes) : [];
      const chosen = await this.opts.store.get<string>(this.shapeKey());
      this.aula = this.shapes.find((t) => t.id === chosen) ?? this.shapes[0] ?? null;
      this.palette = !!(await this.readPalette().catch(() => null));
      this.cachedLayout = null;
    } else if (this.tryTables) {
      const codes = await this.readCodes(0).catch(() => null);
      this.aula = codes ? await recogniseTable(codes) : null;
      this.cachedLayout = codes && !this.aula && !this.model ? hivePicture(codes) : null;
    }
  }

  private shapeKey(): string {
    return `by-tech/shape/${identityHex(this.identity).replace(/ /g, '')}`;
  }

  getKeyShapes(): readonly KeyShape[] {
    const shapes = this.shapes.map((t) => ({ id: t.id, shape: tableShape(t) }));
    return new Set(shapes.map((s) => s.shape)).size > 1 ? shapes : [];
  }

  get keyShape(): string | undefined {
    return this.aula?.id;
  }

  /** Remembers the shape the owner named; nothing is sent. */
  async setKeyShape(id: string): Promise<void> {
    const table = this.shapes.find((t) => t.id === id);
    if (!table) throw new ProtocolError('This keyboard does not have that shape.');
    this.aula = table;
    this.cachedLayout = null;
    await this.opts.store.set(this.shapeKey(), id);
  }

  private get tryTables(): boolean {
    const { vendorId, productId } = this.group.identity;
    return (
      this.transport === 'usb' &&
      vendorId === SINOWEALTH_VID &&
      productId === 0x010c &&
      this.reportId === 6 &&
      this.identity.length === 6 &&
      !this.model?.aulaTables &&
      !this.model?.matrix
    );
  }

  private get inferredTable(): boolean {
    return !!this.aula && !this.model?.aulaTables;
  }

  /** AULA and AJAZZ boards: marked key blocks, seven stored colours per effect, macros. */
  private get fw24(): boolean {
    return this.model?.effects === 'aula-fw24';
  }

  private get selfDefine(): number {
    return this.fw24 ? AULA_SELF_DEFINE : SELF_DEFINE;
  }

  private async pause(ms: number): Promise<void> {
    if (this.opts.delayMs !== 0) await (this.opts.sleep ?? realSleep)(ms);
  }

  private async readPalette(): Promise<Uint8Array | null> {
    const p = await this.s().read(PaletteCmd.GET, 0, PALETTE_BYTES);
    return isValidPalette(p) ? p : null;
  }

  async disconnect(): Promise<void> {
    const s = this.session;
    this.session = null;
    await s?.transport.close().catch(() => undefined);
  }

  private s(): ByTechSession {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  /** The page layout in force: the model's documented one, or the one the owner confirmed. */
  get layout(): PageLayout | null {
    return this.model?.pageLayout ?? this.learned;
  }

  /** True when the layout comes from the owner's confirmation rather than the model table. */
  get layoutLearned(): boolean {
    return !this.model?.pageLayout && !!this.learned;
  }

  get displayName(): string {
    return this.model
      ? `${this.model.brand} ${this.model.model}`
      : this.group.identity.productName || 'BY Tech keyboard';
  }

  private cachedLayout: KeyboardLayout | null = null;

  getLayout(): KeyboardLayout {
    this.cachedLayout ??= this.buildLayout();
    return this.cachedLayout;
  }

  private buildLayout(): KeyboardLayout {
    const id = `by-tech-${this.group.identity.productId.toString(16).padStart(4, '0')}`;
    if (this.model?.layoutId === 'rk-web' && this.opts.rkWeb)
      return rkWebLayout(id, this.displayName, this.opts.rkWeb);
    if (this.model?.layoutId === 'rk-keys' && this.opts.rkKeys)
      return rkByTechLayout(id, this.displayName, this.opts.rkKeys);
    const table = this.aula ?? this.opts.aula?.[0];
    if (table) return aulaLayout(id, this.displayName, table);
    const fixed = this.model?.layoutId;
    return getLayout(fixed && !/^(rk-web|rk-keys|aula-keys)$/.test(fixed) ? fixed : 'ak820-pro');
  }

  /** Key maps and per-key colours: a matrix-indexed layout, over the cable. */
  private get matrix(): boolean {
    if (this.model?.layoutId === 'rk-web' && !this.opts.rkWeb) return false;
    if (this.model?.layoutId === 'rk-keys' && !this.opts.rkKeys) return false;
    return (!!this.model?.matrix || !!this.aula) && this.transport === 'usb';
  }

  /** Factory codes of a layer: RK's own tables when known, else the layout's base-layer usages. */
  private factory(layer: number): Map<number, number> {
    if (this.opts.rkWeb) return rkWebFactory(this.opts.rkWeb, layer);
    if (this.opts.rkKeys) return rkFactory(this.opts.rkKeys, layer);
    if (this.aula) return rkFactory(this.aula.keys, layer);
    return layer === 0 ? factoryCodes(this.getLayout()) : new Map();
  }

  private requireMatrix(): void {
    if (!this.matrix)
      throw new ProtocolError('Key maps and per-key colours are not available for this keyboard.');
  }

  private layerIndex(layer: LayerId): number {
    const i = (MATRIX_LAYERS as Record<string, number>)[layer];
    if (i === undefined) throw new ProtocolError(`Layer ${layer} does not exist on this keyboard.`);
    return i;
  }

  /** A layer's key block as the keyboard holds it. */
  private async readBlock(layer: number): Promise<Uint8Array> {
    const marked = this.fw24 || this.tryTables;
    const size = marked ? MARKED_MATRIX_BYTES : MATRIX_BYTES;
    const raw = await this.s().read(MatrixCmd.GET_KEY_MATRIX, matrixParameter(layer), size);
    if (marked && !hasMatrixMarker(raw))
      throw new ProtocolError('The key table read from the keyboard has no 5A A5 end marker.');
    return raw;
  }

  private async readCodes(layer: number): Promise<number[]> {
    return readMatrix(await this.readBlock(layer));
  }

  override getLayerIds(): readonly LayerId[] {
    if (!this.matrix) return ['base'];
    // The vendor's driver has no functions on a second Fn layer of these boards.
    return this.aula ? ['base', 'fn'] : ['base', 'fn', 'layer2'];
  }

  override getLayerLabel(layer: LayerId): string | undefined {
    if (this.aula) return undefined;
    return layer === 'fn' ? 'FN1 layer' : layer === 'layer2' ? 'FN2 layer' : undefined;
  }

  override canAssign(action: KeyAction, layer: LayerId = 'base', slot?: number): boolean {
    if (action.kind === 'default' && slot !== undefined) {
      const n = this.layerIndex(layer);
      return (this.factory(n).get(slot) ?? this.emptyDefault(n)) !== undefined;
    }
    return encodes(action, (a) => this.encode(a, 0, this.layerIndex(layer)));
  }
  override getKeyActionKinds(layer: LayerId = 'base'): readonly KeyActionKind[] {
    if (!this.matrix) return super.getKeyActionKinds();
    const kinds: KeyActionKind[] = ['default', 'keyboard', 'consumer', 'mouse', 'special'];
    // On the Fn layer of AULA boards an empty key is not off, see `decode`.
    if (!this.aula || layer === 'base') kinds.push('disabled');
    if (this.aula) kinds.push('macro');
    return kinds;
  }

  override getSpecialActions(): readonly { code: number; label: string }[] {
    return this.matrix ? SPECIAL_ACTIONS : [];
  }

  /**
   * What a key code means on a layer. On the Fn layer of AULA and AJAZZ boards an empty entry is not
   * a switched-off key: the key does there what it does without Fn.
   */
  private decode(code: number, layer: number): KeyAction {
    if (this.aula) {
      if (layer > 0 && code === 0)
        return { kind: 'raw', bytes: [0, 0, 0, 0], label: 'Same as without Fn' };
      const macro = decodeMacroKey(code);
      if (macro) return macro;
    }
    return decodeAction(code);
  }

  private encode(action: KeyAction, current: number, layer: number): number {
    if (this.aula) {
      if (action.kind === 'macro') return encodeMacroKey(action);
      if (layer > 0 && action.kind === 'raw' && action.bytes.every((b) => b === 0)) return 0;
      if (action.kind === 'disabled' && layer > 0)
        throw new ProtocolError(
          'A key cannot be switched off on this keyboard’s Fn layer: an empty key there does what it does without Fn.',
        );
    }
    return encodeAction(action, current);
  }

  /** The layer as the keyboard holds it; keys with their factory function say so. */
  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    this.requireMatrix();
    const n = this.layerIndex(layer);
    const codes = await this.readCodes(n);
    const factory = this.factory(n);
    const slots: Record<number, KeyAction> = {};
    const defaults: Record<number, KeyAction> = {};
    for (const k of this.getLayout().keys) {
      if (k.slot < 0) continue;
      const own = factory.get(k.slot) ?? this.emptyDefault(n);
      const code = codes[k.slot]!;
      slots[k.slot] = code === own ? { kind: 'default' } : this.decode(code, n);
      // Printed nowhere on the key: what an Fn layer does from the factory.
      if (n > 0 && own) defaults[k.slot] = this.decode(own, n);
    }
    return {
      layer,
      slots,
      provenance: 'device',
      ...(Object.keys(defaults).length ? { factory: defaults } : {}),
    };
  }

  /** An empty Fn entry is the factory state of every AULA key without a function there. */
  private emptyDefault(layer: number): number | undefined {
    return this.aula && layer > 0 ? 0 : undefined;
  }

  override async getFnLayer(): Promise<KeymapState> {
    return this.getKeymap('fn');
  }

  override async setFnLayer(state: KeymapState): Promise<void> {
    await this.setKeymap({ ...state, layer: 'fn' });
  }

  /**
   * Reads the layer, changes the given keys, writes the whole layer and reads it again. Fn keys
   * are never changed; "default" is the key's factory function as RK's own table lists it.
   */
  override async setKeymap(state: KeymapState): Promise<void> {
    this.requireMatrix();
    const layer = this.layerIndex(state.layer);
    const block = await this.readBlock(layer);
    const current = readMatrix(block);
    const factory = this.factory(layer);
    const next = current.slice();
    for (const [k, action] of Object.entries(state.slots)) {
      const slot = Number(k);
      if (!Number.isInteger(slot) || slot < 0 || slot >= current.length)
        throw new ProtocolError(`Key ${k} is outside the keyboard’s matrix.`);
      let code: number;
      if (action.kind === 'default') {
        const f = factory.get(slot) ?? this.emptyDefault(layer);
        if (f === undefined)
          throw new ProtocolError(
            layer === 0
              ? 'This key’s factory function is not known; choose a function for it.'
              : 'The factory function of this key on this FN layer is not known; choose a function for it.',
          );
        code = f;
      } else code = this.encode(action, current[slot]!, layer);
      if (code === current[slot]) continue;
      if (isFnCode(current[slot]!))
        throw new ProtocolError('Fn keys are not changed: they open the keyboard’s other layers.');
      next[slot] = code;
    }
    if (next.every((c, i) => c === current[i])) return;
    const param = matrixParameter(layer);
    const marked = this.fw24 || this.inferredTable;
    const data = marked ? patchMatrix(block, next) : writeMatrix(next);
    await this.s().write(MatrixCmd.SET_KEY_MATRIX, param, data);
    if (marked) await this.pause(STORE_MS);
    const back = await this.readCodes(layer);
    const off = next.flatMap((c, i) => (back[i] === c ? [] : [i]));
    if (off.length)
      throw new ReadbackMismatchError(`The keyboard did not keep ${off.length} key(s).`, {
        keys: off,
      });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    this.requireMatrix();
    const colors = readColors(await this.s().read(MatrixCmd.GET_LED_COLORS, 0, COLOR_BYTES));
    const out: PerKeyRgb = {};
    for (const k of this.getLayout().keys) if (k.light !== null) out[k.light] = colors[k.light]!;
    return out;
  }

  /**
   * Reads the colour table, patches it, writes it, reads it again, then selects the per-key effect.
   * AULA and AJAZZ boards want it the other way round: they repaint a moment after the effect is
   * chosen, and show the colours sent after that.
   */
  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    this.requireMatrix();
    if (!this.inferredTable) this.requireLayout();
    const current = await this.s().read(MatrixCmd.GET_LED_COLORS, 0, COLOR_BYTES);
    const next = patchColors(current, colors);
    if (this.fw24) {
      await this.showPerKey();
      await this.pause(REPAINT_MS);
    }
    await this.s().write(MatrixCmd.SET_LED_COLORS, 0, next);
    if (this.fw24 || this.inferredTable) await this.pause(STORE_MS);
    const back = await this.s().read(MatrixCmd.GET_LED_COLORS, 0, COLOR_BYTES);
    if (back.some((v, i) => v !== next[i]))
      throw new ReadbackMismatchError('The keyboard did not keep the per-key colours.');
    if (!this.fw24 && !this.inferredTable) await this.patch({ effect: SELF_DEFINE });
  }

  /** Selects the per-key effect; its brightness is raised only when it would show nothing. */
  private async showPerKey(): Promise<void> {
    const page = await this.readSettingsPage();
    assertValidPage(page);
    const dark = readSlot(page, this.requireLayout(), AULA_SELF_DEFINE)?.brightness === 0;
    await this.patch({
      effect: AULA_SELF_DEFINE,
      ...(dark
        ? { slot: { effect: AULA_SELF_DEFINE, brightness: this.model?.brightnessMax ?? 4 } }
        : {}),
    });
  }

  override getMacroLimits(): MacroLimits {
    return this.aula ? MACRO_LIMITS : super.getMacroLimits();
  }

  private macroKey(): string {
    return `by-tech/macros/${identityHex(this.identity).replace(/ /g, '')}`;
  }

  /** The macros OpenKey wrote last; the store on the keyboard also has the ones of other programs. */
  override async getMacros(): Promise<Macro[]> {
    if (!this.aula) return super.getMacros();
    return (await this.opts.store.get<Macro[]>(this.macroKey())) ?? [];
  }

  /** Writes the used part of the macro store and reads it back. */
  override async setMacros(macros: Macro[]): Promise<void> {
    if (!this.aula) return super.setMacros(macros);
    for (const m of macros) {
      const problems = validateMacro(m, MACRO_LIMITS);
      if (problems.length)
        throw new ProtocolError(`Macro ${m.index + 1} is invalid: ${problems.join('; ')}`);
    }
    const store = encodeMacros(macros);
    if (store.length) {
      await this.s().write(MacroCmd.SET, 0, store);
      await this.pause(STORE_MS);
      const off = macroStoreDiff(store, await this.s().read(MacroCmd.GET, 0, store.length));
      if (off.length)
        throw new ReadbackMismatchError('The keyboard did not keep the macros.', { offsets: off });
    }
    await this.opts.store.set(this.macroKey(), macros);
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.VERIFIED,
      note: 'Model code read from the keyboard (GET_INFO).',
      source: 'GET_INFO 0x82/1 answered by this keyboard',
    });
    if (this.transport !== 'usb') {
      for (const f of ['rgb', 'sleep'] as const)
        c[f] = feature(FeatureStatus.TRANSPORT_LIMITED, {
          confidence: Evidence.INFERRED,
          note: 'Settings are written over the USB cable only.',
        });
      return c;
    }
    const layout = this.layout;
    // Third-party hardware evidence (F75) is INFERRED for OpenKey; a layout the owner confirmed on
    // this keyboard by its own key presses is OBSERVED. Both stay behind the experimental opt-in.
    const ev = this.layoutLearned ? Evidence.OBSERVED : Evidence.INFERRED;
    if (this.model?.readOnly) {
      c.rgb = feature(FeatureStatus.READ_ONLY, {
        read: layout ? 'device' : 'none',
        confidence: Evidence.INFERRED,
        note: READ_ONLY_NOTE,
      });
    } else if (layout) {
      c.rgb = configurable('device', true, ev, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: this.layoutLearned
          ? 'settings page; layout confirmed by your key presses'
          : this.model?.brand === 'RK'
            ? 'settings page: field layout from RK’s own web driver (BeiYing profile), the same as the page verified on an AULA F75'
            : 'settings page (leisiji/AulaSofwareLinux, verified on an AULA F75)',
        note: 'Read from the keyboard, patched, written back and read again to confirm.',
      });
      c.sleep = this.fw24
        ? configurable('device', true, ev, {
            safety: SafetyLevel.SAFE_PERSISTENT,
            source: 'settings page byte 0x18',
          })
        : feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, { confidence: Evidence.UNKNOWN });
      if (this.fw24) {
        c.keyResponse = configurable('device', true, ev, {
          safety: SafetyLevel.SAFE_PERSISTENT,
          source: 'settings page byte 0x03 (hardware-verified on 258A:010C)',
          note: 'Debounce level 1–5; read-modify-write with read-back verification.',
        });
        c.battery = feature(FeatureStatus.READ_ONLY, {
          read: 'device',
          confidence: Evidence.INFERRED,
          source: 'GET_POWER 0x87/0x02 (on tri-mode models that report battery)',
        });
      }
    } else {
      c.rgb = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        read: 'none',
        confidence: Evidence.INFERRED,
        note: 'The settings page is readable, but its layout is not confirmed for this model. Confirm it with your keyboard’s lighting shortcut (Lighting → Teach OpenKey).',
      });
    }
    if (!this.model?.readOnly && layout?.winLock !== undefined)
      c.winLock = configurable('device', true, ev, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: 'settings page byte 0x0F (the vendor’s Windows driver)',
        note: 'Read-modify-write with read-back verification.',
      });
    const web =
      this.fw24 || this.inferredTable
        ? 'the vendor’s own Windows driver: key matrix 0x83/0x03 and colour table 0x86/0x06; tested by others over the cable on an AULA F75 and F87 PRO'
        : 'RK’s own web driver (drive.rkgaming.com, protocol BeiYing): key matrix 0x83/0x03 and colour table 0x86/0x06';
    c.perKeyRgb =
      this.matrix && (layout || this.inferredTable)
        ? configurable('device', true, Evidence.INFERRED, {
            safety: SafetyLevel.SAFE_PERSISTENT,
            source: web,
            value: `${this.getLayout().keys.filter((k) => k.light !== null).length} keys`,
            note: this.inferredTable
              ? 'OpenKey recognised the picture from the keys the keyboard holds. Colours are saved and checked; choose the per-key effect on the keyboard itself.'
              : 'Read from the keyboard, changed, written back and read again. Applying switches the lighting to the per-key effect.',
          })
        : feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
            confidence: Evidence.INFERRED,
            note: 'Per-key colours need this model’s LED map; not known yet.',
          });
    if (this.model?.screenClock) {
      c.tftClock = configurable('none', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_VOLATILE,
        source: 'SetScreenParam 0x0B (ElXreno/rk-m87-sync, tested on an M87 by the source)',
        note: 'The keyboard keeps no time of its own: set it after each connection. A browser cannot read the computer’s volume, so the screen shows 0 for it until RK’s software sends one.',
      });
      c.tft = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.INFERRED,
        note: 'Picture upload goes through a separate screen controller with its own checksums; documented from the vendor app but not tested, so not sent.',
      });
    }
    if (this.matrix) {
      const keys = {
        safety: SafetyLevel.CAUTION,
        source: web,
        note: this.inferredTable
          ? 'OpenKey recognised the picture from the keys the keyboard holds. Check it before writing.'
          : 'Read from the keyboard; the whole layer is written back with your changes and read again. Fn keys stay as they are.',
      };
      c.keymap = configurable('device', true, Evidence.INFERRED, {
        ...keys,
        value: `keys, keys with modifiers, media keys, mouse buttons, lighting keys, Win lock${this.aula ? ', macros' : ''}`,
      });
      c.fnLayer = configurable('device', true, Evidence.INFERRED, {
        ...keys,
        value: this.aula ? 'FN1 layer' : 'FN1 and FN2 layers',
      });
    } else if (this.model?.aulaTables)
      c.keymap = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.OBSERVED,
        note: 'The keys this keyboard holds do not fit the key table known for this model, so OpenKey does not change them.',
      });
    else
      c.keymap = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.INFERRED,
        note: 'The key encoding is known (RK web driver), but this model’s key matrix positions are not.',
      });
    c.macros = this.aula
      ? configurable('mirror', true, Evidence.INFERRED, {
          safety: SafetyLevel.CAUTION,
          source: 'the vendor’s own Windows driver: macro store 0x05, read back with 0x85',
          value: '16 macros',
          note: 'Written to the keyboard and read back. All macros are written together, so ones made with another program are replaced.',
        })
      : feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, { confidence: Evidence.INFERRED });
    c.factoryDefaults = feature(FeatureStatus.NOT_SUPPORTED, {
      confidence: Evidence.INFERRED,
      note: 'A reset command exists in the vendor driver; OpenKey does not send it.',
    });
    if (this.model?.readOnly)
      for (const id of ['keymap', 'fnLayer', 'macros', 'perKeyRgb'] as const)
        if (c[id].write)
          c[id] = feature(FeatureStatus.READ_ONLY, {
            read: c[id].read,
            confidence: Evidence.INFERRED,
            note: READ_ONLY_NOTE,
          });
    return c;
  }

  override async getBattery() {
    if (!this.fw24) return super.getBattery();
    const level = await this.s().readBattery();
    return level === null ? null : { level, charging: null };
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const id = this.group.identity;
    const page = this.layout ? null : await this.readSettingsPage().catch(() => null);

    return {
      model: this.displayName,
      profileId: this.model
        ? `${this.model.brand}-${this.model.model}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        : 'by-tech-generic',
      identity: id,
      firmware: {
        version: null,
        source: 'not reported by this protocol',
        confidence: Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: {
        id: this.protocolId,
        name: 'BY Tech OEM protocol (feature report ' + this.reportId + ')',
      },
      battery: this.fw24 ? await this.getBattery() : null,
      fields: [
        {
          key: 'modelCode',
          label: 'Model code',
          value: identityHex(this.identity),
          confidence: Evidence.VERIFIED,
          source: 'GET_INFO 0x82/1',
        },
        {
          key: 'modelSource',
          label: 'Model table',
          value: this.model ? this.model.source : 'not in OpenKey’s table — please report it',
          confidence: this.model ? Evidence.INFERRED : Evidence.UNKNOWN,
          source: 'BY_TECH_MODELS',
        },
        ...(page
          ? [
              {
                key: 'settingsPage',
                label: 'Settings page',
                value: isValidPage(page) ? 'readable (5A A5 marker present)' : 'unexpected format',
                confidence: Evidence.OBSERVED,
                source: 'GET_LED 0x84',
              },
            ]
          : []),
      ],
      raw: { identity: toHex(this.identity) },
    };
  }

  /** Reads the 128-byte settings page exactly as the keyboard stores it. */
  override async syncClock(date: Date = new Date()): Promise<void> {
    if (!this.model?.screenClock)
      throw new UnsupportedFeatureError('tftClock', 'this model has no screen clock');
    if (this.transport !== 'usb')
      throw new UnsupportedFeatureError('tftClock', 'set the clock over the USB cable');
    await this.s().write(Cmd.SET_SCREEN_PARAM, 0, screenParams(date));
  }

  async readSettingsPage(): Promise<Uint8Array> {
    return this.s().readSettingsPage();
  }

  /**
   * Records a page layout the owner confirmed: the effect byte and a settings slot both changed
   * when they pressed the keyboard's own shortcuts. Takes effect on the next connection.
   */
  async learnLayout(layout: PageLayout): Promise<void> {
    if (this.model?.pageLayout) throw new ProtocolError('This model’s layout is already known.');
    const l: LearnedLayout = { ...layout, confirmedAt: new Date().toISOString() };
    await this.opts.store.set(learnedLayoutKey(this.identity), l);
    this.learned = l;
  }

  async forgetLayout(): Promise<void> {
    await this.opts.store.delete(learnedLayoutKey(this.identity));
    this.learned = null;
  }

  override getRgbEffects(): EffectCatalog {
    // Without the colour page an effect can only show the firmware's own colours.
    const fixed = FIRMWARE_COLORS.map(([, r, g, b]) => ({ r, g, b }));
    if (this.model?.effects) {
      const cat = effectCatalog(this.model);
      return {
        ...cat,
        ...(this.palette ? {} : { palette: fixed }),
        ...(this.matrix ? { customEffect: this.selfDefine } : {}),
      };
    }
    // Learned layout on an unknown effect list: offer the effect positions without names.
    const n = 20;
    return {
      effects: Array.from({ length: n }, (_, i) => ({
        id: i + 1,
        name: `Effect ${i + 1}`,
        controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
      })),
      palette: fixed,
      brightness: { min: 0, max: this.model?.brightnessMax ?? LEARNED_BRIGHTNESS_MAX },
      speed: { min: 0, max: 4 },
    };
  }

  private requireLayout(): PageLayout {
    const l = this.layout;
    if (!l)
      throw new ProtocolError(
        'The settings-page layout of this model is not confirmed; nothing is written.',
      );
    return l;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const layout = this.requireLayout();
    const page = await this.readSettingsPage();
    assertValidPage(page);
    // Over 2.4 GHz the per-key colours are shown with effect 32; both numbers mean the same.
    const live = page[layout.effect]!;
    const effect = this.fw24 && live === AULA_WIRELESS_CUSTOM ? AULA_SELF_DEFINE : live;
    const slot = readSlot(page, layout, effect) ?? { brightness: 0, speed: 0, color: 0 };
    const fixed = FIRMWARE_COLORS[slot.color] ?? FIRMWARE_COLORS[6]!;
    const own = this.palette ? await this.readPalette() : null;
    return {
      effect,
      color: (own && paletteColor(own, effect, slot.color)) ?? {
        r: fixed[1],
        g: fixed[2],
        b: fixed[3],
      },
      colorful: slot.color === COLOR_CYCLE,
      brightness: slot.brightness,
      speed: slot.speed,
      direction: 'right',
    };
  }

  /**
   * Read, patch, write, read back. Throws ReadbackMismatchError when the keyboard did not keep it.
   * `always` writes a page without changes too: the keyboard takes new colours over from it.
   */
  private async patch(change: Parameters<typeof patchPage>[2], always = false): Promise<void> {
    const layout = this.requireLayout();
    const before = await this.readSettingsPage();
    const perKey = this.fw24 && change.effect === AULA_SELF_DEFINE;
    const next = patchPage(before, layout, { ...change, perKey });
    // RK web driver: when `LedParameterType` (0x05) is not 0, the keyboard uses the global
    // brightness (0x06) and speed (0x07) instead of the effect's own slot; both are kept in step.
    if (change.slot && layout === BY_TECH_LAYOUT && before[0x05] !== 0) {
      if (change.slot.brightness !== undefined) next[0x06] = change.slot.brightness & 0xff;
      if (change.slot.speed !== undefined) next[0x07] = change.slot.speed & 0xff;
    }
    if (diffPages(before, next).length === 0 && !always) return;
    await this.s().writeSettingsPage(next);
    const after = await this.readSettingsPage();
    const off = diffPages(next, after);
    if (off.length)
      throw new ReadbackMismatchError(
        `The keyboard did not keep ${off.length} changed byte(s) of the settings page.`,
        {
          offsets: off.map((d) => d.offset),
        },
      );
  }

  override async setRgbConfig(config: RgbConfig): Promise<void> {
    // Off (effect 0) has no settings slot: only the effect byte changes.
    if (config.effect === 0 && (this.fw24 || this.model?.effects === 'rk-web'))
      return this.patch({ effect: 0 });
    // The per-key effect shows its colours only after they have been sent once more.
    if (config.effect === AULA_SELF_DEFINE && this.aula)
      return this.setPerKeyRgb(await this.getPerKeyRgb());
    const color = config.colorful
      ? COLOR_CYCLE
      : nearestFirmwareColor(config.color.r, config.color.g, config.color.b);
    const recoloured = !config.colorful && (await this.storeColor(config, color));
    await this.patch(
      {
        effect: config.effect,
        slot: { effect: config.effect, brightness: config.brightness, speed: config.speed, color },
      },
      recoloured,
    );
  }

  /**
   * Puts the exact colour in the effect's own colour list, in the place of the most similar firmware
   * colour (choosing that colour again puts it back). True when the list changed.
   */
  private async storeColor(config: RgbConfig, color: number): Promise<boolean> {
    const uses = this.getRgbEffects().effects.find((e) => e.id === config.effect)?.controls.color;
    const before = this.palette && uses ? await this.readPalette() : null;
    if (!before) return false;
    const next = withPaletteColor(before, config.effect, color, config.color);
    if (next === before) return false;
    await this.s().write(PaletteCmd.SET, 0, next);
    await this.pause(STORE_MS);
    const back = await this.s().read(PaletteCmd.GET, 0, PALETTE_BYTES);
    if (back.some((v, i) => v !== next[i]))
      throw new ReadbackMismatchError('The keyboard did not keep the new colour.');
    return true;
  }

  override getSettingsSchema(): SettingsSchema {
    return this.fw24 ? { sleepTime: [...AULA_SLEEP], keyResponseTime: [...AULA_DEBOUNCE] } : {};
  }

  override async getSystemSettings(): Promise<SystemSettings> {
    const layout = this.requireLayout();
    const hasSleep = layout.sleep !== null;
    const hasDebounce = layout.debounce !== undefined && layout.debounce !== null;
    if (!hasSleep && !hasDebounce) return {};
    const page = await this.readSettingsPage();
    assertValidPage(page);
    const out: SystemSettings = {};
    if (hasSleep) out.sleepTime = page[layout.sleep!]!;
    if (hasDebounce) out.keyResponseTime = page[layout.debounce!]!;
    if (layout.winLock !== undefined) out.disableWinKey = page[layout.winLock] === 1;
    return out;
  }

  override async setSystemSettings(settings: SystemSettings): Promise<void> {
    const change: { sleep?: number; debounce?: number; winLock?: boolean } = {};
    if (settings.disableWinKey !== undefined && this.fw24) change.winLock = settings.disableWinKey;
    if (settings.sleepTime !== undefined) {
      if (!AULA_SLEEP.some((o) => o.value === settings.sleepTime))
        throw new ProtocolError(`sleep value ${settings.sleepTime} is not in the model’s list`);
      change.sleep = settings.sleepTime;
    }
    if (settings.keyResponseTime !== undefined) {
      if (!AULA_DEBOUNCE.some((o) => o.value === settings.keyResponseTime))
        throw new ProtocolError(
          `debounce value ${settings.keyResponseTime} is not in the model’s list`,
        );
      change.debounce = settings.keyResponseTime;
    }
    if (!Object.keys(change).length) return;
    await this.patch(change);
  }
}
