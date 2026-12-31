import {
  Evidence,
  ProtocolError,
  ReadbackMismatchError,
  capUsageName,
  travelScale,
  encodes,
} from '@openkey/core';
import type {
  Capabilities,
  DeviceInfo,
  EffectCatalog,
  KeyAction,
  KeyActionKind,
  KeyboardLayout,
  KeymapState,
  KeyTravel,
  LayerId,
  PhysicalKey,
} from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo, HidTransport } from '@openkey/hid';
import { buildSparkLinkPacket } from './codec.js';
import type { SparkLinkActuation, SparkLinkGlobalDb, SparkLinkReply } from './codec.js';
import {
  Kb2Cmd,
  Kb2KeyField,
  Kb2TouchMode,
  SLICE75,
  SLICE_SOURCE,
  SPARKLINK_CUSTOM_LIGHT_MODE,
  SPARKLINK_OFF_LIGHT_MODE,
} from './constants.js';
import { SparkLinkDriver, SparkLinkSession } from './driver.js';

/** The four key maps; the last three are active while a key with that layer is held. */
const LAYERS: readonly LayerId[] = ['base', 'fn', 'layer2', 'layer3'];

// Kinds of advanced key, in the lower half of the mode field.
const TAP_HOLD = 3;
const TOGGLE = 4;
const PAIRS = [8, 9];
const ADVANCED: Readonly<Record<number, string>> = {
  1: 'Dynamic keystroke',
  2: 'Three depths',
  5: 'On release',
  6: 'Macro',
  8: 'Key pair (SOCD)',
  9: 'Key pair (deeper key wins)',
};
/** Fields of an advanced key: its key codes, and the time in steps of 10 ms. */
const CODE_1 = 9;
const CODE_2 = 10;
const TIME = 19;

const MOUSE = {
  left: 0x7301,
  right: 0x7302,
  middle: 0x7303,
  'wheel-up': 0x7308,
  'wheel-down': 0x7309,
} as const;

/** Functions of the keyboard itself. 0xF1xx is left out: factory reset and calibration are there. */
const SPECIAL: readonly { code: number; label: string }[] = [
  { code: 0xf309, label: 'Lock the Windows key' },
  { code: 0xf317, label: 'Lighting on or off' },
  { code: 0xf310, label: 'Next lighting effect' },
  { code: 0xf32f, label: 'Previous lighting effect' },
  { code: 0xf311, label: 'Lighting direction' },
  { code: 0xf312, label: 'Lighting brighter' },
  { code: 0xf313, label: 'Lighting darker' },
  { code: 0xf314, label: 'Lighting faster' },
  { code: 0xf315, label: 'Lighting slower' },
];

/** Bytes that an answer with the lighting or the shared distances needs. */
const WHOLE: Readonly<Record<number, number>> = { [Kb2Cmd.PRGB]: 43, [Kb2Cmd.DB]: 9 };
/** Records in one packet of key fields. */
const RECORDS = 14;

/** The packets of the RK family, filled up and answered the way the Slice75 HE does it. */
export class SliceSession extends SparkLinkSession {
  protected override packet(cmd: number, payload: ArrayLike<number>): Uint8Array {
    let p = Uint8Array.from(payload);
    if (cmd === Kb2Cmd.CMD && p[1] === 0xff) p = p.slice(0, 3);
    if (cmd === Kb2Cmd.KEY) {
      const write = p[0] === 1;
      for (let i = 1; i < p.length; i += 4) {
        if (p[i] === 0xff) p.set(write ? [0, 0, 0, 0] : [0xff, 0xff, 0xff, 0], i);
        else if (write && p[i + 1]! <= Kb2KeyField.FN3 && p[i + 3] === 0xf1)
          throw new ProtocolError('OpenKey does not put factory reset or calibration on a key.');
      }
    }
    if (cmd !== Kb2Cmd.KRGB) return buildSparkLinkPacket(cmd, p);
    let end = p.length;
    while (end > 1 && p[end - 4] === 0xff) end -= 4;
    const packet = buildSparkLinkPacket(cmd, p.subarray(0, end));
    return packet.fill(0xff, 4 + end);
  }

