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
import { LoggingTransport } from '@openkey/hid';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { toIso } from '../common/iso.js';
import { ledSlots } from '../common/led-table.js';
import { Mutex } from '../common/mutex.js';
import { ADAPTER_API_VERSION } from '../../registry.js';
import type { ProbeContext, ProbeResult, ProtocolDefinition } from '../../registry.js';
import { REPORT_ID, USAGE_PAGE, channel, frame } from './protocol.js';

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
export const EVISION_V2_PROTOCOL_ID = 'evision-v2';
export const V2Cmd = {
  BEGIN: 0x01,
  END: 0x02,
  CAPABILITIES: 0x03,
  READ_CONFIG: 0x05,
  WRITE_CONFIG: 0x06,
  READ_COLOURS: 0x0a,
  WRITE_COLOURS: 0x0b,
} as const;

const DATA_BYTES = 56;
const PROFILE_BYTES = 0x40;
const MODE_BYTES = 18;
const SURMOUNT = 0x11;
const VERTICAL = 0x0c;
const CUSTOM = 0x14;
const SURMOUNT_COLOUR = 0x11;
const COLOUR_SET = 0x19;
const SOURCE = 'OpenRGB EVisionV2KeyboardController (GPL-2.0, facts only)';

const wave: Direction[] = ['left', 'right'];
/** [mode, name, colour, speed, directions]. */
const EFFECTS: readonly [number, string, boolean, boolean, Direction[]][] = [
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
  [CUSTOM, 'Custom (per-key colours)', false, false, []],
];

