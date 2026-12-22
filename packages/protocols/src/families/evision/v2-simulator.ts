import { MockHidDevice } from '@openkey/hid';
import { REPORT_BYTES, REPORT_ID, USAGE_PAGE, frame } from './protocol.js';
import { V2Cmd, V2_BOARDS } from './v2.js';

/** Second-generation EVision firmware: acknowledges every packet and stores only between begin and end. */
export class EVisionV2Simulator {
  readonly device: MockHidDevice;
  readonly config = new Uint8Array(1 + 3 * 0x40);
  readonly colours = new Uint8Array(512 * 10);
  readonly commands: number[] = [];
  /** Error code for the next write. */
  failWrite = 0;
  /** A command that is carried out but not answered. */
  mute = -1;
  /** Accepts effect changes without storing them. */
  keepEffect = false;
  open = false;

  constructor(
    board: { vendorId: number; productId: number; model: string } = V2_BOARDS[0]!,
    slots = 126,
  ) {
    this.config[0] = 1;
    for (let p = 0; p < 3; p++) {
      const at = 1 + p * 0x40;
      this.config.set([0x04, 4, 3, 1, 0, 0x20, 0x40, 0xff], at);
      this.config[at + 0x19] = 2;
    }
    this.device = new MockHidDevice(
      { vendorId: board.vendorId, productId: board.productId, productName: board.model },
      [
        {
          info: {
            collections: [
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
              const { reply, code } = this.run(cmd, offset, size, data, slots);
              if (cmd === this.mute) return;
              const r = d.slice();
              r.fill(0, 6);
              r[3] = code ? 0 : reply.length;
              r[6] = code;
              r.set(reply, 7);
              ctx.emitInput(r);
            },
          },
        },
      ],
    );
  }

  private run(cmd: number, offset: number, size: number, data: Uint8Array, slots: number) {
    const answer = (reply: Uint8Array | number[], code = 0) => ({ reply, code });
    const memory = cmd >= V2Cmd.READ_COLOURS ? this.colours : this.config;
    switch (cmd) {
      case V2Cmd.BEGIN:
      case V2Cmd.END:
        this.open = cmd === V2Cmd.BEGIN;
        return answer([]);
      case V2Cmd.CAPABILITIES:
        return answer([0xaa, 0x55, 0, 0, 0, slots, 8].slice(offset, offset + size));
      case V2Cmd.READ_CONFIG:
      case V2Cmd.READ_COLOURS:
        return answer(memory.slice(offset, offset + size));
      case V2Cmd.WRITE_CONFIG:
      case V2Cmd.WRITE_COLOURS: {
        const code = this.failWrite || (this.open ? 0 : 1);
        this.failWrite = 0;
        const effect = this.config[1 + this.config[0]! * 0x40]!;
        if (!code) memory.set(data, offset);
        if (this.keepEffect) this.config[1 + this.config[0]! * 0x40] = effect;
        // The answer to a write repeats the size and carries no meaningful data.
        return answer(code ? [] : data, code);
      }
      default:
        return answer([], 2);
    }
  }
}
