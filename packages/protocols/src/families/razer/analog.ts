import {
  Evidence,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  UnsupportedFeatureError,
  configurable,
  travelScale,
} from '@openkey/core';
import type { Capabilities, KeyTravel, KeyboardLayout } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import { RazerDriver, crc } from './driver.js';

/**
 * Switch settings of the Huntsman V3 Pro keyboards (analog optical switches).
 *
 * Every write goes to "profile 0", the working copy the keyboard uses until it is unplugged. The
 * profiles saved in the keyboard (1–5) are never written.
 */
const SOURCE = 'Command facts from huntsman-v3-linux and huntsman-for-mac';

const LIVE = 0;
const CLASS = 0x02;
/** The commands of class 02 that are ever sent. */
export const Switch = { READ: 0x92, WRITE: 0x12, RAPID: 0x1a, PAIR: 0x21 } as const;

/** Key numbers, as runs of consecutive numbers (the classic IBM numbering). */
const NUMBERS: readonly [first: number, names: string][] = [
  [1, '` 1 2 3 4 5 6 7 8 9 0 - ='],
  [15, "Backspace Tab Q W E R T Y U I O P [ ] \\ Caps A S D F G H J K L ; '"],
  [43, 'Enter LShift'],
  [46, 'Z X C V B N M , . /'],
  [57, 'RShift LCtrl Fn LAlt Space RAlt'],
  [64, 'RCtrl'],
  [75, 'Ins Del'],
  [79, 'Left Home End'],
  [83, 'Up Down PgUp PgDn'],
  [89, 'Right NumLock KP7 KP4 KP1'],
  [95, 'KP/ KP8 KP5 KP2 KP0 KP* KP9 KP6 KP3 KP. KP- KP+'],
  [108, 'KPEnter'],
  [110, 'Esc'],
  [112, 'F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 PrtSc ScrLk Pause LWin'],
  [129, 'Menu'],
];
const NUMBER = new Map(
  NUMBERS.flatMap(([first, names]) => names.split(' ').map((n, i) => [n, first + i] as const)),
);

/** The LED matrix of the full-size board, row by row; `_` is a cell without a key. */
const LIGHTS = [
  '_ Esc _ F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 PrtSc ScrLk Pause',
  '_ ` 1 2 3 4 5 6 7 8 9 0 - = Backspace Ins Home PgUp NumLock KP/ KP* KP-',
  '_ Tab Q W E R T Y U I O P [ ] \\ Del End PgDn KP7 KP8 KP9 KP+',
  "_ Caps A S D F G H J K L ; ' _ Enter _ _ _ KP4 KP5 KP6",
  '_ LShift _ Z X C V B N M , . / _ RShift _ Up _ KP1 KP2 KP3 KPEnter',
  '_ LCtrl LWin LAlt _ _ _ Space _ _ _ RAlt Fn Menu RCtrl Left Down Right _ KP0 KP.',
].map((r) => r.split(' '));

type Size = 'full' | 'tkl' | '60';
const SIZES: Readonly<Record<number, Size>> = {
  0x02a6: 'full',
  0x02cf: 'full',
  0x02a7: 'tkl',
  0x02d0: 'tkl',
  0x02b0: '60',
};
export const hasSwitchSettings = (productId: number): boolean => productId in SIZES;

/** The TKL has a dial and media keys where other boards have these. */
const NOT_ON_TKL = ['PrtSc', 'ScrLk', 'Pause'];
/** The TKL 8KHz keeps these at 2.0 mm and ignores a new depth. */
const FIXED = ['Ins', 'Del', 'Home', 'End', 'PgUp', 'PgDn'].map((n) => NUMBER.get(n)!);

export function huntsmanLayout(productId: number, name: string, cols: number): KeyboardLayout {
  const size = SIZES[productId]!;
  const mini = size === '60';
  // The Mini has no function row: its LED rows start at the number row, with Esc in the corner.
  const rows = mini
    ? LIGHTS.slice(1).map((r) => r.map((n) => (n === '`' ? 'Esc' : n)))
    : LIGHTS.map((r) => [...r]);
  const cell = new Map(rows.flatMap((r, y) => r.map((n, x) => [n, y * cols + x] as const)));
  // On all of them Fn sits where a 60 % board usually has the right Win key.
  const own = (n: string) => (n === 'RWin' ? 'Fn' : n);
  const layout = ansiLayout({
    id: `razer-${productId.toString(16)}`,
    name,
    size,
    rightMods: mini ? 'win' : 'fn',
    light: (n) => cell.get(own(n)) ?? null,
    slot: (n) => NUMBER.get(own(n)) ?? -1,
    source:
      'Key numbers and lights from huntsman-for-mac, checked there on the full-size Huntsman V3 Pro; the other sizes follow it. Lights without a key take the colour of the key beside them.',
  });
  return {
    ...layout,
    keys: layout.keys
      .filter((k) => size !== 'tkl' || !NOT_ON_TKL.includes(k.id))
      .map((k) => (k.id === 'RWin' ? { ...k, id: 'Fn', label: 'Fn', usage: 0 } : k)),
  };
}

