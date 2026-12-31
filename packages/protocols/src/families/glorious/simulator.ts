import { MockHidDevice } from '@openkey/hid';
import { CHANNELS } from './constants.js';
import { GLORIOUS_MODELS } from './models.js';

export class GloriousSimulator {
  readonly device: MockHidDevice;
  readonly frames: Uint8Array[] = [];
  readonly layers = new Map<string, Uint8Array>();
  readonly modes = new Map<string, Uint8Array>();
  readonly macros = new Map<number, Uint8Array>();
  readonly settings = new Map<number, Uint8Array>();
  active = '1/1';
  failAt = -1;

  constructor(board = GLORIOUS_MODELS[0]!, size = board.channel === 'eternal' ? 63 : 263) {
    const { vendorId, productId, name, channel } = board;
    const { page, usage, report, kind } = CHANNELS[channel];
    const collection = {
      usagePage: page,
      usage,
      inputReports: [],
      featureReports: [],
      outputReports: [],
      [kind]: [{ reportId: report, size }],
    };
    const record = (id: number, data: Uint8Array) => {
      if (this.frames.length === this.failAt || id !== report || data.length !== size)
        throw new Error('Glorious report failed.');
      const frame = Uint8Array.of(id, ...data);
      this.frames.push(frame);
      const [cmd, target, layer] = data;
      const address = target + '/' + layer;
      if (id === 9) {
        if (cmd === 4) this.settings.set(target!, frame.slice(7, 7 + frame[6]!));
        else this.layers.set('1/' + (target! + 1) + '/' + frame[8], frame.slice(9, 13));
      } else if (cmd === 1) this.active = address;
      else if (cmd === 3) this.layers.set(address, frame);
      else if (cmd === 4) this.modes.set(address, frame);
      else if (cmd === 5) this.macros.set(target!, frame);
      else if (cmd === 8) this.settings.set(8, frame.slice(8, 10));
    };
    const behavior = report === 9 ? { onOutput: record } : { onFeatureSet: record };
    this.device = new MockHidDevice({ vendorId, productId, productName: name }, [
      { info: { collections: [collection] }, behavior },
    ]);
  }
}