  /** The first byte says 1 for a write, not that something went wrong. */
  protected override answers(cmd: number, p: ArrayLike<number>, { data }: SparkLinkReply): boolean {
    // Settings are written back as a whole, so a cut answer would store zeroes for what is missing.
    if (p[0] === 0 && data.length < (WHOLE[cmd] ?? 1))
      throw new ProtocolError('The keyboard’s answer was cut short.');
    // An answer that comes late names another question, or other keys.
    if (cmd === Kb2Cmd.CMD && data[1] !== p[0]) return false;
    if ((cmd === Kb2Cmd.DEFKEY || cmd === Kb2Cmd.KRGB) && data[1] !== p[1]) return false;
    if (cmd === Kb2Cmd.KEY) {
      if (data[1] !== p[1] || data[2] !== p[2]) return false;
      if (p[0] === 0 && data[0] === 1) return false;
    }
    if (data[0]! <= 1) return true;
    throw new ProtocolError(`The keyboard refused the change (error ${data[0]}).`);
  }
}

/** Widths of a 75 % board in key units; every other key is one wide. */
const WIDTHS = new Map([
  [0x2a, 2],
  [0x2b, 1.5],
  [0x31, 1.5],
  [0x39, 1.75],
  [0x28, 2.25],
  [0xe1, 2.25],
  [0xe5, 1.75],
  [0xe0, 1.25],
  [0xe2, 1.25],
  [0xe3, 1.25],
  [0x2c, 6.25],
]);
const BOARD_WIDTH = 16;
const FN = 1;

/** The keyboard gives its keys by row and column; main block from the left, the others from the right. */
export function slicePicture(rows: readonly (readonly number[])[]): KeyboardLayout {
  const all = new Set(rows.flat());
  const width = (id: number) => {
    // The short left Shift and the tall Enter of an ISO board make room for one more key each.
    if ((id === 0xe1 && all.has(0x64)) || (id === 0x28 && all.has(0x32))) return 1.25;
    return WIDTHS.get(id) ?? 1;
  };
  // Insert to Up, and what follows the function keys in the first row.
  const right = (id: number, row: number) =>
    row === 0 ? id !== 0x29 && !(id >= 0x3a && id <= 0x45) : id >= 0x46 && id <= 0x52;
  const keys = rows.flatMap((ids, y) => {
    const place = (part: number[], from: number): PhysicalKey[] => {
      let x = from;
      return part.map((id) => {
        const w = width(id);
        const key: PhysicalKey = {
          id: `k${id}`,
          label: id === FN ? 'Fn' : capUsageName(7, id),
          slot: id === FN ? -1 : id,
          light: id,
          usage: id === FN ? 0 : id,
          x,
          y,
          w,
          h: 1,
        };
        x += w;
        return key;
      });
    };
    const main = ids.filter((id) => !right(id, y));
    const side = ids.filter((id) => right(id, y));
    const sum = (part: number[]) => part.reduce((n, id) => n + width(id), 0);
    return [...place(main, 0), ...place(side, Math.max(sum(main), BOARD_WIDTH - sum(side)))];
  });
  return {
    id: 'sparklink-slice75',
    name: `${SLICE75.brand} ${SLICE75.model}`,
    width: Math.max(...keys.map((k) => k.x + k.w), BOARD_WIDTH),
    height: rows.length,
    keys,
    source: SLICE_SOURCE,
  };
}

/**
 * Chilkey Slice75 HE: the commands of the RK keyboards with four key maps, more kinds of keys, and
 * key numbers and places that the keyboard gives itself.
 */
export class Slice75Driver extends SparkLinkDriver {
  protected override readonly topLevel = 4;
  override travelMm: KeyTravel = { full: 4, min: 0.1, max: 4, step: 0.02 };

  constructor(
    group: HidDeviceGroup,
    iface: HidInterfaceInfo,
    open: (i: HidInterfaceInfo) => Promise<HidTransport>,
  ) {
    super(group, iface, SLICE75, open);
  }

  protected override createSession(transport: HidTransport): SparkLinkSession {
    return new SliceSession(transport, 1200);
  }

  override async connect(): Promise<void> {
    await super.connect();
    // The form of some packets depends on the version.
    if (!this.protoVersion) throw new ProtocolError('The keyboard did not say its version.');
    // The keyboard gives 0 as its shortest travel; at that depth a key would never let go.
    this.minTravelMm = Math.max(0.1, this.minTravelMm);
    const max = this.maxTravelMm;
    this.travelMm = { full: max, min: this.minTravelMm, max, step: 0.02 };
  }