export interface HuntsmanActuation {
  /** Distances on the editors' 0–255 scale. Rapid Trigger is off when both are 0. */
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
  locked?: true;
}

/** The keyboard counts the depth in 255ths of 3.985 mm, and Rapid Trigger in 16380ths of 1 mm. */
const DEPTH_MM = (255 * 256) / 16380;
const RAPID_PER_STEP = 1638;
const RELEASE_GAP = 6;
/** 0.1 mm steps to the keyboard's depth. 1.2 mm is the factory setting, which Synapse stores as 76. */
const toDepth = (steps: number) =>
  steps === 12 ? 76 : Math.max(7, Math.min(255, Math.round((steps * 25.5) / DEPTH_MM)));
const toSteps = (depth: number) => Math.round((depth * DEPTH_MM) / 25.5);
const word = (n: number) => [n >> 8, n & 255];
/** 80 bytes of arguments: two for the header, then six for each key. */
const KEYS_PER_PACKET = 13;

export class HuntsmanDriver extends RazerDriver {
  private readonly layout = huntsmanLayout(this.model.productId, this.model.name, this.model.cols);
  private readonly lights = this.layout.keys.map((k) => k.light!);
  /** What was sent since connecting: the keyboard cannot report Rapid Trigger or Snap Tap. */
  private rapid = new Map<number, readonly [down: number, up: number]>();
  /** A change was cut off, so some keys may already have their new setting. */
  private unsure = false;
  private pair: { a: number; b: number } | null = null;

  readonly travelMm: KeyTravel = {
    full: 4,
    min: 0.1,
    max: 4,
    step: 0.1,
    rtMax: this.model.productId === 0x02d0 ? 2.5 : 1,
  };
  private readonly scale = travelScale(this.travelMm);

  override async disconnect(): Promise<void> {
    this.rapid.clear();
    this.unsure = false;
    this.pair = null;
    await super.disconnect();
  }

  override getLayout(): KeyboardLayout {
    return this.layout;
  }

  /** Lights without a key (media keys, dial) follow the nearest key of their row. */
  protected override lightAt(cell: number): number {
    const { cols } = this.model;
    const row = this.lights.filter((l) => Math.floor(l / cols) === Math.floor(cell / cols));
    return row.reduce((a, b) => (Math.abs(b - cell) < Math.abs(a - cell) ? b : a), row[0] ?? cell);
  }

  override getCapabilities(): Capabilities {
    const c = super.getCapabilities();
    const live = (read: 'device' | 'mirror', value: string, note: string) =>
      configurable(read, true, Evidence.INFERRED, {
        safety: SafetyLevel.SAFE_VOLATILE,
        source: SOURCE,
        value,
        note: `${note} Lasts until the keyboard is unplugged; the profiles saved in it are not changed.`,
      });
    c.perKeyRgb = { ...c.perKeyRgb, value: `${this.lights.length} keys` };
    c.actuation = live('device', '0.1–4.0 mm for each key', 'Read back after every change.');
    c.rapidTrigger = live(
      'mirror',
      `0.1–${this.travelMm.rtMax!.toFixed(1)} mm for each key`,
      'The keyboard cannot report it; OpenKey shows what it sent since connecting.',
    );
    c.socd = live('mirror', 'One pair of keys (Snap Tap)', 'The keyboard cannot report it.');
    return c;
  }

  private async send(id: number, args: number[], size?: number): Promise<Uint8Array> {
    const r = await this.s().run({
      cls: CLASS,
      id,
      args,
      tid: 0x1f,
      once: true,
      ...(size ? { size } : {}),
    });
    if (r[88] !== crc(r)) throw new ProtocolError('The keyboard’s answer was damaged.');
    return r.slice(8, 88);
  }

  /** A key's whole record: header, both depths, and what the key types (which is never changed). */
  private async record(key: number): Promise<number[]> {
    const d = await this.send(Switch.READ, [LIVE, key, 0], 80);
    const size = 7 + d[6]!;
    if (d[0] !== LIVE || d[1] !== key || d[2] !== 0 || size > 80)
      throw new ProtocolError(`Unexpected answer for key ${key}.`);
    return [...d.slice(0, size)];
  }

  private fixed(key: number): boolean {
    return this.model.productId === 0x02d0 && FIXED.includes(key);
  }

  /** The keys with a switch setting; Fn has none. */
  private get switches() {
    return this.layout.keys.filter((k) => k.usage);
  }

