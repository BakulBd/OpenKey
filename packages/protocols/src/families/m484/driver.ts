import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ReadbackMismatchError,
  SafetyLevel,
  TimeoutError,
  configurable,
  emptyCapabilities,
  feature,
  encodes,
} from '@openkey/core';
import type {
  DeviceInfo,
  EffectCatalog,
  FeatureId,
  KeyActionKind,
  KeymapState,
  LayerId,
  Macro,
  RgbConfig,
  SystemSettings,
  KeyAction,
} from '@openkey/core';
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import type { DriverOptions } from '../../registry.js';
import { check, integer, M484_PROTOCOL_ID, rates } from './constants.js';
import { compile, plainRecord } from './image.js';
import type { HostImage } from './image.js';
import { catalog, changeLight, lightRequest, rgb } from './lighting.js';
import { layout } from './models.js';
import { M484Session } from './session.js';
import { display, switchChange, travel } from './switches.js';
import type { Actuation } from './switches.js';

export const owners = new Set<string>();
const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
const fresh = (): HostImage => ({ base: {}, fn: {}, macros: [] });

export class M484Driver extends BaseKeyboardDriver {
  readonly protocolId = M484_PROTOCOL_ID;
  readonly transport = 'usb';
  readonly dynamicKeyMm = 4;
  private s!: M484Session;
  private info!: Awaited<ReturnType<M484Session['identity']>>;
  private caps = emptyCapabilities();
  private mask?: Uint8Array;
  private lights?: EffectCatalog;
  private image = fresh();
  private mirrored = false;
  private minimum = 1;
  private pending = Promise.resolve();
  private active = false;

  constructor(
    private group: HidDeviceGroup,
    private channel: HidInterfaceInfo,
    private options: DriverOptions,
  ) {
    super();
  }

  private get key() {
    return ['m484', this.group.key, this.info.board, this.info.version, this.info.build].join('/');
  }

