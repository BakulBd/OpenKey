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
  Direction,
  EffectCatalog,
  KeyboardLayout,
  PerKeyRgb,
  RgbConfig,
  TransportMode,
} from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import type { AnsiSize } from '@openkey/devices';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { toIso } from '../common/iso.js';
import { ledSlots } from '../common/led-table.js';
import { HIVE, HIVE_SLOTS } from './constants.js';
import { CLASSIC, SURMOUNT, SURMOUNT_COLOUR, V2Session } from './v2-session.js';
import type { V2Dialect } from './v2-session.js';

export const EVISION_V2_PROTOCOL_ID = 'evision-v2';

/**
 * Second-generation EVision firmware. Facts from OpenRGB Controllers/EVisionKeyboardController/
 * EVisionV2KeyboardController (GPL-2.0; facts only):
 *
 * - same channel, packet layout and checksum as the first generation (protocol.ts);
 * - every packet is answered with the same checksum, command and offset, an error code in byte 7
 *   (0 = accepted) and up to 56 data bytes, so settings can be read back;
 * - 0x03 capabilities: `AA 55 …`, byte 5 = number of LED slots;
 * - 0x05/0x06 read/write the configuration: offset 0 = profile 0–2, each profile 64 bytes from
 *   offset 1: mode, brightness 0–4, speed 5 (slow) – 0 (fast), direction (1 left/up, 0 right/down),
 *   random colours, R, G, B … 0x11 Surmount colour, 0x19 custom colour set;
 * - 0x0A/0x0B read/write a stored colour set (0–9) at offset 512 × set, R G B per LED slot;
 * - writes are wrapped in 0x01 begin and 0x02 end.
 */
const VERTICAL = 0x0c;
export const SOURCE = 'OpenRGB EVisionV2KeyboardController (GPL-2.0, facts only)';

const wave: Direction[] = ['left', 'right'];
/** [mode, name, colour, speed, directions]. */
export type V2Effect = readonly [
  mode: number,
  name: string,
  color: boolean,
  speed: boolean,
  direction: Direction[],
];
const EFFECTS: readonly V2Effect[] = [
  [0x06, 'Static', true, false, []],
  [0x05, 'Breathing', true, true, []],
  [0x04, 'Spectrum cycle', false, true, []],
  [0x02, 'Colour wave', true, true, wave],
  [0x01, 'Colour wave, short', true, true, wave],
  [0x03, 'Colour wheel', true, true, wave],
  [0x07, 'Reactive', true, true, []],
  [0x08, 'Reactive ripple', true, true, []],
  [0x09, 'Reactive line', true, true, []],
  [0x0a, 'Starlight', true, true, []],
  [0x0f, 'Starlight, slow', true, true, []],
  [0x0b, 'Blooming', false, true, []],
  [VERTICAL, 'Rainbow wave, vertical', false, true, ['up', 'down']],
  [0x0d, 'Hurricane', true, true, []],
  [0x0e, 'Accumulate', true, true, []],
  [0x10, 'Visor', true, true, []],
  [SURMOUNT, 'Surmount (keeps its own colour)', false, false, []],
  [0x12, 'Rainbow circle', false, false, wave],
  [CLASSIC.custom, 'Custom (per-key colours)', false, false, []],
];

/** A board whose LED numbers are written down here. */
export interface V2Board {
  vendorId: number;
  productId: number;
  model: string;
  size: AnsiSize;
  iso?: boolean;
  /** Right of the space bar: Alt, Win, Fn, Ctrl instead of Alt, Fn, Menu, Ctrl. */
  winFn?: boolean;
  leds: string;
}

