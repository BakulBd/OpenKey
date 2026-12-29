import { MockHidDevice } from '@openkey/hid';
import type { MockBehavior, MockContext } from '@openkey/hid';
import { F75_PAGE } from '../by-tech/simulator.js';
import {
  AULA_PID_24G,
  AULA_PID_BT_LE,
  AULA_VID,
  Cmd,
  REPORT_BYTES,
  REPORT_ID,
} from './protocol.js';

const F99_PRO = Uint8Array.from([0x03, 0x00, 0x00, 0x00, 0x01, 0x58]);
const F99_MODEL = Uint8Array.from([0x03, 0x00, 0x00, 0x00, 0x00, 0xa4]);
const PALETTE_LEN = 490;
const CUSTOM_RGB_LEN = 126 * 3;
const KEYMAP_LEN = 126 * 4;

function defaultPalette(modelCode: Uint8Array): Uint8Array {
  const buf = new Uint8Array(PALETTE_LEN);
  const base: [number, number, number][] = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [255, 0, 255],
    [0, 255, 255],
    [255, 255, 255],
  ];
  for (let fx = 0; fx < 23; fx++) {
    for (let c = 0; c < 7; c++) {
      const off = fx * 21 + c * 3;
      const [r, g, b] = base[c]!;
      buf[off] = r;
      buf[off + 1] = g;
      buf[off + 2] = b;
    }
  }
  buf.set(modelCode, 483);
  buf[489] = 0x01;
  return buf;
}

function defaultKeymap(): Uint8Array {
  const buf = new Uint8Array(KEYMAP_LEN);
  // Seed standard HID usage codes for matrix slots 0..98 (e.g. slot 0 = Esc 0x29, slot 9 = A 0x04)
  for (let i = 0; i < 126; i++) {
    buf[i * 4 + 3] = i === 0 ? 0x29 : ((i % 26) + 4) & 0xff;
  }
  return buf;
}

function buildReplyFrame(
  cmd: number,
  total: number,
  index: number,
  data: Uint8Array,
  sub = 0,
): Uint8Array {
  const r = new Uint8Array(REPORT_BYTES);
  r.set([cmd, total, index, ((sub & 0x0f) << 4) | (data.length & 0x0f)]);
  r.set(data, 4);
  r[REPORT_BYTES - 1] =
    (REPORT_ID + r.subarray(0, REPORT_BYTES - 1).reduce((a, b) => a + b, 0)) & 0xff;
  return r;
}

/** Shared CDev3632 wireless state for both 2.4 GHz and Bluetooth simulators. */
class CDev3632State {
  page: Uint8Array;
  palette: Uint8Array;
  customRgb = new Uint8Array(CUSTOM_RGB_LEN);
  keymaps: [Uint8Array, Uint8Array] = [defaultKeymap(), defaultKeymap()];
  liveFrames = 0;
  private writeBufs = new Map<string, Uint8Array>();

  constructor(modelCode: Uint8Array, page: Uint8Array) {
    this.page = page.slice();
    this.palette = defaultPalette(modelCode);
  }

  /** Receives one 14-byte write chunk, echoes ACK, and commits when the last chunk arrives. */
  handleWrite(d: Uint8Array, ctx: MockContext): boolean {
    const cmd = d[0]!;
    if (cmd !== Cmd.SET_LED && cmd !== Cmd.SET_PALETTE && cmd !== Cmd.SET_CUSTOM) return false;
    const total = d[1]! & 0x7f;
    const index = d[2]!;
    const sub = (d[3]! >> 4) & 0x0f;
    const len = Math.min(14, d[3]! & 0x0f);
    const chunk = d.subarray(4, 4 + len);
    const key = `${cmd}:${sub}`;
    const targetLen =
      cmd === Cmd.SET_LED
        ? this.page.length
        : cmd === Cmd.SET_PALETTE
          ? PALETTE_LEN
          : CUSTOM_RGB_LEN;
    let buf = this.writeBufs.get(key);
    if (!buf || index === 0) {
      buf = new Uint8Array(targetLen);
      this.writeBufs.set(key, buf);
    }
    const off = index * 14;
    const n = Math.min(chunk.length, Math.max(0, targetLen - off));
    if (n > 0) buf.set(chunk.subarray(0, n), off);
    if (index === total - 1) {
      if (cmd === Cmd.SET_LED) this.page = buf.slice();
      else if (cmd === Cmd.SET_PALETTE) this.palette = buf.slice();
      else if (cmd === Cmd.SET_CUSTOM) this.customRgb = buf.slice();
      this.writeBufs.delete(key);
    }
    // Echo exact packet back as ACK.
    ctx.emitInput(buildReplyFrame(cmd, total, index, chunk, sub));
    return true;
  }
}

/** An AULA 2.4 GHz receiver with a keyboard behind it (full CDev3632 read & ACK-verified write). */
export class AulaReceiverSimulator {
  readonly device: MockHidDevice;
  readonly sent: number[] = [];
  readonly state: CDev3632State;