  private pause(ms: number) {
    return this.options.sleep?.(ms) ?? new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  private run<T>(feature: FeatureId, write: boolean, work: () => Promise<T>) {
    const task = this.pending.then(async () => {
      const cap = this.caps[feature];
      check(this.active && cap.read !== 'none', 'M484 feature unavailable.');
      if (write) check(cap.write, 'M484 write unavailable.');
      return work();
    });
    this.pending = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  private async optional(work: () => Promise<void>) {
    try {
      await work();
    } catch (e) {
      if (!(e instanceof TimeoutError)) throw e;
    }
  }

  async connect() {
    check(!owners.has(this.group.key), 'M484 already in use.');
    owners.add(this.group.key);
    try {
      const io = new LoggingTransport(
        await this.group.openInterface(this.channel),
        this.options.log,
      );
      this.s = new M484Session(io);
      this.info = await this.s.identity();
      const { writable } = this.info;
      const caps = emptyCapabilities();
      const readOnly = (confidence: Evidence) =>
        feature(FeatureStatus.READ_ONLY, {
          read: 'device',
          confidence,
          safety: SafetyLevel.READ_ONLY,
        });
      const device = () =>
        writable
          ? configurable('device', true, Evidence.INFERRED, { safety: SafetyLevel.SAFE_PERSISTENT })
          : readOnly(Evidence.INFERRED);
      caps.deviceInfo = readOnly(Evidence.OBSERVED);
      this.mask = undefined;
      this.lights = undefined;
      await this.optional(async () => {
        this.mask = await this.s.mask();
      });
      await this.optional(async () => {
        this.lights = catalog(await this.s.read(10));
        try {
          await this.light();
        } catch (e) {
          this.lights = undefined;
          throw e;
        }
        caps.rgb = device();
      });
      if (writable) {
        await this.optional(async () => {
          await this.rate();
          caps.pollingRate = device();
        });
        await this.optional(async () => {
          await this.shake();
          caps.keyResponse = device();
        });
      }
      let statusOk = false;
      await this.optional(async () => {
        await this.status();
        statusOk = true;
        const limits = await this.s.magnetic(4);
        check(limits[6] === 40 && !limits[9] && (!limits[7] || limits[7] === 10));
        this.minimum = integer(limits[10] || 1, 1, 40);
        for (const k of this.getLayout().keys) await this.record(k.slot);
        caps.actuation = device();
        caps.rapidTrigger = device();
      });
      if (writable && this.mask && statusOk) {
        const saved = await this.options.store.get<HostImage>(this.key);
        this.image = saved ?? fresh();
        this.mirrored = !!saved;
        for (const f of ['keymap', 'fnLayer', 'macros', 'advancedKeys', 'dks'] as const) {
          if (f === 'dks' && !caps.actuation.write) continue;
          caps[f] = configurable('mirror', true, Evidence.INFERRED, {
            safety: SafetyLevel.HIGH_RISK,
            includeInBackup: false,
            note: 'Replaces both layers, macros and advanced keys. No device readback.',
          });
        }
      }
      this.caps = caps;
      this.active = true;
    } catch (e) {
      owners.delete(this.group.key);
      // A cable that was pulled fails here too: the first error is the one to show.
      await this.s?.io.close().catch(() => undefined);
      throw e;
    }
  }

  async disconnect() {
    if (!this.active) return;
    this.active = false;
    this.s.stop();
    await this.pending;
    this.caps = emptyCapabilities();
    owners.delete(this.group.key);
    await this.s.io.close();
  }

  getCapabilities() {
    return structuredClone(this.caps);
  }
  getLayout() {
    return layout(this.info.board, this.mask);
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const { model, version, build } = this.info;
    const source = 'M484 identity pages';
    const confidence = Evidence.OBSERVED;
    return {
      model,
      identity: this.group.identity,
      profileId: this.getLayout().id,
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'M484' },
      firmware: { version, confidence, source },
      fields: [{ key: 'build', label: 'Build', value: build, confidence, source }],
    };
  }

  private async status() {
    const r = await this.s.read(1);
    check(r[4] === 6 && !(r[18]! & 1), 'Unexpected M484 status or precision.');
  }

  private async record(slot: number) {
    const r = await this.s.magnetic(5, Math.floor(slot / 22), slot % 22);
    check([0, 12, 13].includes(r[6]!), 'Unexpected trigger mode.');
    return r.slice(6, 15);
  }

  get travelMm() {
    return travel(this.minimum);
  }

  getActuations() {
    return this.run('actuation', false, async () => {
      const values = Array.from({ length: 132 }, (): Actuation => ({
        locked: true,
        actuationPoint: 0,
        rtDown: 0,
        rtUp: 0,
        continuous: false,
      }));
      for (const k of this.getLayout().keys) values[k.slot] = display(await this.record(k.slot));
      return values;
    });
  }

  setActuations(changes: Record<number, Actuation>) {
    return this.run('actuation', true, async () => {
      const plans = [];
      for (const [key, value] of Object.entries(changes)) {
        const slot = Number(key);
        if (value.locked) continue;
        check(String(slot) === key && this.getLayout().keys.some((k) => k.slot === slot));
        const old = await this.record(slot);
        const plan = switchChange(slot, old, value, this.minimum);
        if (!equal(plan.next, old)) plans.push(plan);
      }
      for (const plan of plans) {
        await this.s.write(plan.request);
        if (!equal(plan.next, await this.record(plan.slot)))
          throw new ReadbackMismatchError('Switch settings did not match.');
      }
    });
  }

  private async rate() {
    const hz = (await this.s.magnetic(9))[6]! * 1000;
    check(rates.some((v) => v === hz));
    return hz;
  }

  private async shake() {
    return integer((await this.s.magnetic(10, 0))[6]!, 0, 7);
  }

  override getPollingRate() {
    return this.run('pollingRate', false, () => this.rate());
  }
  override getKeyResponse() {
    return this.run('keyResponse', false, () => this.shake());
  }
  override setPollingRate(hz: number) {
    return this.setSystemSettings({ pollingRateHz: hz });
  }
  override setKeyResponse(n: number) {
    return this.setSystemSettings({ keyResponseTime: n });
  }

  override getSettingsSchema() {
    return {
      pollingRateHz: this.caps.pollingRate.write
        ? rates.map((value) => ({ value, label: value + ' Hz' }))
        : undefined,
      keyResponseTime: this.caps.keyResponse.write
        ? Array.from({ length: 8 }, (_, value) => ({ value, label: 'Anti-shake ' + value }))
        : undefined,
    };
  }

  override async getSystemSettings() {
    const out: SystemSettings = {};
    if (this.caps.pollingRate.write) out.pollingRateHz = await this.getPollingRate();
    if (this.caps.keyResponse.write) out.keyResponseTime = await this.getKeyResponse();
    return out;
  }

  override async setSystemSettings(settings: SystemSettings) {
    const { pollingRateHz: hz, keyResponseTime: n } = settings;
    check(Object.keys(settings).every((k) => k === 'pollingRateHz' || k === 'keyResponseTime'));
    if (hz !== undefined) check(this.caps.pollingRate.write && rates.some((v) => v === hz));
    if (n !== undefined) {
      check(this.caps.keyResponse.write);
      integer(n, 0, 7);
    }
    const set = async (q: number[], read: () => Promise<number>, value: number) => {
      if ((await read()) === value) return;
      await this.s.write(q);
      await this.pause(100);
      if ((await read()) !== value) throw new ReadbackMismatchError('M484 setting did not match.');
    };
    if (hz !== undefined)
      await this.run('pollingRate', true, () =>
        set([33, 0, 0, 0, 0, 9, 1, hz / 1000], () => this.rate(), hz),
      );
    if (n !== undefined)
      await this.run('keyResponse', true, () =>
        set([33, 0, 0, 0, 24, 10, 1, n], () => this.shake(), n),
      );
  }

  private async light() {
    const r = await this.s.read(7);
    check(r[4] === 12 && r[16]! <= 1 && this.lights?.effects.some((e) => e.id === r[5]));
    return r.slice(5, 17);
  }

  override getRgbEffects() {
    check(this.lights);
    return structuredClone(this.lights);
  }

  override getRgbConfig() {
    return this.run('rgb', false, async () => rgb(await this.light()));
  }

  override setRgbConfig(c: RgbConfig, selector?: number) {
    return this.run('rgb', true, async () => {
      const old = await this.light();
      const target = changeLight(old, c, this.getRgbEffects(), selector);
      if (equal(old, target)) return;
      const apply = async (from: Uint8Array, to: Uint8Array) => {
        await this.s.write(lightRequest(from, to));
        await this.pause(100);
        return this.light();
      };
      const actual = await apply(old, target);
      if (equal(actual, target)) return;
      const restored = equal(await apply(actual, old), old);
      throw new ReadbackMismatchError('Lighting did not match.', { restored });
    });
  }

  override canAssign(action: KeyAction): boolean {
    return encodes(action, plainRecord);
  }
  override getKeyActionKinds(layer: LayerId = 'base'): KeyActionKind[] {
    if (!this.caps.keymap.write || (layer !== 'base' && layer !== 'fn')) return [];
    const kinds: KeyActionKind[] = [
      'default',
      'disabled',
      'keyboard',
      'macro',
      'tap-hold',
      'key-toggle',
    ];
    if (this.info.board === 'redragon') kinds.push('special', 'mouse');
    if (this.caps.dks.write) kinds.push('dynamic');
    return kinds;
  }

  override getSpecialActions() {
    return this.info.board === 'redragon'
      ? Array.from({ length: 7 }, (_, i) => ({
          code: 16 + i,
          label: 'Media 0x' + (16 + i).toString(16),
        }))
      : [];
  }

  override getMacroPlayModes() {
    return ['once'] as const;
  }
  override getMacroLimits() {
    return { slots: 10, storageBytes: 2560, minDelayMs: 0, maxDelayMs: 65535, keysOnly: true };
  }

  override getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    return this.run('keymap', false, async () => {
      check(layer === 'base' || layer === 'fn');
      return {
        layer,
        slots: structuredClone(this.image[layer]),
        provenance: this.mirrored ? ('mirror' as const) : ('assumed-default' as const),
      };
    });
  }