export const V2_BOARDS: readonly V2Board[] = [
  {
    vendorId: 0x3299,
    productId: 0x0012,
    model: 'Endorfy Omnis',
    size: 'full',
    leds: String.raw`Esc=0 F1=2 F2=3 F3=4 F4=5 F5=6 F6=7 F7=8 F8=9 F9=10 F10=11 F11=12 F12=13 PrtSc=14 ScrLk=15 Pause=16
      ${'`'}=21 1=22 2=23 3=24 4=25 5=26 6=27 7=28 8=29 9=30 0=31 -=32 ==33 Backspace=34 Ins=35 Home=36 PgUp=37
      NumLock=38 KP/=39 KP*=40 KP-=41
      Tab=42 Q=43 W=44 E=45 R=46 T=47 Y=48 U=49 I=50 O=51 P=52 [=53 ]=54 \=55 Del=56 End=57 PgDn=58
      KP7=59 KP8=60 KP9=61 KP+=62
      Caps=63 A=64 S=65 D=66 F=67 G=68 H=69 J=70 K=71 L=72 ;=73 '=74 Enter=76 KP4=80 KP5=81 KP6=82
      LShift=84 Z=86 X=87 C=88 V=89 B=90 N=91 M=92 ,=93 .=94 /=95 RShift=97 Up=99
      KP1=101 KP2=102 KP3=103 KPEnter=104
      LCtrl=105 LWin=106 LAlt=107 Space=111 RAlt=115 Fn=116 Menu=117 RCtrl=118 Left=119 Down=120 Right=121
      KP0=123 KP.=124`,
  },
  {
    vendorId: 0x320f,
    productId: 0x5041,
    model: 'BYGG CSB-ICL01 (EVision 320F:5041)',
    size: 'full',
    iso: true,
    winFn: true,
    leds: String.raw`Esc=0 F1=12 F2=18 F3=24 F4=30 F5=36 F6=42 F7=48 F8=54 F9=60 F10=66 F11=72 F12=78
      PrtSc=84 ScrLk=90 Pause=96
      ${'`'}=1 1=7 2=13 3=19 4=25 5=31 6=37 7=43 8=49 9=55 0=61 -=67 ==73 Backspace=79 Ins=85 Home=91 PgUp=97
      NumLock=103 KP/=109 KP*=115 KP-=121
      Tab=2 Q=8 W=14 E=20 R=26 T=32 Y=38 U=44 I=50 O=56 P=62 [=68 ]=74 Del=86 End=92 PgDn=98
      KP7=104 KP8=110 KP9=116 KP+=122
      Caps=3 A=9 S=15 D=21 F=27 G=33 H=39 J=45 K=51 L=57 ;=63 '=69 ISO#=75 Enter=81 KP4=105 KP5=111 KP6=117
      LShift=4 ISO\=10 Z=16 X=22 C=28 V=34 B=40 N=46 M=52 ,=58 .=64 /=70 RShift=82 Up=94
      KP1=106 KP2=112 KP3=118 KPEnter=124
      LCtrl=5 LWin=11 LAlt=17 Space=41 RAlt=65 RWin=71 Fn=77 RCtrl=83 Left=89 Down=95 Right=101
      KP0=113 KP.=119`,
  },
  {
    vendorId: 0x320f,
    productId: 0x50f6,
    model: 'KeebMonkey WK870',
    size: 'tkl',
    leds: String.raw`Esc=0 F1=8 F2=16 F3=24 F4=32 F5=40 F6=48 F7=56 F8=64 F9=72 F10=80 F11=88 F12=96
      ${'`'}=1 1=9 2=17 3=25 4=33 5=41 6=49 7=57 8=65 9=73 0=81 -=89 ==97 Backspace=105 Ins=113 Home=121 PgUp=115
      Tab=2 Q=10 W=18 E=26 R=34 T=42 Y=50 U=58 I=66 O=74 P=82 [=90 ]=98 \=106 Del=114 End=122 PgDn=123
      Caps=3 A=11 S=19 D=27 F=35 G=43 H=51 J=59 K=67 L=75 ;=83 '=91 Enter=107
      LShift=4 Z=20 X=28 C=36 V=44 B=52 N=60 M=68 ,=76 .=84 /=92 RShift=108 Up=116
      LCtrl=5 LWin=13 LAlt=21 Space=45 RAlt=77 Fn=101 Left=109 Down=117 Right=125`,
  },
];

// The Hive shares its USB numbers with a keyboard using a different protocol.
export function v2Board(vendorId: number, productId: number, productName = '') {
  if (vendorId === HIVE.vendorId && productId === HIVE.productId)
    return /kreo/i.test(productName) ? HIVE : undefined;
  return V2_BOARDS.find((b) => b.vendorId === vendorId && b.productId === productId);
}

export function v2Layout(board: V2Board): KeyboardLayout {
  const slots = ledSlots(board.leds, board === HIVE ? HIVE_SLOTS : 126);
  const light = (id: string) => {
    const i = slots.indexOf(id);
    return i < 0 ? null : i;
  };
  const layout = ansiLayout({
    id: `evision-v2-${board.productId.toString(16).padStart(4, '0')}`,
    name: `${board.model} (${board.iso ? 'ISO' : 'ANSI'})`,
    size: board.size,
    rightMods: board.winFn ? 'win' : 'fn',
    light: (id) => light(board.winFn && id === 'Menu' ? 'Fn' : id),
    source: SOURCE,
  });
  if (board.iso) toIso(layout, light);
  const menu = layout.keys.find((k) => k.id === 'Menu');
  if (board.winFn && menu) Object.assign(menu, { id: 'Fn', label: 'Fn', usage: 0 });
  // Positions without an LED in the source are not keys of these boards.
  layout.keys = layout.keys.filter((k) => k.light !== null);
  return layout;
}

export class EVisionV2Driver extends BaseKeyboardDriver {
  readonly protocolId = EVISION_V2_PROTOCOL_ID;
  readonly transport: TransportMode;
  protected session: V2Session | null = null;
  protected slots = 0;
  protected readonly effects: readonly V2Effect[] = EFFECTS;
  protected readonly maxSpeed: number = 5;
  /** What the direction byte holds for left and up. */
  protected readonly turned: number = 1;
  private t: HidTransport | null = null;

  constructor(
    protected readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly model: string,
    protected layout: KeyboardLayout,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
    protected readonly dialect: V2Dialect = CLASSIC,
    link: TransportMode = group.transportHint,
  ) {
    super();
    this.transport = link;
  }

  async connect(): Promise<void> {
    this.t = await this.open(this.iface);
    const session = new V2Session(this.t, this.dialect);
    const info = await session.info();
    this.slots = info.slots;
    await this.prepare(session, info.macroBytes);
    this.session = session;
  }

  /** Makes sure that the key picture fits the keyboard that answered. */
  protected async prepare(_session: V2Session, _macroBytes: number): Promise<void> {
    if (this.layout.keys.some((k) => (k.light ?? 0) >= this.slots))
      throw new ProtocolError(
        `The keyboard reports ${this.slots} LEDs, fewer than the map of the ${this.model}.`,
      );
  }

  async disconnect(): Promise<void> {
    const { t, session } = this;
    this.t = this.session = null;
    await session?.idle();
    await t?.close().catch(() => undefined);
  }

  protected live(): V2Session {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  getLayout(): KeyboardLayout {
    return this.layout;
  }

  /** Keys with a light of their own, and its number. */
  protected lit(): number[] {
    return this.layout.keys.flatMap((k) => (k.light === null ? [] : [k.light]));
  }

  getCapabilities(): Capabilities {
    const c = emptyCapabilities();
    const stored = {
      safety: SafetyLevel.SAFE_PERSISTENT,
      source: SOURCE,
      note: 'Stored by the keyboard and read back after writing.',
    };
    c.deviceInfo = feature(FeatureStatus.READ_ONLY, {
      read: 'device',
      confidence: Evidence.OBSERVED,
      source: 'capabilities (0x03)',
    });
    c.rgb = configurable('device', true, Evidence.INFERRED, stored);
    c.perKeyRgb = configurable('device', true, Evidence.INFERRED, {
      ...stored,
      value: `${this.lit().length} keys`,
    });
    for (const f of ['keymap', 'macros'] as const)
      c[f] = feature(FeatureStatus.NOT_YET_REVERSE_ENGINEERED, {
        confidence: Evidence.UNKNOWN,
        note: 'Only the lighting protocol of this keyboard is public.',
      });
    return c;
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const id = this.group.identity;
    return {
      model: this.model,
      profileId: `evision-v2-${id.vendorId.toString(16)}:${id.productId.toString(16)}`,
      identity: id,
      firmware: {
        version: null,
        source: 'not reported by this protocol',
        confidence: Evidence.UNKNOWN,
      },
      transport: this.transport,
      protocol: { id: this.protocolId, name: 'EVision keyboard firmware, second generation' },
      battery: null,
      fields: [
        {
          key: 'ledSlots',
          label: 'LED slots',
          value: String(this.slots),
          source: 'capabilities (0x03)',
          confidence: Evidence.INFERRED,
        },
      ],
    };
  }

  override getRgbEffects(): EffectCatalog {
    return {
      effects: this.effects.map(([id, name, color, speed, direction]) => ({
        id,
        name,
        controls: { color, colorful: color, brightness: true, speed, direction },
      })),
      brightness: { min: 0, max: 4 },
      speed: { min: 0, max: this.maxSpeed },
      customEffect: this.dialect.custom,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const { mode } = await this.live().read();
    const [effect, brightness, speed, direction, random, r, g, b] = mode as unknown as number[];
    const flat: Direction[] = effect === VERTICAL ? ['down', 'up'] : ['right', 'left'];
    return {
      effect: effect!,
      brightness: Math.min(4, brightness!),
      speed: this.maxSpeed - Math.min(this.maxSpeed, speed!),
      direction: flat[direction ? 1 : 0]!,
      colorful: random !== 0,
      color: { r: r!, g: g!, b: b! },
    };
  }

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    if (!this.effects.some(([id]) => id === c.effect))
      throw new ProtocolError(`Effect ${c.effect} is not offered.`);
    const level = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
    await this.live().change((mode) => {
      const wasSurmount = mode[0] === SURMOUNT;
      mode.set([
        c.effect,
        level(c.brightness, 4),
        this.maxSpeed - level(c.speed, this.maxSpeed),
        c.direction === 'left' || c.direction === 'up' ? this.turned : 0,
        c.colorful ? 0xff : 0,
        c.color.r,
        c.color.g,
        c.color.b,
        0,
      ]);
      if (!(wasSurmount && c.effect === SURMOUNT)) mode[SURMOUNT_COLOUR] = 0;
    });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const { colours } = await this.live().read(true);
    return Object.fromEntries(
      this.lit().map((light) => {
        const [r, g, b] = colours.subarray(light * 3, light * 3 + 3);
        return [light, { r: r!, g: g!, b: b! }];
      }),
    );
  }

  /** Writes the keyboard's current colour set and shows it. LEDs without a key keep their colour. */
  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    await this.live().change(
      (mode) => {
        mode[0] = this.dialect.custom;
        mode[SURMOUNT_COLOUR] = 0;
      },
      (colours) => {
        for (const light of this.lit()) {
          const c = colors[light] ?? { r: 0, g: 0, b: 0 };
          colours.set([c.r, c.g, c.b], light * 3);
        }
      },
    );
  }
}