  constructor(
    readonly modelCode: Uint8Array = F99_PRO,
    page: Uint8Array = F75_PAGE,
    /** Extra input reports the keyboard emits on the same interface (media keys …) before each reply. */
    readonly noise = true,
  ) {
    this.state = new CDev3632State(modelCode, page);
    const behavior: MockBehavior = { onOutput: (_id, d, ctx) => this.on(d, ctx) };
    this.device = new MockHidDevice(
      {
        vendorId: AULA_VID,
        productId: AULA_PID_24G,
        productName: '2.4G Wireless Receiver',
        manufacturer: 'CX',
      },
      [
        {
          info: {
            interfaceNumber: 0,
            collections: [
              {
                usagePage: 1,
                usage: 6,
                inputReports: [{ reportId: 0, size: 8 }],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
        {
          info: {
            interfaceNumber: 1,
            collections: [
              {
                usagePage: 0xff02,
                usage: 0x02,
                inputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
                outputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
                featureReports: [],
              },
              {
                usagePage: 0x0c,
                usage: 0x01,
                inputReports: [{ reportId: 5, size: 2 }],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior,
        },
      ],
      '2.4ghz',
    );
  }

  protected emitPages(ctx: MockContext, cmd: number, data: Uint8Array, sub = 0): void {
    const total = Math.ceil(data.length / 14);
    for (let i = 0; i < total; i++) {
      ctx.emitInput(buildReplyFrame(cmd, total, i, data.subarray(i * 14, i * 14 + 14), sub));
    }
  }

  protected on(d: Uint8Array, ctx: MockContext): void {
    const cmd = d[0]!;
    this.sent.push(cmd);
    if (this.noise) ctx.emitInput(Uint8Array.of(0xe9, 0x00));
    if (this.state.handleWrite(d, ctx)) return;
    if (cmd === Cmd.LIVE) {
      this.state.liveFrames++;
      return;
    }
    if (cmd === Cmd.IDENTITY)
      ctx.emitInput(
        buildReplyFrame(Cmd.IDENTITY, 1, 0, Uint8Array.from([...this.modelCode, 0x01, 0, 0, 0])),
      );
    else if (cmd === Cmd.VERSION)
      ctx.emitInput(buildReplyFrame(Cmd.VERSION_REPLY, 1, 0, Uint8Array.of(0x05, 87, 0x01, 0x00)));
    else if (cmd === Cmd.PROFILE)
      ctx.emitInput(buildReplyFrame(Cmd.PROFILE, 1, 0, Uint8Array.of(87, 0x01)));
    else if (cmd === Cmd.LED_PAGE) this.emitPages(ctx, Cmd.LED_PAGE, this.state.page);
    else if (cmd === Cmd.PALETTE_PAGE) this.emitPages(ctx, Cmd.PALETTE_PAGE, this.state.palette);
    else if (cmd === Cmd.CUSTOM_RGB_PAGE)
      this.emitPages(ctx, Cmd.CUSTOM_RGB_PAGE, this.state.customRgb);
    else if (cmd === Cmd.KEYMAP_PAGE) {
      const sub = (d[3]! >> 4) & 0x0f;
      this.emitPages(ctx, Cmd.KEYMAP_PAGE, this.state.keymaps[sub === 1 ? 1 : 0], sub);
    }
  }
}

/** Simulated settings are staged until the K686 save request arrives. */
export class K686Simulator extends AulaReceiverSimulator {
  readonly packets: Uint8Array[] = [];
  silent = false;
  badIdentity = false;
  missingEchoes = 0;
  corruptSave = false;
  /** The next settings answer loses its first part. Then this runs. */
  afterLoss: (() => void) | null = null;
  private pending = new Uint8Array(128);

  constructor() {
    const page = new Uint8Array(128);
    page[10] = 2;
    page.set([3, 0x25], 60);
    page.set([0x5a, 0xa5], 126);
    super(Uint8Array.of(3, 0, 0, 0, 1, 0x20), page, false);
  }

  protected override on(d: Uint8Array, ctx: MockContext): void {
    this.packets.push(d.slice());
    const cmd = d[0]!;
    this.sent.push(cmd);
    if (this.silent) return;
    if (cmd === Cmd.IDENTITY) {
      const data = new Uint8Array(this.badIdentity ? 6 : 10);
      data.set(this.modelCode);
      ctx.emitInput(buildReplyFrame(cmd, 1, 0, data));
    } else if (cmd === Cmd.LED_PAGE && this.afterLoss) {
      const lossy: MockContext = {
        ...ctx,
        emitInput: (p) => {
          if (p[2] !== 0) ctx.emitInput(p);
        },
      };
      this.emitPages(lossy, cmd, this.state.page);
      this.afterLoss();
      this.afterLoss = null;
    } else if (cmd === Cmd.LED_PAGE) {
      this.emitPages(ctx, cmd, this.state.page);
    } else if (cmd === Cmd.SET_LED) {
      this.pending.set(d.subarray(4, 4 + d[3]!), d[2]! * 14);
      if (this.missingEchoes > 0) this.missingEchoes--;
      else ctx.emitInput(d.slice());
    } else if (cmd === 0x0a && d[3] === 4 && d[4] === 7) {
      this.state.page = this.pending.slice();
      if (this.corruptSave) this.state.page[0] = this.state.page[0]! ^ 1;
      ctx.emitInput(buildReplyFrame(cmd, 1, 0, Uint8Array.of(0)));
    }
  }
}

export interface AulaBluetoothSimulatorOptions {
  productName?: string;
  productId?: number;
  modelCode?: Uint8Array;
  page?: Uint8Array;
  battery?: number;
  /**
   * Simulates real Bluetooth packet loss on multi-packet reads (0x44, 0x49, 0x42, 0x41):
   * - `'none'`: every packet arrives on the first attempt.
   * - `'alternating'`: attempt 0 drops odd packets, attempt 1 drops even packets (recoverable).
   * - `'macos-stuck'`: packets 3..end are always dropped (unrecoverable, matching macOS BLE).
   */
  packetLoss?: 'none' | 'alternating' | 'macos-stuck';
}

/**
 * Simulates an AULA-F99 5.0 (3554:FA07) over Bluetooth LE with the exact descriptors from
 * issue #18 (`openkey-diagnostics-3554-FA07.json`). Like real Bluetooth firmware, it does NOT
 * answer the 2.4 GHz dongle's 0x05 identity query or 0x0B version query; it answers CDev3632
 * 0x4A (profile/battery), 0x44/0x04 (LED/settings), 0x49/0x09 (palettes + 6-byte model tail),
 * 0x42/0x02 (per-key RGB), 0x41 (keymap read), and 0x88 (live preview).
 */
export class AulaBluetoothSimulator {
  readonly device: MockHidDevice;
  readonly sent: number[] = [];
  readonly state: CDev3632State;
  private readonly battery: number;
  private readonly packetLoss: 'none' | 'alternating' | 'macos-stuck';
  private burstCounts = new Map<number, number>();

  constructor(opts: AulaBluetoothSimulatorOptions = {}) {
    const modelCode = opts.modelCode ?? F99_MODEL;
    this.state = new CDev3632State(modelCode, opts.page ?? F75_PAGE);
    this.battery = opts.battery ?? 92;
    this.packetLoss = opts.packetLoss ?? 'none';

    const behavior: MockBehavior = { onOutput: (_id, d, ctx) => this.on(d, ctx) };
    this.device = new MockHidDevice(
      {
        vendorId: AULA_VID,
        productId: opts.productId ?? AULA_PID_BT_LE,
        productName: opts.productName ?? 'AULA-F99 5.0',
      },
      [
        {
          info: {
            interfaceNumber: 0,
            collections: [
              {
                usagePage: 0xff02,
                usage: 0x0002,
                inputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
                outputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
                featureReports: [],
              },
              {
                usagePage: 0x000c,
                usage: 0x0001,
                inputReports: [{ reportId: 3, size: 2 }],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior,
        },
      ],
      'bluetooth',
    );
  }

  private emitPages(ctx: MockContext, cmd: number, data: Uint8Array, sub = 0): void {
    const attempt = this.burstCounts.get(cmd) ?? 0;
    this.burstCounts.set(cmd, attempt + 1);
    const total = Math.ceil(data.length / 14);
    for (let i = 0; i < total; i++) {
      if (this.packetLoss === 'alternating' && i % 2 !== attempt % 2) continue;
      if (this.packetLoss === 'macos-stuck' && i >= 3) continue;
      ctx.emitInput(buildReplyFrame(cmd, total, i, data.subarray(i * 14, i * 14 + 14), sub));
    }
  }

  private on(d: Uint8Array, ctx: MockContext): void {
    const cmd = d[0]!;
    this.sent.push(cmd);
    if (this.state.handleWrite(d, ctx)) return;
    if (cmd === Cmd.LIVE) {
      this.state.liveFrames++;
      return;
    }
    if (cmd === Cmd.PROFILE) {
      ctx.emitInput(buildReplyFrame(Cmd.PROFILE, 1, 0, Uint8Array.of(this.battery, 0x01)));
    } else if (cmd === Cmd.LED_PAGE) {
      this.emitPages(ctx, Cmd.LED_PAGE, this.state.page);
    } else if (cmd === Cmd.PALETTE_PAGE) {
      this.emitPages(ctx, Cmd.PALETTE_PAGE, this.state.palette);
    } else if (cmd === Cmd.CUSTOM_RGB_PAGE) {
      this.emitPages(ctx, Cmd.CUSTOM_RGB_PAGE, this.state.customRgb);
    } else if (cmd === Cmd.KEYMAP_PAGE) {
      const sub = (d[3]! >> 4) & 0x0f;
      this.emitPages(ctx, Cmd.KEYMAP_PAGE, this.state.keymaps[sub === 1 ? 1 : 0], sub);
    }
    // 0x05 and 0x0B intentionally get no reply over Bluetooth, matching real hardware.
  }
}
