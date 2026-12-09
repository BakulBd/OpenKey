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

/** An AULA 2.4 GHz receiver with a keyboard behind it, as far as the read commands go. Unknown commands get no reply. */
export class AulaReceiverSimulator {
  readonly device: MockHidDevice;
  readonly sent: number[] = [];

  constructor(
    readonly modelCode: Uint8Array = F99_PRO,
    readonly page: Uint8Array = F75_PAGE,
    /** Extra input reports the keyboard emits on the same interface (media keys …) before each reply. */
    readonly noise = true,
  ) {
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

  private reply(
    ctx: MockContext,
    cmd: number,
    total: number,
    index: number,
    data: Uint8Array,
  ): void {
    ctx.emitInput(buildReplyFrame(cmd, total, index, data));
  }

  private on(d: Uint8Array, ctx: MockContext): void {
    this.sent.push(d[0]!);
    if (this.noise) ctx.emitInput(Uint8Array.of(0xe9, 0x00));
    if (d[0] === Cmd.IDENTITY)
      this.reply(ctx, Cmd.IDENTITY, 1, 0, Uint8Array.from([...this.modelCode, 0x01, 0, 0, 0]));
    else if (d[0] === Cmd.VERSION)
      this.reply(ctx, Cmd.VERSION_REPLY, 1, 0, Uint8Array.of(0x05, 87, 0x01, 0x00));
    else if (d[0] === Cmd.PROFILE) this.reply(ctx, Cmd.PROFILE, 1, 0, Uint8Array.of(87, 0x01));
    else if (d[0] === Cmd.LED_PAGE) {
      const total = Math.ceil(this.page.length / 14);
      for (let i = 0; i < total; i++)
        this.reply(ctx, Cmd.LED_PAGE, total, i, this.page.subarray(i * 14, i * 14 + 14));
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
   * Simulates real Bluetooth packet loss on multi-packet reads (0x44, 0x49):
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
 * 0x4A (profile/battery), 0x44 (LED/settings page) and 0x49 (palettes + 6-byte model tail).
 */
export class AulaBluetoothSimulator {
  readonly device: MockHidDevice;
  readonly sent: number[] = [];
  private readonly modelCode: Uint8Array;
  private readonly page: Uint8Array;
  private readonly battery: number;
  private readonly packetLoss: 'none' | 'alternating' | 'macos-stuck';
  private burstCounts = new Map<number, number>();

  constructor(opts: AulaBluetoothSimulatorOptions = {}) {
    this.modelCode = opts.modelCode ?? F99_MODEL;
    this.page = opts.page ?? F75_PAGE;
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

  private emitPages(ctx: MockContext, cmd: number, data: Uint8Array): void {
    const attempt = this.burstCounts.get(cmd) ?? 0;
    this.burstCounts.set(cmd, attempt + 1);
    const total = Math.ceil(data.length / 14);
    for (let i = 0; i < total; i++) {
      if (this.packetLoss === 'alternating' && i % 2 !== attempt % 2) continue;
      if (this.packetLoss === 'macos-stuck' && i >= 3) continue;
      ctx.emitInput(buildReplyFrame(cmd, total, i, data.subarray(i * 14, i * 14 + 14)));
    }
  }

  private on(d: Uint8Array, ctx: MockContext): void {
    const cmd = d[0]!;
    this.sent.push(cmd);
    if (cmd === Cmd.PROFILE) {
      ctx.emitInput(buildReplyFrame(Cmd.PROFILE, 1, 0, Uint8Array.of(this.battery, 0x01)));
    } else if (cmd === Cmd.LED_PAGE) {
      this.emitPages(ctx, Cmd.LED_PAGE, this.page);
    } else if (cmd === Cmd.PALETTE_PAGE) {
      const buf = new Uint8Array(490);
      buf.set(this.modelCode, 483);
      buf[489] = 0x01;
      this.emitPages(ctx, Cmd.PALETTE_PAGE, buf);
    }
    // 0x05 and 0x0B intentionally get no reply over Bluetooth, matching real hardware.
  }
}
