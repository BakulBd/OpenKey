import type { PhysicalKey } from '@openkey/core';
import { endorfyBoard, getLayout } from '@openkey/devices';
import { MockHidDevice } from '@openkey/hid';
import { HIVE, HIVE_SLOTS } from './constants.js';
import { factoryCode, sameCode } from './endorfy-codes.js';
import { REPORT_BYTES, REPORT_ID, USAGE_PAGE, frame } from './protocol.js';
import { AK992_PROFILE_BYTES, AK992_SLOTS, ak992RgbMatch } from './v2-ak992.js';
import { V2Cmd, V2_BOARDS, v2Board } from './v2.js';

const PROFILE = 0x40;
const VOLUME = [
  [0x30, 0xe9, 0],
  [0x30, 0xea, 0],
];

/**
 * Second-generation EVision firmware: acknowledges every packet and stores only between begin and
 * end. ENDORFY boards also have a key matrix; its places and LED numbers are made up here, because
 * OpenKey has to take them from the keyboard's own answers.
 */
export class EVisionV2Simulator {
  readonly device: MockHidDevice;
  readonly config: Uint8Array;
  readonly colours = new Uint8Array(512 * 10);
  /** Factory code of every place in the key matrix, three bytes each. */
  readonly factory: Uint8Array;
  /** Windows and Mac layer. */
  readonly keys: Uint8Array;
  readonly fnKeys: Uint8Array;
  readonly leds: Uint8Array;
  readonly macros: Uint8Array;
  readonly commands: number[] = [];
  /** Read commands observed while a BEGIN..END transaction was open (breaks AK992 LED updates). */
  readonly readInsideTx: number[] = [];
  /** Data sizes of the packets, by command. */
  readonly sizes: [cmd: number, size: number][] = [];
  /** Error code for the next write. */
  failWrite = 0;
  /** A command that is carried out but not answered. */
  mute = -1;
  /** Commands this keyboard refuses. */
  readonly refuse = new Set<number>();
  /** Answers “busy” this many times. */
  busy = 0;
  /** Accepts effect changes without storing them. */
  keepEffect = false;
  battery = 91;
  batteryStatus = 1;
  firmware: [low: number, high: number] = [0, 0];
  open = false;
  private readonly v2: boolean;
  private readonly ak992: boolean;
  private readonly profileStride: number;
  private readonly macroBlocks: number;
  private readonly slots: number;