interface V2Board {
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

export const v2Board = (vendorId: number, productId: number) =>
  V2_BOARDS.find((b) => b.vendorId === vendorId && b.productId === productId);

function v2Layout(board: V2Board): KeyboardLayout {
  const slots = ledSlots(board.leds, 126);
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

/** One request at a time; the answer carries the checksum, command and offset of its request. */
class V2Session {
  private readonly queue = new Mutex();
  private slots = 0;

  constructor(private readonly t: HidTransport) {}

  private async query(cmd: number, offset: number, size: number, data: ArrayLike<number> = []) {
    const request = frame(cmd, size, offset, data);
    this.t.drainInput();
    await this.t.sendOutputReport(REPORT_ID, request);
    for (let tries = 0; tries < 8; tries++) {
      const r = await this.t.readInputReport(500);
      if (!r) break;
      if (r.length < 7 || [0, 1, 2, 4, 5].some((i) => r[i] !== request[i])) continue;
      if (r[6]) throw new ProtocolError(`The keyboard refused command ${cmd} (code ${r[6]}).`);
      const end = 7 + r[3]!;
      if (r[3]! > size) throw new ProtocolError('The keyboard sent more data than requested.');
      if (r.length < end) throw new ProtocolError('The keyboard sent an incomplete answer.');
      return r.slice(7, end);
    }
    throw new ProtocolError(`The keyboard did not answer command ${cmd}.`);
  }

  private async readAll(cmd: number, offset: number, size: number): Promise<Uint8Array> {
    const out = new Uint8Array(size);
    for (let at = 0; at < size;) {
      const part = await this.query(cmd, offset + at, Math.min(DATA_BYTES, size - at));
      if (!part.length) throw new ProtocolError('The keyboard returned no data.');
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  private async writeAll(cmd: number, offset: number, data: Uint8Array): Promise<void> {
    for (let at = 0; at < data.length; at += DATA_BYTES) {
      const part = data.subarray(at, at + DATA_BYTES);
      await this.query(cmd, offset + at, part.length, part);
    }
  }

  /** Number of LED slots; also proves that this is a second-generation EVision keyboard. */
  identify(): Promise<number> {
    return this.queue.run(async () => {
      // One request, exactly as declared in the probe plan; a shorter answer is not followed up.
      const c = await this.query(V2Cmd.CAPABILITIES, 0, 7);
      // A colour set is 512 bytes: more than 170 LEDs would run into the next set.
      if (c.length < 7 || c[0] !== 0xaa || c[1] !== 0x55 || !c[5] || c[5] > 170)
        throw new ProtocolError('Not a second-generation EVision keyboard.');
      return (this.slots = c[5]!);
    });
  }

  /** Resolves when no request is running, so a transaction is never cut off before its end. */
  idle(): Promise<void> {
    return this.queue.run(async () => undefined);
  }

  /** The active profile. An invalid selector counts as 0 and, like in the reference, is repaired. */
  private async profile(repair = false): Promise<number> {
    const [p] = await this.readAll(V2Cmd.READ_CONFIG, 0, 1);
    if (p! <= 2) return p!;
    if (repair) await this.writeAll(V2Cmd.WRITE_CONFIG, 0, Uint8Array.of(0));
    return 0;
  }

  private async readMode(base: number) {
    const mode = await this.readAll(V2Cmd.READ_CONFIG, base, MODE_BYTES);
    const [set] = await this.readAll(V2Cmd.READ_CONFIG, base + COLOUR_SET, 1);
    return { mode, set: set! > 9 ? 0 : set! };
  }

  read(): Promise<{ profile: number; mode: Uint8Array; set: number; colours: Uint8Array }> {
    return this.queue.run(async () => {
      const profile = await this.profile();
      const at = await this.readMode(1 + profile * PROFILE_BYTES);
      const colours = await this.readAll(V2Cmd.READ_COLOURS, 512 * at.set, 3 * this.slots);
      return { profile, ...at, colours };
    });
  }

  /** Reads the active profile, changes it with `edit`, stores it and checks the stored effect. */
  change(edit: (mode: Uint8Array, colours: Uint8Array) => { colours: boolean }): Promise<void> {
    return this.queue.run(async () => {
      let written: { base: number; effect: number } | undefined;
      try {
        await this.query(V2Cmd.BEGIN, 0, 0);
        const base = 1 + (await this.profile(true)) * PROFILE_BYTES;
        const { mode, set } = await this.readMode(base);
        const colours = await this.readAll(V2Cmd.READ_COLOURS, 512 * set, 3 * this.slots);
        if (edit(mode, colours).colours)
          await this.writeAll(V2Cmd.WRITE_COLOURS, 512 * set, colours);
        await this.writeAll(V2Cmd.WRITE_CONFIG, base, mode);
        if (mode[0] === CUSTOM)
          await this.writeAll(V2Cmd.WRITE_CONFIG, base + COLOUR_SET, Uint8Array.of(set));
        written = { base, effect: mode[0]! };
      } finally {
        // Also after a failed begin: the keyboard may have accepted it although no answer arrived.
        const end = this.query(V2Cmd.END, 0, 0);
        await (written ? end : end.catch(() => undefined));
      }
      const [stored] = await this.readAll(V2Cmd.READ_CONFIG, written.base, 1);
      if (stored !== written.effect)
        throw new ProtocolError('The keyboard accepted the change but kept another effect.');
    });
  }
}

export class EVisionV2Driver extends BaseKeyboardDriver {
  readonly protocolId = EVISION_V2_PROTOCOL_ID;
  readonly transport: TransportMode;
  private readonly layout: KeyboardLayout;
  private t: HidTransport | null = null;
  private session: V2Session | null = null;
  private slots = 0;

  constructor(
    private readonly group: HidDeviceGroup,
    private readonly iface: HidInterfaceInfo,
    private readonly board: V2Board,
    private readonly open: (i: HidInterfaceInfo) => Promise<HidTransport>,
  ) {
    super();
    this.transport = group.transportHint;
    this.layout = v2Layout(board);
  }

  async connect(): Promise<void> {
    this.t = await this.open(this.iface);
    const session = new V2Session(this.t);
    this.slots = await session.identify();
    if (this.layout.keys.some((k) => k.light! >= this.slots))
      throw new ProtocolError(
        `The keyboard reports ${this.slots} LEDs, fewer than the map of the ${this.board.model}.`,
      );
    this.session = session;
  }

  async disconnect(): Promise<void> {
    const { t, session } = this;
    this.t = this.session = null;
    await session?.idle();
    await t?.close().catch(() => undefined);
  }

  private live(): V2Session {
    if (!this.session) throw new ProtocolError('Not connected');
    return this.session;
  }

  getLayout(): KeyboardLayout {
    return this.layout;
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
      value: `${this.layout.keys.length} keys`,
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
      model: this.board.model,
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
      effects: EFFECTS.map(([id, name, color, speed, direction]) => ({
        id,
        name,
        controls: { color, colorful: color, brightness: true, speed, direction },
      })),
      brightness: { min: 0, max: 4 },
      speed: { min: 0, max: 5 },
      customEffect: CUSTOM,
    };
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const { mode } = await this.live().read();
    const [effect, brightness, speed, direction, random, r, g, b] = mode as unknown as number[];
    const flat: Direction[] = effect === VERTICAL ? ['down', 'up'] : ['right', 'left'];
    return {
      effect: effect!,
      brightness: Math.min(4, brightness!),
      speed: 5 - Math.min(5, speed!),
      direction: flat[direction ? 1 : 0]!,
      colorful: random !== 0,
      color: { r: r!, g: g!, b: b! },
    };
  }

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    if (!EFFECTS.some(([id]) => id === c.effect))
      throw new ProtocolError(`Effect ${c.effect} is not offered.`);
    const level = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));
    await this.live().change((mode) => {
      const wasSurmount = mode[0] === SURMOUNT;
      mode.set([
        c.effect,
        level(c.brightness, 4),
        5 - level(c.speed, 5),
        c.direction === 'left' || c.direction === 'up' ? 1 : 0,
        c.colorful ? 0xff : 0,
        c.color.r,
        c.color.g,
        c.color.b,
        0,
      ]);
      if (!(wasSurmount && c.effect === SURMOUNT)) mode[SURMOUNT_COLOUR] = 0;
      return { colours: false };
    });
  }

