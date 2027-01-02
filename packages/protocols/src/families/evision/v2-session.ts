import { ProtocolError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { Mutex } from '../common/mutex.js';
import { REPORT_ID, frame } from './protocol.js';

export const V2Cmd = {
  BEGIN: 0x01,
  END: 0x02,
  CAPABILITIES: 0x03,
  READ_CONFIG: 0x05,
  WRITE_CONFIG: 0x06,
  /** Factory code of every key, three bytes per place in the key matrix. */
  READ_FACTORY_KEYS: 0x07,
  READ_KEYS: 0x08,
  WRITE_KEYS: 0x09,
  READ_COLOURS: 0x0a,
  WRITE_COLOURS: 0x0b,
  WRITE_MACROS: 0x15,
  BATTERY: 0x1a,
  /** LED of every place in the key matrix, one byte each; FF is none. */
  READ_LED_MAP: 0x1b,
  READ_FN_KEYS: 0x26,
  WRITE_FN_KEYS: 0x27,
  /** Through the receiver: is the keyboard awake? */
  ONLINE: 0xaa,
  FIRMWARE: 0xb3,
} as const;

/** Bytes of one profile in the settings: mode, brightness 0–4, speed, direction, any colour, R, G, B … */
const PROFILE_BYTES = 0x40;
const MODE_BYTES = 18;
export const SURMOUNT = 0x11;
export const SURMOUNT_COLOUR = 0x11;
const COLOUR_SET = 0x19;

const SET_BYTES = 512;

/** How this link and firmware want to be spoken to. */
export interface V2Dialect {
  /** Data bytes of one packet: 56 by cable, 24 through a receiver. */
  chunk: number;
  /**
   * The Thock V2 answers with no checksum and sets the error byte in answers that hold good data, so
   * there an answer counts by its command and offset.
   */
  lenient: boolean;
  /** Value of the effect that shows the colour of each key. */
  custom: number;
  /** Where the public notes cover only some commands, nothing else may be sent. */
  commands?: ReadonlySet<number>;
  /** Read all lighting settings and key colours back, not only the effect. */
  exact?: boolean;
  /** Bytes of one profile block in config storage (default: 0x40). */
  profileBytes?: number;
  /**
   * Always read and write the whole profile block starting at `profile * profileBytes` instead of
   * partial offsets (default: same as `lenient`). Required by boards such as the AJAZZ AK992 RGB.
   */
  wholeBlock?: boolean;
  /** Byte offset of the custom colour-set index inside a profile, counted from its effect byte. */
  colourSetOffset?: number;
  /** Stride in bytes between custom colour sets for `0x0A` / `0x0B` (default: 512). */
  colourSetBytes?: number;
  /**
   * Read configuration (`0x05`) and colour tables (`0x0A`) outside `0x01 BEGIN .. 0x02 END`.
   * Required on boards such as the AJAZZ AK992 RGB where sending `0x05` inside a write
   * transaction stalls the LED controller until power-cycle.
   */
  readOutsideTx?: boolean;
  /** Write custom colour tables (`0x0B`) outside `0x01 BEGIN .. 0x02 END`, as the AK992 driver does. */
  coloursOutsideTx?: boolean;
  /** Milliseconds to wait before sending `0x02 END` (AK992 official driver sleeps 10 ms). */
  endDelayMs?: number;
  /** Milliseconds to wait after `0x02 END` before follow-up reads so flash and LEDs settle. */
  settleDelayMs?: number;
}
export const CLASSIC: V2Dialect = { chunk: 56, lenient: false, custom: 0x14 };

const HEAD = 7;
const BUSY = 0xfe;
const FAILED = 0xff;
const BUSY_TRIES = 5;
const BUSY_WAIT_MS = 40;
/** What the maker's app gives as the size of these two commands on the newer boards. */
const BEGIN_SIZE = 0x18;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Compares the bytes that were meant to change with what the keyboard says it holds now. */
function kept(stored: Uint8Array, wanted: Uint8Array, before: Uint8Array): void {
  if (wanted.some((v, i) => v !== before[i] && v !== stored[i]))
    throw new ProtocolError('The keyboard accepted the change but kept something else.');
}

/** One request at a time; the answer carries the checksum, command and offset of its request. */
export class V2Session {
  private readonly queue = new Mutex();
  private slots = 0;

  constructor(
    private readonly t: HidTransport,
    private readonly dialect: V2Dialect = CLASSIC,
  ) {}

  /** The whole answer: header, then data. */
  private async exchange(
    cmd: number,
    offset: number,
    size: number,
    data: ArrayLike<number> = [],
  ): Promise<Uint8Array> {
    const { lenient, commands } = this.dialect;
    if (commands && !commands.has(cmd))
      throw new ProtocolError(`Command ${cmd} is not known for this keyboard.`);
    const request = frame(cmd, size, offset, data);
    const same = lenient ? [2] : [0, 1, 2, 4, 5];
    for (let busy = 0; ; busy++) {
      this.t.drainInput();
      await this.t.sendOutputReport(REPORT_ID, request);
      let answer: Uint8Array | undefined;
      for (let tries = 0; tries < 8 && !answer; tries++) {
        const r = await this.t.readInputReport(500);
        if (!r) break;
        if (r.length < HEAD || same.some((i) => r[i] !== request[i])) continue;
        const at = r[4]! | (r[5]! << 8);
        if (lenient && at && at !== offset) continue;
        answer = r;
      }
      if (!answer) throw new ProtocolError(`The keyboard did not answer command ${cmd}.`);
      if (answer[6] !== BUSY) return answer;
      if (busy >= BUSY_TRIES) throw new ProtocolError('The keyboard is busy. Try again.');
      await pause(BUSY_WAIT_MS);
    }
  }

  /** `sure`: an error counts on every board, because nothing else would show it. */
  private async query(
    cmd: number,
    offset: number,
    size: number,
    data: ArrayLike<number> = [],
    sure = !this.dialect.lenient,
  ) {
    const r = await this.exchange(cmd, offset, size, data);
    if (r[6] && (sure || r[6] !== FAILED))
      throw new ProtocolError(`The keyboard refused command ${cmd} (code ${r[6]}).`);
    const end = HEAD + r[3]!;
    if (r[3]! > size) throw new ProtocolError('The keyboard sent more data than requested.');
    if (r.length < end) throw new ProtocolError('The keyboard sent an incomplete answer.');
    return r.slice(HEAD, end);
  }

  private async readAll(cmd: number, offset: number, size: number): Promise<Uint8Array> {
    const out = new Uint8Array(size);
    for (let at = 0; at < size;) {
      const part = await this.query(cmd, offset + at, Math.min(this.dialect.chunk, size - at));
      if (!part.length) throw new ProtocolError('The keyboard returned no data.');
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  private async writeAll(
    cmd: number,
    offset: number,
    data: Uint8Array,
    sure?: boolean,
  ): Promise<void> {
    const { chunk } = this.dialect;
    for (let at = 0; at < data.length; at += chunk) {
      const part = data.subarray(at, at + chunk);
      await this.query(cmd, offset + at, part.length, part, sure);
    }
  }

  private begin() {
    return this.query(V2Cmd.BEGIN, 0, this.dialect.lenient ? BEGIN_SIZE : 0);
  }
  private async end() {
    if (this.dialect.endDelayMs) await pause(this.dialect.endDelayMs);
    const res = await this.query(V2Cmd.END, 0, this.dialect.lenient ? BEGIN_SIZE : 0);
    if (this.dialect.settleDelayMs) await pause(this.dialect.settleDelayMs);
    return res;
  }

  /** Runs `work` between begin and end; the end is sent whatever happens. */
  private async between<T>(work: () => Promise<T>): Promise<T> {
    let done = false;
    try {
      await this.begin();
      const result = await work();
      done = true;
      return result;
    } finally {
      // Also after a failed begin: the keyboard may have accepted it although no answer arrived.
      const end = this.end();
      await (done ? end : end.catch(() => undefined));
    }
  }

  /** Number of LED slots; also proves that this is a second-generation EVision keyboard. */
  identify(): Promise<number> {
    return this.info().then((i) => i.slots);
  }

  info(): Promise<{ slots: number; macroBytes: number }> {
    return this.queue.run(async () => {
      // One request, exactly as declared in the probe plan; a shorter answer is not followed up.
      const c = await this.query(V2Cmd.CAPABILITIES, 0, 7);
      // A colour set is 512 bytes: more than 170 LEDs would run into the next set.
      if (c.length < 7 || c[0] !== 0xaa || c[1] !== 0x55 || !c[5] || c[5] > 170)
        throw new ProtocolError('Not a second-generation EVision keyboard.');
      this.slots = c[5]!;
      return { slots: this.slots, macroBytes: c[6]! * 128 };
    });
  }

  /** Resolves when no request is running, so a transaction is never cut off before its end. */
  idle(): Promise<void> {
    return this.queue.run(async () => undefined);
  }

  /** Reads whole tables in one go: [command, offset, bytes]. */
  tables(wanted: readonly (readonly [cmd: number, offset: number, size: number])[]) {
    return this.queue.run(() =>
      this.between(async () => {
        const out: Uint8Array[] = [];
        for (const [cmd, offset, size] of wanted) out.push(await this.readAll(cmd, offset, size));
        return out;
      }),
    );
  }

  /** Writes one table and, where the keyboard can say what it holds, checks what changed. */
  store(
    cmd: number,
    offset: number,
    data: Uint8Array,
    check?: { cmd: number; before: Uint8Array },
  ): Promise<void> {
    return this.queue.run(async () => {
      await this.between(() => this.writeAll(cmd, offset, data, check ? undefined : true));
      if (check) kept(await this.readAll(check.cmd, offset, data.length), data, check.before);
    });
  }

  /** A single question outside a transaction; the answer is returned with its header. */
  ask(cmd: number, size = 0): Promise<Uint8Array> {
    return this.queue.run(() => this.exchange(cmd, 0, size));
  }

  private get profileBytes(): number {
    return this.dialect.profileBytes ?? PROFILE_BYTES;
  }

  private get wholeBlock(): boolean {
    return this.dialect.wholeBlock ?? this.dialect.lenient;
  }

  private get colourSetBytes(): number {
    return this.dialect.colourSetBytes ?? SET_BYTES;
  }

  /** The active profile. An invalid selector counts as 0 and, like in the reference, is repaired. */
  private async profile(repair = false): Promise<number> {
    const [p] = await this.readAll(V2Cmd.READ_CONFIG, 0, 1);
    if (p! <= 2) return p!;
    if (repair && !this.wholeBlock) await this.writeAll(V2Cmd.WRITE_CONFIG, 0, Uint8Array.of(0));
    return 0;
  }

  /**
   * The settings of one profile. ENDORFY's app and the AJAZZ AK992 RGB driver always move the whole
   * block with its first byte, the profile number; on the older boards OpenKey touches the bytes it
   * needs, as OpenRGB does.
   */
  private async open(profile: number, size: number) {
    const at = profile * this.profileBytes;
    if (this.wholeBlock) {
      const block = await this.readAll(V2Cmd.READ_CONFIG, at, this.profileBytes);
      const setOff = this.dialect.colourSetOffset;
      const rawSet = setOff === undefined ? 0 : block[1 + setOff]!;
      return {
        values: block.subarray(1),
        set: rawSet > 9 ? 0 : rawSet,
        save: () => {
          if (block[0]! > 2) block[0] = profile;
          return this.writeAll(V2Cmd.WRITE_CONFIG, at, block);
        },
      };
    }
    const setOff = this.dialect.colourSetOffset ?? COLOUR_SET;
    const values = await this.readAll(V2Cmd.READ_CONFIG, at + 1, size);
    const [set] = await this.readAll(V2Cmd.READ_CONFIG, at + 1 + setOff, 1);
    return {
      values,
      set: set! > 9 ? 0 : set!,
      save: () => this.writeAll(V2Cmd.WRITE_CONFIG, at + 1, values),
    };
  }

  /** The effect settings of the active profile, and with `colours` the colour of every LED. */
  read(colours = false): Promise<{ mode: Uint8Array; colours: Uint8Array }> {
    return this.queue.run(async () => {
      const { values: mode, set } = await this.open(await this.profile(), MODE_BYTES);
      return { mode, colours: colours ? await this.readColours(set) : new Uint8Array() };
    });
  }

  private readColours(set: number) {
    return this.readAll(V2Cmd.READ_COLOURS, this.colourSetBytes * set, 3 * this.slots);
  }

  /**
   * Reads the active profile, changes it with `edit`, stores it and checks the stored effect. With
   * `paint` the colours of the profile's colour set are changed too.
   */
  change(edit: (mode: Uint8Array) => void, paint?: (colours: Uint8Array) => void): Promise<void> {
    return this.queue.run(async () => {
      const writeMode = async (
        at: number,
        mode: Uint8Array,
        set: number,
        save: () => Promise<void>,
      ) => {
        if (
          mode[0] === this.dialect.custom &&
          this.wholeBlock &&
          this.dialect.colourSetOffset !== undefined
        )
          mode[this.dialect.colourSetOffset] = set;
        await save();
        if (mode[0] === this.dialect.custom && !this.wholeBlock)
          await this.writeAll(
            V2Cmd.WRITE_CONFIG,
            at + (this.dialect.colourSetOffset ?? COLOUR_SET),
            Uint8Array.of(set),
          );
      };

      const written = this.dialect.readOutsideTx
        ? await (async () => {
            const profile = await this.profile(false);
            const at = profile * this.profileBytes + 1;
            const { values: mode, set, save } = await this.open(profile, MODE_BYTES);
            let colours: Uint8Array | null = null;
            if (paint) {
              colours = await this.readColours(set);
              paint(colours);
              if (this.dialect.coloursOutsideTx)
                await this.writeAll(V2Cmd.WRITE_COLOURS, this.colourSetBytes * set, colours);
            }
            edit(mode);
            await this.between(async () => {
              if (colours && !this.dialect.coloursOutsideTx)
                await this.writeAll(V2Cmd.WRITE_COLOURS, this.colourSetBytes * set, colours);
              await writeMode(at, mode, set, save);
            });
            return { profile, at, mode, set, colours };
          })()
        : await this.between(async () => {
            const profile = await this.profile(true);
            const at = profile * this.profileBytes + 1;
            const { values: mode, set, save } = await this.open(profile, MODE_BYTES);
            let colours: Uint8Array | null = null;
            if (paint) {
              colours = await this.readColours(set);
              paint(colours);
              await this.writeAll(V2Cmd.WRITE_COLOURS, this.colourSetBytes * set, colours);
            }
            edit(mode);
            await writeMode(at, mode, set, save);
            return { profile, at, mode, set, colours };
          });
      const { mode, colours } = written;
      // Effect, brightness, speed, direction, any colour, R, G and B; the rest is not explained.
      const wanted = mode.subarray(0, this.dialect.exact ? 8 : 1);
      const stored = this.wholeBlock
        ? (await this.open(written.profile, wanted.length)).values.subarray(0, wanted.length)
        : await this.readAll(V2Cmd.READ_CONFIG, written.at, wanted.length);
      if (stored[0] !== wanted[0])
        throw new ProtocolError('The keyboard accepted the change but kept another effect.');
      if (wanted.some((v, i) => v !== stored[i]))
        throw new ProtocolError('The keyboard did not keep every lighting setting.');
      if (this.dialect.exact && colours) {
        const painted = await this.readColours(written.set);
        if (colours.some((v, i) => v !== painted[i]))
          throw new ProtocolError('The keyboard did not keep every key colour.');
      }
    });
  }

  /** The settings of the active profile, from its effect on. */
  readSettings(size: number): Promise<Uint8Array> {
    return this.queue.run(async () => (await this.open(await this.profile(), size)).values);
  }

  /** Changes single settings of the active profile and reads them back. */
  changeSettings(size: number, edit: (settings: Uint8Array) => void): Promise<void> {
    return this.queue.run(async () => {
      const { profile, before, values } = this.dialect.readOutsideTx
        ? await (async () => {
            const profile = await this.profile(false);
            const { values, save } = await this.open(profile, size);
            const before = values.slice();
            edit(values);
            if (values.some((v, i) => v !== before[i])) await this.between(() => save());
            return { profile, before, values };
          })()
        : await this.between(async () => {
            const profile = await this.profile(true);
            const { values, save } = await this.open(profile, size);
            const before = values.slice();
            edit(values);
            if (values.some((v, i) => v !== before[i])) await save();
            return { profile, before, values };
          });
      kept((await this.open(profile, size)).values, values, before);
    });
  }
}