  constructor(
    board: { vendorId: number; productId: number; model: string } = V2_BOARDS[0]!,
    slots?: number,
  ) {
    const found = endorfyBoard(board.vendorId, board.productId);
    this.ak992 = !!ak992RgbMatch(board.vendorId, board.productId);
    this.v2 = found?.board.generation === 'v2';
    this.profileStride = this.ak992 ? AK992_PROFILE_BYTES : PROFILE;
    this.macroBlocks = this.ak992 ? 0x18 : 8;
    this.config = new Uint8Array(1 + 3 * this.profileStride);
    this.macros = new Uint8Array(this.macroBlocks * 128);
    const hive = v2Board(board.vendorId, board.productId, board.model) === HIVE;
    this.slots = slots ?? (this.ak992 ? AK992_SLOTS : hive ? HIVE_SLOTS : this.v2 ? 128 : 126);
    this.factory = new Uint8Array(this.slots * 3);
    this.leds = new Uint8Array(this.slots).fill(0xff);
    if (this.ak992) {
      const { keys } = getLayout('ajazz-ak992-rgb');
      for (const k of keys) {
        if (k.slot < this.slots) {
          this.factory.set(factoryCode(k), k.slot * 3);
          this.leds[k.slot] = k.light ?? 0xff;
        }
      }
      // Reproduce the real AK992 RGB firmware's Del/Home LED swap in 0x1B (slots 101 and 102).
      if (this.slots > 102) {
        this.leds[101] = 102;
        this.leds[102] = 101;
      }
      // Default WASD red in colour set 0, matching factory hardware.
      for (const slot of [30, 43, 44, 45]) this.colours.set([255, 0, 0], slot * 3);
    } else if (found) {
      const { keys } = getLayout(found.board.layout);
      // The wired boards have no volume knob.
      const own = this.v2 ? keys : keys.filter((k) => k.id !== 'k16');
      this.wire(own, found.board.shape === 'celeris');
    }
    this.keys = Uint8Array.from([...this.factory, ...this.factory]);
    this.fnKeys = this.keys.slice();
    for (const page of [0, 1])
      for (let slot = 0; slot < this.slots; slot++) {
        const at = page * this.factory.length + slot * 3;
        // Fn with Esc and the arrows are functions of the keyboard.
        const usage = this.fnKeys[at] === 0x20 && !this.fnKeys[at + 1] ? this.fnKeys[at + 2]! : 0;
        const fn = { 0x29: 0x13, 0x52: 0x04, 0x51: 0x05, 0x50: 0x06, 0x4f: 0x07 }[usage];
        if (fn) this.fnKeys.set([0xa0, fn, 0], at);
      }
    if (this.ak992) {
      this.config.fill(0xff);
      this.config[0] = 0;
      // Profile 0 matches real hardware capture (Ripples, brightness 4, speed 1, dir 1, colorful 1, red, NKRO 1).
      this.config.fill(0, 1, AK992_PROFILE_BYTES);
      this.config.set([0x08, 4, 1, 1, 1, 0xff, 0x00, 0x00], 1);
      this.config[1 + 19] = 1;
      this.battery = 100;
      this.batteryStatus = 2;
    } else {
      this.config[0] = 1;
      for (let p = 0; p < 3; p++) {
        const at = 1 + p * PROFILE;
        // Speed 1, to the left.
        this.config.set([0x04, 4, 3, this.v2 ? 0xff : 1, 0, 0x20, 0x40, 0xff], at);
        if (this.v2) this.config[at + 19] = 0xff;
        else this.config[at + 0x19] = 2;
      }
    }
    this.device = new MockHidDevice(
      { vendorId: board.vendorId, productId: board.productId, productName: board.model },
      [
        {
          info: {
            collections: [
              ...(this.ak992
                ? [
                    {
                      usagePage: 0x0c,
                      usage: 0x01,
                      inputReports: [{ reportId: 3, size: 2 }],
                      outputReports: [],
                      featureReports: [],
                    },
                  ]
                : []),
              {
                usagePage: USAGE_PAGE,
                usage: 0x92,
                inputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
                outputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (_id, d, ctx) => {
              const [cmd, size] = [d[2]!, d[3]!];
              const offset = d[4]! | (d[5]! << 8);
              const data = d.slice(7, 7 + size);
              const sent = frame(cmd, size, offset, d.subarray(7));
              if (sent[0] !== d[0] || sent[1] !== d[1]) return;
              this.commands.push(cmd);
              this.sizes.push([cmd, size]);
              const wait = this.busy > 0;
              if (wait) this.busy--;
              const { reply, code } = wait
                ? { reply: [], code: 0xfe }
                : this.refuse.has(cmd)
                  ? { reply: [], code: 0xff }
                  : this.run(cmd, offset, size, data);
              if (cmd === this.mute) return;
              const r = d.slice();
              r.fill(0, 6);
              // The newer boards answer without a checksum, and mark good Fn layers as failed.
              if (this.v2) r.fill(0, 0, 2);
              r[3] = code ? 0 : reply.length;
              r[6] = code || (cmd === V2Cmd.READ_FN_KEYS ? 0xff : 0);
              r.set(reply, 7);
              ctx.emitInput(r);
            },
          },
        },
      ],
    );
  }

  /** Puts the keys of the picture into the matrix, with gaps, and gives the LEDs other numbers. */
  private wire(keys: readonly PhysicalKey[], wheel: boolean): void {
    let slot = 0;
    keys.forEach((k, i) => {
      if (i && i % 17 === 0) slot++;
      const code = factoryCode(k);
      this.factory.set(code, slot * 3);
      const dark = wheel && VOLUME.some((v) => sameCode(v, code));
      this.leds[slot] = dark ? 0xff : keys.length - 1 - i;
      slot++;
    });
  }

  /** The code stored for a key of the picture on a layer; `fn` is the first Fn layer. */
  codeOf(key: Pick<PhysicalKey, 'id' | 'usage'>, table = this.keys, page = 0): number[] {
    const code = factoryCode(key);
    for (let at = 0; at < this.factory.length; at += 3)
      if (sameCode(this.factory.subarray(at, at + 3), code))
        return [...table.subarray(page * this.factory.length + at).subarray(0, 3)];
    throw new Error('no such key');
  }

  private run(cmd: number, offset: number, size: number, data: Uint8Array) {
    const answer = (reply: Uint8Array | number[], code = 0) => ({ reply, code });
    const memory = (
      {
        [V2Cmd.READ_CONFIG]: this.config,
        [V2Cmd.WRITE_CONFIG]: this.config,
        [V2Cmd.READ_COLOURS]: this.colours,
        [V2Cmd.WRITE_COLOURS]: this.colours,
        ...(this.leds.some((v) => v !== 0xff)
          ? {
              [V2Cmd.READ_FACTORY_KEYS]: this.factory,
              [V2Cmd.READ_LED_MAP]: this.leds,
              [V2Cmd.WRITE_KEYS]: this.keys,
              [V2Cmd.WRITE_MACROS]: this.macros,
            }
          : {}),
        ...(this.v2
          ? {
              [V2Cmd.READ_KEYS]: this.keys,
              [V2Cmd.READ_FN_KEYS]: this.fnKeys,
              [V2Cmd.WRITE_FN_KEYS]: this.fnKeys,
            }
          : {}),
      } as Record<number, Uint8Array | undefined>
    )[cmd];
    switch (cmd) {
      case V2Cmd.BEGIN:
      case V2Cmd.END:
        this.open = cmd === V2Cmd.BEGIN;
        return answer([]);
      case V2Cmd.CAPABILITIES:
        return answer(
          [0xaa, 0x55, 0, 0, this.ak992 ? 6 : 0, this.slots, this.macroBlocks].slice(
            offset,
            offset + size,
          ),
        );
      case V2Cmd.READ_CONFIG:
      case V2Cmd.READ_COLOURS:
        if (this.open) this.readInsideTx.push(cmd);
        return memory ? answer(memory.slice(offset, offset + size)) : answer([], 2);
      case V2Cmd.READ_FACTORY_KEYS:
      case V2Cmd.READ_LED_MAP:
      case V2Cmd.READ_KEYS:
      case V2Cmd.READ_FN_KEYS:
        return memory ? answer(memory.slice(offset, offset + size)) : answer([], 2);
      case V2Cmd.WRITE_CONFIG:
      case V2Cmd.WRITE_COLOURS:
      case V2Cmd.WRITE_KEYS:
      case V2Cmd.WRITE_FN_KEYS:
      case V2Cmd.WRITE_MACROS: {
        if (!memory) return answer([], 2);
        const allowOutside = this.ak992 && cmd === V2Cmd.WRITE_COLOURS;
        const code = this.failWrite || (this.open || allowOutside ? 0 : 1);
        this.failWrite = 0;
        const active = this.config[0]! <= 2 ? this.config[0]! : 0;
        const effectAt = 1 + active * this.profileStride;
        const effect = this.config[effectAt]!;
        // On AK992 RGB hardware, partial config writes not aligned to the 29-byte profile block are ignored.
        const ignoredAk992Partial =
          this.ak992 && cmd === V2Cmd.WRITE_CONFIG && offset % this.profileStride !== 0;
        if (!code && !ignoredAk992Partial) memory.set(data, offset);
        if (this.keepEffect) this.config[effectAt] = effect;
        // The answer to a write repeats the size and carries no meaningful data.
        return answer(code ? [] : data, code);
      }
      case V2Cmd.BATTERY:
        return this.v2 || this.ak992
          ? answer([this.battery, this.batteryStatus, 0, 0, 0, 0].slice(0, size))
          : answer([], 2);
      case V2Cmd.ONLINE:
        return this.ak992 ? answer([]) : answer([], 2);
      case V2Cmd.FIRMWARE:
        return this.v2 ? answer(this.firmware) : answer([], 2);
      default:
        return answer([], 2);
    }
  }
}