  override async getPerKeyRgb(): Promise<PerKeyRgb> {
    const { colours } = await this.live().read();
    return Object.fromEntries(
      this.layout.keys.map(({ light }) => {
        const [r, g, b] = colours.subarray(light! * 3, light! * 3 + 3);
        return [light!, { r: r!, g: g!, b: b! }];
      }),
    );
  }

  /** Writes the keyboard's current colour set and shows it. LEDs without a key keep their colour. */
  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    await this.live().change((mode, colours) => {
      for (const { light } of this.layout.keys) {
        const c = colors[light!] ?? { r: 0, g: 0, b: 0 };
        colours.set([c.r, c.g, c.b], light! * 3);
      }
      mode[0] = CUSTOM;
      mode[SURMOUNT_COLOUR] = 0;
      return { colours: true };
    });
  }
}

const boardOf = (g: { identity: { vendorId: number; productId: number } }) =>
  v2Board(g.identity.vendorId, g.identity.productId);

export const evisionV2Protocol: ProtocolDefinition = {
  apiVersion: ADAPTER_API_VERSION,
  id: EVISION_V2_PROTOCOL_ID,
  manifest: {
    version: '0.1.0',
    status: 'community',
    transports: { input: ['usb'], configuration: ['usb'] },
    verification:
      'Implemented from OpenRGB facts and tested against a simulator. OpenKey has not tested hardware.',
    safety:
      'Reads and writes the lighting part of the active profile and one stored colour set. Every packet must be acknowledged, and the stored effect is read back after each change.',
    provenance: [
      { source: 'public-reverse-engineering', reference: SOURCE, status: Evidence.INFERRED },
    ],
    license: 'MIT',
    limitations: [
      'Lighting only; key maps and macros are not documented.',
      'The logo and edge lights keep their settings.',
    ],
    fixtures: [],
    verifiedIdentities: [],
  },
  name: 'EVision keyboard firmware, second generation (Endorfy Omnis, KeebMonkey WK870)',
  family: EVISION_V2_PROTOCOL_ID,
  priority: 43,
  supportedDevices: V2_BOARDS.map((b) => b.model).join(', '),
  supportedFirmware: 'EVision second-generation keyboard firmware (usage page FF1C)',
  requiredUsagePages: [USAGE_PAGE],
  requiredReports: ['FF1C output and input id 4 63B'],
  evidence: [SOURCE],
  probePlan: {
    operations: [
      {
        level: 'handshake',
        op: 'output',
        collection: 'FF1C',
        reportId: REPORT_ID,
        payloadPrefix: '0A 00 03 07',
        purpose: 'Read the capabilities (command 03): marker AA 55 and the number of LEDs.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
      {
        level: 'handshake',
        op: 'input-read',
        collection: 'FF1C',
        reportId: REPORT_ID,
        payloadPrefix: '',
        purpose: 'Read the answer.',
        effect: 'none',
        evidence: Evidence.INFERRED,
      },
    ],
    autoConsent: (g) =>
      boardOf(g)
        ? { auto: true, reason: 'OpenRGB sends the same read to this USB identity' }
        : { auto: false, reason: 'not a listed second-generation EVision identity' },
  },
  match(group) {
    const rejections = [
      ...(channel(group) ? [] : ['no FF1C collection with output report 4 (63 B)']),
      ...(boardOf(group) ? [] : ['USB identity not in the second-generation EVision list']),
    ];
    const ok = !rejections.length;
    return {
      applicable: ok,
      score: ok ? 60 : 0,
      reasons: ok ? ['FF1C output report 4 (63 B)', 'USB identity in OpenRGB’s list'] : [],
      rejections,
    };
  },
  async probe(ctx: ProbeContext): Promise<ProbeResult> {
    const iface = channel(ctx.group);
    const board = boardOf(ctx.group);
    const none = { confidence: Evidence.HYPOTHESIS, steps: [], facts: {} };
    if (!iface || !board)
      return { ...none, status: 'fail', summary: 'Not a second-generation EVision keyboard' };
    if (ctx.level !== 'handshake')
      return { ...none, status: 'skipped', summary: `Listed as ${board.model}; not asked yet` };
    const t = await ctx.open(iface);
    try {
      const slots = await new V2Session(t).identify();
      return {
        status: 'pass',
        confidence: Evidence.INFERRED,
        summary: `${board.model}: answered the capability read (${slots} LED slots)`,
        steps: [{ name: 'capabilities (0x03)', status: 'pass', detail: `AA 55, ${slots} LEDs` }],
        facts: { model: board.model, ledSlots: slots },
        identified: true,
      };
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      return {
        ...none,
        status: 'fail',
        summary: 'No valid answer to the capability read',
        steps: [{ name: 'capabilities (0x03)', status: 'fail', detail }],
      };
    } finally {
      await t.close().catch(() => undefined);
    }
  },
  async createDriver(group, opts) {
    const iface = channel(group);
    const board = boardOf(group);
    if (!iface || !board) throw new Error('Not a second-generation EVision keyboard');
    return new EVisionV2Driver(
      group,
      iface,
      board,
      async (i) => new LoggingTransport(await group.openInterface(i), opts.log),
    );
  },
};
