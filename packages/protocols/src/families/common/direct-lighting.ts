import {
  BaseKeyboardDriver,
  Evidence,
  FeatureStatus,
  ProtocolError,
  SafetyLevel,
  configurable,
  emptyCapabilities,
  feature,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  EffectDescriptor,
  KeyboardLayout,
  PerKeyRgb,
  Rgb,
  RgbConfig,
  StateStore,
  TransportMode,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { AnsiSize } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { KeepAlive } from './keep-alive.js';
import { Mutex } from './mutex.js';

/**
 * Keyboards whose only documented lighting interface is "direct" control: the host takes the
 * lighting, sends a colour for every LED, and gives it back. Colours are not stored by the keyboard
 * and cannot be read back. An adapter supplies the LED order (key names of `ansiLayout`, '' for
 * unused slots) and three wire operations; this class provides capabilities, the effect list
 * (keyboard's own lighting, solid colour, per-key colours), the layout and the mirror.
 */
export interface DirectSpec {
  protocolId: string;
  protocolName: string;
  model: string;
  /** Key name of every LED slot, in wire order; '' where a slot has no key in the layout. */
  leds: readonly string[];
  size: AnsiSize;
  rightMods?: 'win' | 'fn';
  /** Replaces the standard ANSI layout; each key's `light` is an index into `leds`. */
  layout?: KeyboardLayout;
  source: string;
  evidence: Evidence;
  /**
   * Whether a documented command gives the lighting back. Without one, "Keyboard’s own lighting" is
   * not offered (the keyboard returns to it when unplugged); OpenKey never invents a release.
   */
  canRelease: boolean;
  /** Give the lighting back before closing: the keyboard would stay on the last colours. */
  releaseOnDisconnect?: boolean;
  /**
   * For keyboards that fall back to their own lighting unless frames keep arriving: the last frame
   * is sent again after this long without one, until the lighting is released or disconnected.
   */
  keepAliveMs?: number;
  /** Slots without a key (light strips) that follow the solid colour. */
  solidExtras?: readonly number[];
  /**
   * The keyboard's own built-in effects that a documented command selects (`sendEffect`). Their ids
   * start at `FIRST_BUILT_IN`; a higher speed is always faster, whatever the wire value is.
   */
  effects?: readonly EffectDescriptor[];
  /** Brightness range of the built-in effects; solid colour uses the same scale (default 0–10). */
  brightness?: { min: number; max: number };
  /** Speed range of the built-in effects. */
  speed?: { min: number; max: number };
  /** Exact colours, when the built-in effects cannot show any other. */
  palette?: readonly Rgb[];
  /** The keyboard has built-in effects only: no solid or per-key colours from the computer. */
  effectsOnly?: boolean;
  /** Keys can only be on or off: all lit keys show the same colour. */
  keysShareColor?: boolean;
}

/** Ids below this belong to `DirectEffect`. */
export const FIRST_BUILT_IN = 100;

const SIZE_NAME: Record<AnsiSize, string> = {
  '60': '60%',
  '65': '65%',
  tkl: 'TKL',
  full: 'full size',
  compact99: '96%',
};

export const DirectEffect = { KEYBOARD: 0, SOLID: 1, PER_KEY: 2 } as const;

const OFF: Rgb = { r: 0, g: 0, b: 0 };

interface Mirror {
  rgb: RgbConfig;
  perKey: PerKeyRgb;
}

/** One open connection: who controls the lighting, and what was last shown successfully. */
interface Link {
  readonly transport: HidTransport;
  readonly alive: KeepAlive;
  controlled: boolean;
  /** Taking the lighting was at least tried, so it is given back when the connection closes. */
  touched: boolean;
  frame: Rgb[];
}

export abstract class DirectLightingDriver extends BaseKeyboardDriver {
  readonly protocolId: string;
  readonly transport: TransportMode;
  private readonly layout: KeyboardLayout;
  private link: Link | null = null;
  /** Connecting, frames and refreshes run one at a time, so none can reach another connection. */
  private readonly queue = new Mutex();
  /** Counts connects and disconnects: a connection that opens too late is closed again. */
  private turn = 0;

  constructor(
    protected readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    protected readonly spec: DirectSpec,
    private readonly opts: {
      store: StateStore;
      open: (i: HidInterfaceInfo) => Promise<HidTransport>;
    },
  ) {
    super();
    this.protocolId = spec.protocolId;
    this.transport = group.transportHint;
    const index = new Map<string, number>();
    spec.leds.forEach((n, i) => n && !index.has(n) && index.set(n, i));
    this.layout =
      spec.layout ??
      ansiLayout({
        id: spec.protocolId,
        name: `${spec.model} (ANSI ${SIZE_NAME[spec.size]})`,
        size: spec.size,
        rightMods: spec.rightMods ?? 'fn',
        light: (n) => index.get(n) ?? null,
        source: spec.source,
      });
  }

  /** Takes the lighting from the keyboard's own effects (sent once before the first frame). */
  protected abstract takeControl(): Promise<void>;
  /** Sends a full frame: `frame[i]` is the colour of LED slot i. Must not change `frame`. */
  protected abstract sendFrame(frame: Rgb[]): Promise<void>;
  /** Gives the lighting back to the keyboard (only called when `spec.canRelease`). */
  protected releaseControl(): Promise<void> {
    return Promise.reject(
      new ProtocolError('This keyboard has no command to take its lighting back; unplug it.'),
    );
  }

  /** Starts one of `spec.effects`; `c` is already limited to the ranges of the effect list. */
  protected sendEffect(c: RgbConfig): Promise<void> {
    return Promise.reject(new ProtocolError(`Effect ${c.effect} is not offered.`));
  }

  /** The open transport. Ask for it before every report: it is gone once disconnected. */
  protected tr(): HidTransport {
    return this.live().transport;
  }

  private live(): Link {
    if (!this.link) throw new ProtocolError('Not connected');
    return this.link;
  }

  private get key(): string {
    const id = this.group.identity;
    return `${this.spec.protocolId}/${id.vendorId.toString(16)}:${id.productId.toString(16)}`;
  }

  async connect(): Promise<void> {
    const closed = this.disconnect();
    const { turn } = this;
    await closed;
    await this.queue.run(async () => {
      if (turn !== this.turn) return;
      const transport = await this.opts.open(this.iface);
      if (turn !== this.turn) return void (await transport.close().catch(() => undefined));
      const repeat = () => this.sendFrame(link.frame);
      const link: Link = {
        transport,
        alive: new KeepAlive(transport, repeat, this.spec.keepAliveMs, this.queue),
        controlled: false,
        touched: false,
        frame: [],
      };
      this.link = link;
    });
  }

  /** Cuts a running frame short, unless the lighting has to be given back: that comes last. */
  async disconnect(): Promise<void> {
    this.turn++;
    const { link } = this;
    if (!link) return;
    if (this.spec.releaseOnDisconnect && link.touched)
      await this.queue.run(async () => {
        // Stopped before the queue moves on, so a change that waits in it is not sent any more.
        if (this.link === link && link.touched) await this.releaseControl().catch(() => undefined);
        link.alive.stop();
      });
    if (this.link === link) this.link = null;
    link.alive.stop();
    await link.transport.close().catch(() => undefined);
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const back = this.spec.canRelease
      ? 'it shows its own lighting again when unplugged or when you choose “Keyboard’s own lighting”'
      : this.spec.keepAliveMs
        ? 'it shows its own lighting again when you disconnect or close OpenKey'
        : 'unplug it to see its own lighting again (no command gives it back)';
    const note = this.spec.effectsOnly
      ? 'The keyboard keeps the effect but cannot report it; OpenKey shows what it last sent.'
      : this.spec.effects
        ? 'Built-in effects run in the keyboard. Solid and per-key colours are shown until another effect is chosen or the keyboard is unplugged. OpenKey shows what it last sent.'
        : `Not stored by the keyboard: ${back}. OpenKey shows what it last sent.`;
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'USB identity',
    });
    c.rgb = configurable('mirror', true, this.spec.evidence, {
      safety: this.spec.effects ? SafetyLevel.SAFE_PERSISTENT : SafetyLevel.SAFE_VOLATILE,
      source: this.spec.source,
      note,
    });
    if (!this.spec.effectsOnly)
      c.perKeyRgb = configurable('mirror', true, this.spec.evidence, {
        safety: SafetyLevel.SAFE_VOLATILE,
        source: this.spec.source,
        value: `${this.layout.keys.filter((k) => k.light !== null).length} keys`,
        note: this.spec.keysShareColor ? `All lit keys show the same colour. ${note}` : note,
      });
    for (const f of ['keymap', 'macros'] as const)
      c[f] = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.UNKNOWN,
        note: 'Only the lighting protocol of this keyboard is public.',
      });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return {
      model: this.spec.model,
      profileId: this.key.replace('/', '-'),
      identity: this.group.identity,
      firmware: {
        version: null,
        source: 'not reported by this protocol',
        confidence: Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.spec.protocolId, name: this.spec.protocolName },
      battery: null,
      fields: [],
    };
  }

  override getRgbEffects(): EffectCatalog {
    const none = { color: false, colorful: false, brightness: false, speed: false, direction: [] };
    return {
      effects: [
        ...(this.spec.canRelease
          ? [{ id: DirectEffect.KEYBOARD, name: 'Keyboard’s own lighting', controls: none }]
          : []),
        ...(this.spec.effectsOnly
          ? []
          : [
              {
                id: DirectEffect.SOLID,
                name: 'Solid colour',
                controls: { ...none, color: true, brightness: true },
              },
              { id: DirectEffect.PER_KEY, name: 'Per-key colours', controls: none },
            ]),
        ...(this.spec.effects ?? []),
      ],
      brightness: this.spec.brightness ?? { min: 0, max: 10 },
      speed: this.spec.speed ?? { min: 0, max: 0 },
      ...(this.spec.palette ? { palette: this.spec.palette } : {}),
      ...(this.spec.effectsOnly ? {} : { customEffect: DirectEffect.PER_KEY }),
      ...(this.spec.keysShareColor ? { keysShareColor: true } : {}),
    };
  }

  private async mirror(): Promise<Mirror> {
    return (
      (await this.opts.store.get<Mirror>(this.key)) ?? {
        rgb: {
          effect: this.spec.canRelease
            ? DirectEffect.KEYBOARD
            : (this.spec.effects?.[0]?.id ?? DirectEffect.SOLID),
          color: { r: 255, g: 255, b: 255 },
          colorful: false,
          brightness: this.spec.brightness?.max ?? 10,
          speed: Math.round(((this.spec.speed?.min ?? 0) + (this.spec.speed?.max ?? 0)) / 2),
          direction: 'right',
        },
        perKey: {},
      }
    );
  }

  private release(link: Link): Promise<void> {
    return link.alive.run(async () => {
      await this.releaseControl();
      link.controlled = false;
      link.touched = false;
      link.alive.holding = false;
    });
  }

  /** The keyboard runs the effect itself, so a frame needs the lighting taken again. */
  private builtIn(link: Link, c: RgbConfig): Promise<void> {
    return link.alive.run(async () => {
      link.alive.holding = false;
      link.controlled = false;
      await this.sendEffect(c);
      link.touched = false;
    });
  }

  private show(link: Link, colorOf: (i: number) => Rgb): Promise<void> {
    // Copied now: the caller may reuse its colours before this frame is refreshed.
    const frame = this.spec.leds.map((_, i) => ({ ...colorOf(i) }));
    return link.alive.run(async () => {
      if (!link.controlled) {
        link.touched = true;
        await this.takeControl();
        link.controlled = true;
      }
      await this.sendFrame(frame);
      link.frame = frame;
      link.alive.holding = true;
    });
  }

  /** Slots without a key stay off in per-key mode, also when a colour map names them. */
  private keyColour(colors: PerKeyRgb, i: number): Rgb {
    return (this.spec.leds[i] ? colors[i] : undefined) ?? OFF;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    return (await this.mirror()).rgb;
  }

  override async setRgbConfig(wanted: RgbConfig): Promise<void> {
    const link = this.live();
    const m = await this.mirror();
    const { brightness, speed } = this.getRgbEffects();
    const within = (v: number, o: { min: number; max: number }) =>
      Math.max(o.min, Math.min(o.max, Math.round(v)));
    const c = {
      ...wanted,
      brightness: within(wanted.brightness, brightness),
      speed: within(wanted.speed, speed),
    };
    if (this.spec.effects?.some((e) => e.id === c.effect)) {
      await this.builtIn(link, c);
    } else if (c.effect === DirectEffect.KEYBOARD && this.spec.canRelease) {
      await this.release(link);
    } else if (c.effect === DirectEffect.SOLID && !this.spec.effectsOnly) {
      const k = c.brightness / brightness.max;
      const col = {
        r: Math.round(c.color.r * k),
        g: Math.round(c.color.g * k),
        b: Math.round(c.color.b * k),
      };
      const extras = this.spec.solidExtras ?? [];
      await this.show(link, (i) => (this.spec.leds[i] || extras.includes(i) ? col : OFF));
    } else if (c.effect === DirectEffect.PER_KEY && !this.spec.effectsOnly) {
      await this.show(link, (i) => this.keyColour(m.perKey, i));
    } else throw new ProtocolError(`Effect ${c.effect} is not offered.`);
    await this.opts.store.set(this.key, { ...m, rgb: c });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    return (await this.mirror()).perKey;
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    if (this.spec.effectsOnly) throw new ProtocolError('This keyboard has no per-key colours.');
    await this.show(this.live(), (i) => this.keyColour(colors, i));
    const m = await this.mirror();
    await this.opts.store.set(this.key, {
      perKey: colors,
      rgb: { ...m.rgb, effect: DirectEffect.PER_KEY },
    });
  }
}