  protected override async readMatrix(): Promise<void> {
    const rows: number[][] = [];
    for (const row of [0, 2, 4]) {
      const ask = () => this.s().request(Kb2Cmd.DEFKEY, [0, row, row + 1]);
      const { data } = await ask().catch(ask);
      for (const at of [1, 23])
        rows[data[at]!] = [...data.subarray(at + 1, at + 22)].filter((id) => id > 0 && id < 0xff);
    }
    if (
      rows.length !== 6 ||
      new Set(rows.flat()).size !== rows.flat().length ||
      !rows.flat().length
    )
      throw new ProtocolError('The keyboard did not say where its keys are.');
    this.layout = slicePicture(rows);
  }

  private get ids(): number[] {
    return this.layout.keys.filter((k) => k.slot > 0).map((k) => k.slot);
  }

  private has(version: number): boolean {
    const [major = 0, minor = 0, patch = 0] = this.protoVersion.split('.').map(Number);
    return major * 10000 + minor * 100 + patch >= version;
  }

  override async getDeviceInfo(): Promise<DeviceInfo> {
    const info = await super.getDeviceInfo();
    return {
      ...info,
      profileId: this.layout.id,
      protocol: { ...info.protocol, name: 'SparkLink KB2 (Chilkey)' },
    };
  }

  override getCapabilities(): Capabilities {
    const c = super.getCapabilities();
    for (const f of Object.values(c)) if (f.source) f.source = SLICE_SOURCE;
    c.deviceInfo.confidence = Evidence.OBSERVED;
    c.rgb.value = '20 effects, one colour, colours of single keys, off';
    c.perKeyRgb.note =
      'Read back after writing. Nobody has checked yet if the colours stay after unplugging.';
    c.keymap.value = 'keys, media, mouse, layers, lighting, tap or hold, on/off keys';
    c.fnLayer.value = 'three layers';
    return c;
  }

  // ── Keys ──────────────────────────────────────────────────────────────────────────────────────

  override getLayerIds(): LayerId[] {
    return [...LAYERS];
  }

  override canAssign(action: KeyAction, layer: LayerId = 'base'): boolean {
    return encodes(action, (a) => encode(a, 0, layer));
  }
  override getKeyActionKinds(layer: LayerId = 'base'): KeyActionKind[] {
    const all: KeyActionKind[] = ['disabled', 'keyboard', 'consumer', 'mouse', 'layer', 'special'];
    return layer === 'base' ? ['default', ...all, 'tap-hold', 'key-toggle'] : all;
  }

  override getSpecialActions() {
    return SPECIAL.map((s) => ({ ...s }));
  }

  private field(layer: LayerId): number {
    const field = LAYERS.indexOf(layer);
    if (field < 0) throw new ProtocolError('This keyboard has no such layer.');
    return field;
  }

  private async read(keys: readonly number[], fields: readonly number[]) {
    const values = await this.transferKeyFields(
      0,
      keys.flatMap((keyId) => fields.map((field) => ({ keyId, field, value: 0 }))),
    );
    return (key: number, field: number): number => {
      const value = values.get(`${key}:${field}`);
      if (value === undefined) throw new ProtocolError('The keyboard left out a key.');
      return value;
    };
  }

  private async write(items: { keyId: number; field: number; value: number }[]): Promise<void> {
    if (!items.length) return;
    // The fields of a key travel in one packet: a lost packet must not leave a key half changed.
    let packet: typeof items = [];
    for (const keyId of new Set(items.map((i) => i.keyId))) {
      const own = items.filter((i) => i.keyId === keyId);
      if (packet.length + own.length > RECORDS) {
        await this.transferKeyFields(1, packet);
        packet = [];
      }
      packet.push(...own);
    }
    await this.transferKeyFields(1, packet);
    const back = await this.transferKeyFields(
      0,
      items.map((w) => ({ ...w, value: 0 })),
    );
    if (items.some((w) => back.get(`${w.keyId}:${w.field}`) !== w.value))
      throw new ReadbackMismatchError('The keyboard did not keep the change.');
  }

