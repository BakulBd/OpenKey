import {
  BaseKeyboardDriver,
  Evidence,
  ProtocolError,
  SafetyBlockedError,
  SafetyLevel,
  ScopedStateStore,
  configurable,
  emptyCapabilities,
  encodes,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  KeyActionKind,
  KeymapState,
  LayerId,
  Macro,
  MacroPlayMode,
  PerKeyRgb,
  StateStore,
  KeyAction,
} from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { LoggingTransport } from '@openkey/hid';
import type { DriverOptions } from '../../registry.js';
import { colorBytes, encodeAction, keyBytes, limits, macroBytes } from './codec.js';
import { Cmd, SOURCE } from './constants.js';
import { Gk6xSession } from './session.js';

/** The key sets of the keyboard: its layer, and whether it is the one while Fn is held. */
const SETS = new Map<LayerId, { page: number; fn: boolean; name: string }>([
  ['base', { page: 1, fn: false, name: 'Base' }],
  ['layer2', { page: 2, fn: false, name: 'Layer 1' }],
  ['fn', { page: 2, fn: true, name: 'Layer 1 + Fn' }],
  ['layer3', { page: 3, fn: false, name: 'Layer 2' }],
  ['layer4', { page: 3, fn: true, name: 'Layer 2 + Fn' }],
  ['layer5', { page: 4, fn: false, name: 'Layer 3' }],
  ['layer6', { page: 4, fn: true, name: 'Layer 3 + Fn' }],
]);

const BLIND = 'The keyboard confirms the change but cannot be asked what it holds.';

