import { ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { KeymapState } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { allowed, allowedApply, Apply, Read, SIZE } from './constants.js';
import { decodeIdentity, encodeLayer } from './codec.js';
import { hasChart, isRc } from './models.js';
import type { TopreModel } from './models.js';

export class ShortcutUnavailable extends ProtocolError {}

export class TopreSession {
  private tail = Promise.resolve();
  private readonly blocked = new Set<number>();

  constructor(
    readonly transport: HidTransport,
    readonly model: TopreModel,
    private readonly timeout = 3000,
  ) {}

  request(op: number, ...args: number[]): Promise<Uint8Array> {
    return this.enqueue(() => this.exchange(op, args));
  }

  private enqueue<T>(run: () => Promise<T>) {
    const result = this.tail.then(run);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async exchange(op: number, args: number[], writeMarker?: number) {
    const rc = isRc(this.model);
    const valid =
      writeMarker === undefined
        ? allowed(rc, hasChart(this.model), op, args)
        : hasChart(this.model) && allowedApply(op, writeMarker, args);
    if (!valid || this.blocked.has(op)) throw new ProtocolError('Unavailable Topre request.');
    const out = new Uint8Array(SIZE);
    out.set([0xaa, 0xaa, op, writeMarker ?? 0, args.length, ...args]);
    const length =
      writeMarker !== undefined
        ? 0
        : op === Read.identity
          ? rc
            ? 12
            : 57
          : op === Read.switches
            ? 12
            : op === Read.romBlock
              ? 32
              : 1;
    const parts: [number, number][] =
      op === Read.layer
        ? [
            [0x41, 58],
            [0x82, 58],
            [0xc3, 12],
          ]
        : [[0, length]];
    const bytes: number[] = [];
    // No sequence number or layer echo. Retire the opcode on incomplete replies.
    this.blocked.add(op);
    this.transport.drainInput();
    await this.transport.sendOutputReport(0, out);
    for (const [marker, count] of parts) {
      const end = Date.now() + this.timeout;
      for (;;) {
        const left = end - Date.now();
        const r = left > 0 ? await this.transport.readInputReport(left) : null;
        if (!r) throw new TimeoutError('No Topre reply.');
        if (r.length !== SIZE || r[0] !== 0x55 || r[1] !== 0x55)
          throw new ProtocolError('Malformed Topre report.');
        if (this.blocked.has(r[2]!) && r[2] !== op) continue;
        if (r[2] === Read.layer && op === Read.layer && args[0]! >= 16 && r[3] !== 0)
          throw new ShortcutUnavailable('Shortcut layers unavailable.');
        if (r[2] !== op || r[3] !== 0 || r[4] !== marker || r[5] !== count)
          throw new ProtocolError('Invalid Topre reply.');
        bytes.push(...r.slice(6, 6 + count));
        break;
      }
    }
    this.blocked.delete(op);
    return Uint8Array.from(bytes);
  }

  async identify() {
    const info = decodeIdentity(this.model, await this.request(Read.identity));
    if (isRc(this.model)) {
      // The RC1 identity alone cannot distinguish the two operating states.
      await this.request(Read.romBlock, 0);
    }
    return info;
  }

  profile() {
    return this.enqueue(() => this.readMode());
  }

  private async readMode() {
    const mode = (await this.exchange(Read.profile, []))[0]!;
    if (mode > 15) throw new ProtocolError('Unknown HHKB profile.');
    return mode;
  }

  update(state: KeymapState) {
    // Keep the entire read-modify-verify operation on one queue entry.
    return this.enqueue(async () => {
      if (!hasChart(this.model) || (state.layer !== 'base' && state.layer !== 'fn'))
        throw new ProtocolError('No writable JIS layer.');
      const mode = await this.readMode();
      const sleep = await this.exchange(Read.sleep, []);
      const addresses = [
        [mode, 0],
        [mode, 1],
        [mode | 16, 0],
        [mode | 16, 1],
      ];
      const maps: Uint8Array[] = [];
      for (const address of addresses) maps.push(await this.exchange(Read.layer, address));
      const index = state.layer === 'fn' ? 1 : 0;
      const changed = encodeLayer(state, maps[index]!, maps[index + 2]!);
      if (changed.every((v, i) => v === maps[index]![i])) return;
      maps[index] = changed;

      await this.exchange(Apply.app, [0], 0);
      let dip: Uint8Array;
      try {
        decodeIdentity(this.model, await this.exchange(Read.identity, []));
        dip = await this.exchange(Read.switches, []);
        for (const [i, data] of maps.entries()) {
          await this.exchange(Apply.layer, [...addresses[i]!, ...data.slice(0, 57)], 0x41);
          await this.exchange(Apply.layer, [...data.slice(57, 116)], 0x82);
          await this.exchange(Apply.layer, [...data.slice(116)], 0xc3);
        }
        await this.exchange(Apply.sleep, [...sleep], 0);
        await this.exchange(Apply.commit, [], 0);
        await this.exchange(Apply.mode, [mode], 0);
      } catch (error) {
        // Leave settings mode, but report why the change failed rather than a second error from this step.
        await this.exchange(Apply.app, [1], 0).catch(() => undefined);
        throw error;
      }
      await this.exchange(Apply.app, [1], 0);

      const verify = (expected: Uint8Array, actual: Uint8Array) => {
        if (expected.some((v, i) => v !== actual[i]))
          throw new ReadbackMismatchError('The HHKB did not retain the expected settings.');
      };
      verify(Uint8Array.of(mode), await this.exchange(Read.profile, []));
      verify(sleep, await this.exchange(Read.sleep, []));
      verify(dip, await this.exchange(Read.switches, []));
      for (const [i, address] of addresses.entries())
        verify(maps[i]!, await this.exchange(Read.layer, address));
    });
  }
}