  override getMacros() {
    return this.run('macros', false, async () => structuredClone(this.image.macros));
  }

  override setKeymap(state: KeymapState) {
    const { layer, slots } = structuredClone(state);
    return this.replace((image) => {
      check(layer === 'base' || layer === 'fn');
      image[layer] = { ...image[layer], ...slots };
    });
  }

  override setMacros(macros: Macro[]) {
    const draft = structuredClone(macros);
    return this.replace((image) => {
      image.macros = draft;
    });
  }

  private async snapshot() {
    const values: number[] = [];
    if (this.caps.pollingRate.write) values.push(await this.rate());
    if (this.caps.keyResponse.write) values.push(await this.shake());
    if (this.caps.rgb.write) values.push(...(await this.light()));
    if (this.caps.actuation.write) {
      for (const k of this.getLayout().keys) values.push(...(await this.record(k.slot)));
    }
    return values.join();
  }

  private async replace(edit: (image: HostImage) => void) {
    await this.run('keymap', true, async () => {
      const image = structuredClone(this.image);
      edit(image);
      for (const layer of ['base', 'fn'] as const) {
        for (const a of Object.values(image[layer])) {
          check(this.getKeyActionKinds(layer).includes(a.kind));
          if (this.info.board === 'wraith' && a.kind === 'keyboard') check(a.modifiers === 0);
        }
      }
      const id = await this.s.identity();
      check(id.writable && id.board === this.info.board);
      const mask = await this.s.mask();
      const frames = compile(id.board, image, mask, this.minimum);
      const before = await this.snapshot();
      await this.status();
      const store = this.options.store;
      await store.set(this.key + '/previous', this.image);
      try {
        for (const frame of frames) {
          await this.s.write(frame);
          await this.pause(1);
        }
        for (const ms of [200, 1000, 1000]) {
          await this.pause(ms);
          await this.status();
        }
        await this.pause(200);
        if (before !== (await this.snapshot()))
          throw new ReadbackMismatchError('Settings changed during map upload.');
        await store.set(this.key, image);
        this.image = image;
        this.mirrored = true;
      } catch (e) {
        this.s.stop();
        this.caps = emptyCapabilities();
        throw e;
      }
    });
  }
}