  /** One entry per key number; numbers without a switch are locked. */
  async getActuations(): Promise<HuntsmanActuation[]> {
    const out = Array.from(
      { length: Math.max(...this.layout.keys.map((k) => k.slot)) + 1 },
      (): HuntsmanActuation => ({
        actuationPoint: 0,
        rtDown: 0,
        rtUp: 0,
        continuous: false,
        locked: true,
      }),
    );
    let read = 0;
    let refused: unknown;
    for (const { slot } of this.switches) {
      try {
        const depth = (await this.record(slot))[3]!;
        const [down, up] = this.rapid.get(slot) ?? [0, 0];
        out[slot] = {
          actuationPoint: this.scale.fromStep(toSteps(depth)),
          rtDown: this.scale.fromStep(down),
          rtUp: this.scale.fromStep(up),
          continuous: false,
          ...(this.fixed(slot) ? { locked: true as const } : {}),
        };
        read++;
      } catch (e) {
        // A key this model does not know stays locked; a lost keyboard stops the reading.
        if (!(e instanceof ProtocolError || e instanceof UnsupportedFeatureError)) throw e;
        refused = e;
      }
    }
    if (!read) throw refused;
    return out;
  }

  async setActuations(changes: Record<number, HuntsmanActuation>): Promise<void> {
    const { scale } = this;
    const steps = (v: number, max: number, off: boolean) => {
      const n = scale.toStep(v);
      if (!Number.isInteger(n) || n > max || n < (off ? 0 : 1))
        throw new ProtocolError('That distance is outside the range of this keyboard.');
      return n;
    };
    const wanted = Object.entries(changes).map(([id, v]) => {
      const key = this.switches.find((k) => String(k.slot) === id);
      if (!key || this.fixed(key.slot))
        throw new ProtocolError(`Key ${id} has no switch setting that can be changed.`);
      const down = steps(v.rtDown, scale.rtMax, true);
      const up = steps(v.rtUp, scale.rtMax, true);
      if (!down !== !up) throw new ProtocolError('Rapid Trigger needs both distances.');
      return { key, depth: toDepth(steps(v.actuationPoint, scale.max, false)), down, up };
    });

    const refused: string[] = [];
    for (const { key, depth } of wanted) {
      const now = await this.record(key.slot);
      if (toSteps(now[3]!) === toSteps(depth)) continue;
      now[3] = depth;
      now[4] = Math.max(1, depth - RELEASE_GAP);
      await this.send(Switch.WRITE, now, 80);
      const back = await this.record(key.slot);
      if (back[3] !== now[3] || back[4] !== now[4]) refused.push(key.label);
    }

    const next = new Map(this.rapid);
    let changed = this.unsure;
    for (const { key, down, up } of wanted) {
      const [d, u] = this.rapid.get(key.slot) ?? [0, 0];
      if (d === down && u === up) continue;
      changed = true;
      if (down) next.set(key.slot, [down, up]);
      else next.delete(key.slot);
    }
    if (changed) {
      this.unsure = true;
      await this.sendRapid(next);
      this.rapid = next;
      this.unsure = false;
    }
    if (refused.length)
      throw new ReadbackMismatchError(
        `The keyboard kept its own depth for: ${refused.join(', ')}. The other keys were changed.`,
      );
  }

  /**
   * The settings of every key at once, as both source tools send them, so that keys switched on by
   * a saved profile cannot stay on unseen. The first entry is the switch for the whole keyboard.
   */
  private async sendRapid(map: ReadonlyMap<number, readonly [number, number]>): Promise<void> {
    const entries = [[0xff, map.size ? 1 : 0, 0, 0, 0, 0]];
    for (const { slot } of this.switches) {
      if (this.fixed(slot)) continue;
      const v = map.get(slot);
      entries.push(
        v
          ? [slot, 1, ...word(v[1] * RAPID_PER_STEP), ...word(v[0] * RAPID_PER_STEP)]
          : [slot, 0, 0, 0, 0, 0],
      );
    }
    for (let i = 0; i < entries.length; i += KEYS_PER_PACKET)
      await this.send(Switch.RAPID, [0, LIVE, ...entries.slice(i, i + KEYS_PER_PACKET).flat()]);
  }

  /** Snap Tap: of two keys held down, the one pressed last counts. */
  readonly socdModes = ['last-input'] as const;

  getSocdPairs(): Promise<{ a: number; b: number; mode: 'last-input' }[]> {
    return Promise.resolve(this.pair ? [{ ...this.pair, mode: 'last-input' }] : []);
  }

  async setSocdPair(a: number, b: number, mode: 'last-input' | 'off'): Promise<void> {
    if (mode === 'off') {
      await this.send(Switch.PAIR, [LIVE, 0, 0, 0]);
      this.pair = null;
      return;
    }
    const [first, second] = [a, b].map((u) => this.switches.find((k) => k.usage === u)?.slot);
    if (!first || !second || a === b || mode !== 'last-input')
      throw new ProtocolError('Choose two different keys of this keyboard.');
    await this.send(Switch.PAIR, [LIVE, 1, first, second]);
    this.pair = { a, b };
  }
}