export class Gk6xDriver extends BaseKeyboardDriver {
  readonly protocolId = 'gk6x';
  readonly transport = 'usb';
  private session!: Gk6xSession;
  private board!: Awaited<ReturnType<Gk6xSession['identify']>>;
  private store!: StateStore;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly options: DriverOptions,
  ) {
    super();
  }

  async connect(): Promise<void> {
    const transport = new LoggingTransport(
      await this.group.openInterface(this.iface),
      this.options.log,
    );
    try {
      this.session = new Gk6xSession(transport);
      this.board = await this.session.identify();
    } catch (e) {
      await transport.close();
      throw e;
    }
    // Each change stores a whole layer, so OpenKey has to remember what it put there before.
    const serial = this.group.identity.serialNumber?.trim() ?? '';
    this.store = new ScopedStateStore(
      this.options.store,
      `gk6x:${this.board.id}:${encodeURIComponent(serial)}`,
    );
  }

  async disconnect(): Promise<void> {
    await this.queue;
    await this.session?.transport.close();
  }

  /** Changes run one after another; what a caller passed in is copied before the wait. */
  private change<T>(value: T, run: (value: T) => Promise<void>): Promise<void> {
    const copy = structuredClone(value);
    const result = this.queue.then(() => run(copy));
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Where one of the things that OpenKey remembers belongs, and its bytes. */
  private encode(
    key: string,
    value: unknown,
  ): [command: number, pages: number[], data: Uint8Array] {
    if (key === 'macros') return [Cmd.MACROS, [1, 2, 3, 4], macroBytes(value as Macro[])];
    if (key === 'rgb') return [Cmd.LIGHTS, [1], colorBytes(this.board, value as PerKeyRgb)];
    const { page, fn } = this.set(key as LayerId);
    const data = keyBytes(this.board, value as KeymapState['slots']);
    return [fn ? Cmd.FN_KEYS : Cmd.KEYS, [page], data];
  }

  /** What a change did not finish storing: the keyboard has cleared it, or holds a part of it. */
  private async unfinished(): Promise<string[]> {
    return (await this.store.get<string[]>('unfinished')) ?? [];
  }

  private checkSwitch(): void {
    if (!this.options.allowExperimental)
      throw new SafetyBlockedError('Turn on experimental changes to change this keyboard.');
  }

  /** Stores one thing, and stores again what an earlier change did not finish. */
  private async save(key: string, value: unknown): Promise<void> {
    const cut = await this.unfinished();
    const jobs = new Map<string, unknown>();
    for (const k of cut) jobs.set(k, await this.store.get(k));
    jobs.set(key, value);
    // Something that was never finished has nothing to go back to and waits for its own change.
    const known = [...jobs].filter(([, v]) => v !== undefined);
    const parts = known.map(([k, v]) => this.encode(k, v));
    this.checkSwitch();
    await this.store.set('unfinished', [...jobs.keys()]);
    for (const [command, pages, data] of parts)
      for (const page of pages) {
        // Asked again before each part: the switch can be turned off meanwhile.
        this.checkSwitch();
        await this.session.replace(command, page, data);
      }
    await this.session.refresh();
    await this.store.set(key, value);
    await this.store.set(
      'unfinished',
      [...jobs.keys()].filter((k) => !known.some(([done]) => done === k)),
    );
  }

  getLayout() {
    return this.board.layout;
  }

  getDeviceInfo(): Promise<DeviceInfo> {
    const { id, version, layout } = this.board;
    return Promise.resolve({
      identity: this.group.identity,
      transport: this.transport,
      profileId: layout.id,
      model: layout.name,
      protocol: { id: this.protocolId, name: 'GK6X' },
      firmware: { version, confidence: Evidence.OBSERVED, source: SOURCE },
      fields: [
        {
          key: 'modelId',
          value: id,
          label: 'Model number',
          confidence: Evidence.OBSERVED,
          source: SOURCE,
        },
      ],
    });
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const mirror = (note: string) =>
      configurable('mirror', true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_PERSISTENT,
        source: SOURCE,
        note: `${BLIND} ${note}`,
      });
    c.deviceInfo = configurable('device', false, Evidence.OBSERVED);
    c.keymap = mirror(
      'The first change of a layer replaces the keys that another program changed there.',
    );
    c.fnLayer = mirror(
      'The Fn keys of the base layer are fixed; those of layers 1 to 3 can be changed.',
    );
    c.macros = mirror('The first change replaces the macros of another program.');
    if (this.board.lit)
      c.perKeyRgb = mirror('The colours replace the lighting of the base layer and stand still.');
    return c;
  }

  // ── Keys ──────────────────────────────────────────────────────────────────────────────────────

  override getLayerIds(): LayerId[] {
    return [...SETS.keys()];
  }

  override getLayerLabel(layer: LayerId): string | undefined {
    return SETS.get(layer)?.name;
  }

  override canAssign(action: KeyAction): boolean {
    return encodes(action, encodeAction);
  }
  override getKeyActionKinds(): KeyActionKind[] {
    return ['default', 'keyboard', 'disabled', 'consumer', 'mouse', 'macro'];
  }

  private set(layer: LayerId) {
    const set = SETS.get(layer);
    if (!set) throw new ProtocolError('This keyboard has no such layer.');
    return set;
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    this.set(layer);
    const slots = await this.store.get<KeymapState['slots']>(layer);
    return { layer, slots: slots ?? {}, provenance: slots ? 'mirror' : 'assumed-default' };
  }

  override setKeymap(state: KeymapState): Promise<void> {
    return this.change(state, async ({ layer, slots: edits }) => {
      const known = (await this.getKeymap(layer)).slots;
      const slots = Object.fromEntries(
        Object.entries({ ...known, ...edits }).filter(([, action]) => action.kind !== 'default'),
      );
      await this.save(layer, slots);
    });
  }

  override getFnLayers(): Promise<KeymapState[]> {
    return Promise.all([...SETS].filter(([, s]) => s.fn).map(([id]) => this.getKeymap(id)));
  }

  override async setFnLayers(layers: KeymapState[]): Promise<void> {
    const all = structuredClone(layers);
    // All are checked first, and the first one that fails stops the rest.
    for (const { layer, slots } of all) {
      if (!this.set(layer).fn) throw new ProtocolError('This is not a layer of the Fn key.');
      keyBytes(this.board, slots);
    }
    for (const layer of all) await this.setKeymap(layer);
  }

  // ── Macros ────────────────────────────────────────────────────────────────────────────────────

  override getMacroLimits() {
    return { ...limits };
  }

  override getMacroPlayModes(): MacroPlayMode[] {
    return ['once'];
  }

  override async getMacros(): Promise<Macro[]> {
    return (await this.store.get<Macro[]>('macros')) ?? [];
  }

  override setMacros(macros: Macro[]): Promise<void> {
    return this.change(macros, async (all) => {
      const used = all.filter((m) => m.events.length);
      // An empty list from a backup does not have to clear macros of another program.
      const some = (await this.getMacros()).length || (await this.unfinished()).includes('macros');
      if (used.length || some) await this.save('macros', used);
    });
  }

  // ── Light ─────────────────────────────────────────────────────────────────────────────────────

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return (await this.store.get<PerKeyRgb>('rgb')) ?? {};
  }

  override setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    return this.change(colors, async (edits) => {
      if (!this.board.lit) throw new ProtocolError('This model has no lights.');
      await this.save('rgb', { ...(await this.getPerKeyRgb()), ...edits });
    });
  }
}