  override async getKeymap(layer: LayerId = 'base'): Promise<KeymapState> {
    const field = this.field(layer);
    const { ids } = this;
    const code = await this.read(ids, [field]);
    const slots: Record<number, KeyAction> = {};
    for (const id of ids) slots[id] = decode(code(id, field), id, layer);
    if (layer !== 'base') return { layer, slots, provenance: 'device' };
    // An advanced key does the same on every layer; it is shown on the first one.
    const mode = await this.read(ids, [Kb2KeyField.MODE]);
    const kind = (id: number) => mode(id, Kb2KeyField.MODE) & 15;
    const advanced = ids.filter((id) => kind(id));
    if (advanced.length) {
      const more = await this.read(advanced, [CODE_1, CODE_2, TIME]);
      for (const id of advanced) {
        const first = more(id, CODE_1);
        const second = more(id, CODE_2);
        slots[id] =
          kind(id) === TAP_HOLD && plain(first) && plain(second)
            ? { kind: 'tap-hold', tap: second, hold: first, ms: more(id, TIME) * 10 }
            : kind(id) === TOGGLE && plain(first)
              ? { kind: 'key-toggle', usage: first }
              : { kind: 'raw', bytes: [kind(id)], label: ADVANCED[kind(id)] ?? 'Advanced key' };
      }
    }
    return { layer, slots, provenance: 'device' };
  }

  override async setKeymap({ layer, slots }: KeymapState): Promise<void> {
    const field = this.field(layer);
    const { ids } = this;
    const now = (await this.getKeymap(layer)).slots;
    // Everything is checked before the first key changes.
    const changes = Object.entries(slots).flatMap(([slot, action]) => {
      const id = Number(slot);
      if (!ids.includes(id)) throw new ProtocolError('This key cannot be changed.');
      if (JSON.stringify(now[id]) === JSON.stringify(action)) return [];
      return [{ id, action, value: encode(action, id, layer) }];
    });
    if (!changes.length) return;
    if (layer !== 'base')
      return this.write(changes.map(({ id, value }) => ({ keyId: id, field, value: value! })));

    const MODE = Kb2KeyField.MODE;
    const mode = await this.read(
      changes.map((c) => c.id),
      [MODE],
    );
    if (changes.some(({ id }) => PAIRS.includes(mode(id, MODE) & 15)))
      throw new ProtocolError('This key belongs to a key pair. Undo the pair in Chilkey’s page.');
    await this.write(
      changes.flatMap(({ id, value }) => {
        if (value === undefined) return [];
        const old = mode(id, MODE);
        const code = { keyId: id, field, value };
        return old & 15 ? [{ keyId: id, field: MODE, value: old & ~15 }, code] : [code];
      }),
    );
    for (const { id, action } of changes) await this.setAdvanced(id, action);
  }

  /** Tap or hold, and on/off keys: one packet each, read back from the fields of the key. */
  private async setAdvanced(key: number, action: KeyAction): Promise<void> {
    const wide = this.has(10003);
    const code = (usage: number) => (wide ? [usage, 0] : [usage]);
    const check = async (kind: number, expected: [field: number, value: number][]) => {
      const back = await this.read([key], [Kb2KeyField.MODE, ...expected.map(([f]) => f)]);
      if (
        (back(key, Kb2KeyField.MODE) & 15) !== kind ||
        expected.some(([f, value]) => back(key, f) !== value)
      )
        throw new ReadbackMismatchError('The keyboard did not keep the change.');
    };
    if (action.kind === 'tap-hold') {
      const { tap, hold } = action;
      const time = Math.round(action.ms / 10);
      await this.s().request(Kb2Cmd.MT, [1, key, ...code(hold), ...code(tap), time]);
      await check(TAP_HOLD, [
        [CODE_1, hold],
        [CODE_2, tap],
        [TIME, time],
      ]);
    } else if (action.kind === 'key-toggle') {
      await this.s().request(Kb2Cmd.TGL, [1, key, ...code(action.usage), 20]);
      await check(TOGGLE, [[CODE_1, action.usage]]);
    }
  }

  override getFnLayers(): Promise<KeymapState[]> {
    return Promise.all(LAYERS.slice(1).map((l) => this.getKeymap(l)));
  }

  override async setFnLayers(layers: KeymapState[]): Promise<void> {
    if (layers.some((l) => this.field(l.layer) === 0))
      throw new ProtocolError('This is not a layer of an Fn key.');
    for (const l of layers) await this.setKeymap(l);
  }

  override setModTap(key: number, tap: number, hold: number, ms = 200): Promise<void> {
    return this.setKeymap(one(key, { kind: 'tap-hold', tap, hold, ms }));
  }

  override setToggleKey(key: number, usage: number): Promise<void> {
    return this.setKeymap(one(key, { kind: 'key-toggle', usage }));
  }

  /** The editors leave key pairs out: they have another format here. */
  readonly socdPairs = false;

  override setSocdPair(): Promise<void> {
    return Promise.reject(new ProtocolError('OpenKey cannot pair keys on this keyboard.'));
  }
  override setDks(): Promise<void> {
    return Promise.reject(new ProtocolError('OpenKey cannot set this on this keyboard.'));
  }
  override setSwitchAxis(): Promise<void> {
    return Promise.reject(new ProtocolError('OpenKey cannot set this on this keyboard.'));
  }

  // ── Switches ──────────────────────────────────────────────────────────────────────────────────

  private readonly switchFields = [
    Kb2KeyField.MODE,
    Kb2KeyField.DB0,
    Kb2KeyField.RT_PRESS,
    Kb2KeyField.RT_RELEASE,
  ];

  private async switches(keys: readonly number[]) {
    const { globalTouchTravelMm } = await this.getGlobalDb();
    const shared = Math.round(globalTouchTravelMm * 1000);
    const value = await this.read(keys, this.switchFields);
    const { step } = this.travelMm;
    const scale = travelScale(this.travelMm);
    const shown = (um: number) => scale.fromStep(Math.round(um / 1000 / step));
    return (key: number) => {
      const [mode, own, down, up] = this.switchFields.map((f) => value(key, f)) as [
        number,
        number,
        number,
        number,
      ];
      const touch = (mode >> 4) & 15;
      const point = touch === Kb2TouchMode.GLOBAL ? shared : own;
      const rt = touch === Kb2TouchMode.RAPID_TRIGGER;
      const view: SparkLinkActuation & { locked?: true } = {
        actuationPoint: shown(point),
        rtDown: rt ? shown(down) : 0,
        rtUp: rt ? shown(up) : 0,
        continuous: false,
        ...(touch > Kb2TouchMode.RAPID_TRIGGER ? { locked: true } : {}),
      };
      return { mode, own, down, up, point, view };
    };
  }

  override async setGlobalDb(db: SparkLinkGlobalDb): Promise<void> {
    const { min, max } = this.travelMm;
    if (!(db.globalTouchTravelMm >= min && db.globalTouchTravelMm <= max))
      throw new ProtocolError(`The distance must be between ${min} and ${max} mm.`);
    return super.setGlobalDb(db);
  }

  override async getActuations(): Promise<(SparkLinkActuation & { locked?: true })[]> {
    const { ids } = this;
    const at = await this.switches(ids);
    const none = {
      actuationPoint: 0,
      rtDown: 0,
      rtUp: 0,
      continuous: false,
      locked: true,
    } as const;
    return Array.from({ length: 256 }, (_, id) => (ids.includes(id) ? at(id).view : { ...none }));
  }

  /** Only what differs from what was shown is written, so that nothing is rounded by the way. */
  override async setActuations(changes: Record<number, SparkLinkActuation>): Promise<void> {
    const { ids } = this;
    const keys = Object.keys(changes).map(Number);
    if (keys.some((key) => !ids.includes(key)))
      throw new ProtocolError('This key cannot be changed.');
    if (!keys.length) return;
    const at = await this.switches(keys);
    const scale = travelScale(this.travelMm);
    const um = (v: number, min: number) =>
      Math.round(scale.mm(Math.max(min, Math.min(scale.max, scale.toStep(v)))) * 1000);
    const { MODE, DB0, RT_PRESS, RT_RELEASE } = Kb2KeyField;
    await this.write(
      keys.flatMap((keyId) => {
        const old = at(keyId);
        const v = changes[keyId]!;
        if (old.view.locked)
          throw new ProtocolError('This key has settings OpenKey does not know.');
        const rt = v.rtDown > 0 || v.rtUp > 0;
        const press = v.rtDown || v.rtUp;
        const release = v.rtUp || v.rtDown;
        const same =
          v.actuationPoint === old.view.actuationPoint &&
          (rt ? press === old.view.rtDown && release === old.view.rtUp : !old.view.rtDown);
        if (same) return [];
        const next = new Map<number, number>([
          [
            DB0,
            v.actuationPoint === old.view.actuationPoint
              ? old.point
              : um(v.actuationPoint, scale.min),
          ],
          [
            MODE,
            (old.mode & ~0xf0) | ((rt ? Kb2TouchMode.RAPID_TRIGGER : Kb2TouchMode.SINGLE) << 4),
          ],
        ]);
        if (rt) {
          if (press !== old.view.rtDown) next.set(RT_PRESS, um(press, scale.rtMin));
          if (release !== old.view.rtUp) next.set(RT_RELEASE, um(release, scale.rtMin));
        }
        const before = new Map<number, number>([
          [MODE, old.mode],
          [DB0, old.own],
          [RT_PRESS, old.down],
          [RT_RELEASE, old.up],
        ]);
        return [...next]
          .filter(([field, value]) => before.get(field) !== value)
          .map(([field, value]) => ({ keyId, field, value }));
      }),
    );
  }

  // ── Light ─────────────────────────────────────────────────────────────────────────────────────

  /** The effects have no names in the source. */
  override getRgbEffects(): EffectCatalog {
    const catalog = super.getRgbEffects();
    return {
      ...catalog,
      effects: catalog.effects.map((e) => {
        if (e.id === 0 || e.id === SPARKLINK_OFF_LIGHT_MODE || e.id === SPARKLINK_CUSTOM_LIGHT_MODE)
          return e;
        const controls = { ...e.controls, color: false, colorful: false, speed: true };
        return { ...e, name: `Effect ${e.id}`, controls };
      }),
    };
  }
}

function one(key: number, action: KeyAction): KeymapState {
  return { layer: 'base', provenance: 'mirror', slots: { [key]: action } };
}

const plain = (usage: number) => usage >= 4 && usage <= 0xe7;

function decode(code: number, key: number, layer: LayerId): KeyAction {
  if (code === 0) return { kind: 'disabled' };
  if (layer === 'base' && code === key) return { kind: 'default' };
  if (plain(code)) return { kind: 'keyboard', usage: code, modifiers: 0 };
  if (code >> 12 === 1) return { kind: 'consumer', usage: code & 0xfff };
  if (code >= 0xf001 && code <= 0xf003)
    return { kind: 'layer', layer: code & 3, mode: 'momentary' };
  const mouse = Object.entries(MOUSE).find(([, c]) => c === code)?.[0];
  if (mouse) return { kind: 'mouse', action: mouse as keyof typeof MOUSE };
  const special = SPECIAL.find((s) => s.code === code);
  return special
    ? { kind: 'special', ...special }
    : { kind: 'raw', bytes: [code & 255, code >> 8] };
}

/** The code of an action; undefined for the kinds that have a packet of their own. */
function encode(action: KeyAction, key: number, layer: LayerId): number | undefined {
  const usage = (value: number, name = 'key') => {
    if (!Number.isInteger(value) || !plain(value))
      throw new ProtocolError(`This keyboard does not know this ${name}.`);
    return value;
  };
  switch (action.kind) {
    case 'default':
      return layer === 'base' ? key : 0;
    case 'disabled':
      return 0;
    case 'keyboard':
      if (action.modifiers)
        throw new ProtocolError(
          'A key of this keyboard sends one key, without Ctrl, Shift or Alt.',
        );
      return usage(action.usage);
    case 'consumer':
      if (!(action.usage > 0 && action.usage <= 0xfff)) break;
      return 0x1000 | action.usage;
    case 'mouse':
      if (!Object.hasOwn(MOUSE, action.action)) break;
      return MOUSE[action.action as keyof typeof MOUSE];
    case 'layer':
      if (action.mode !== 'momentary' || ![1, 2, 3].includes(action.layer)) break;
      return 0xf000 | action.layer;
    case 'special':
      if (!SPECIAL.some((s) => s.code === action.code)) break;
      return action.code;
    case 'tap-hold':
      usage(action.tap);
      usage(action.hold);
      if (layer !== 'base' || !(action.ms >= 10 && action.ms <= 2550)) break;
      return undefined;
    case 'key-toggle':
      usage(action.usage);
      if (layer !== 'base') break;
      return undefined;
  }
  throw new ProtocolError('A key of this keyboard cannot do this.');
}
