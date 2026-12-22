import type { ByteChannel } from '../zmk/rpc.js';
import { resolveBoard } from './boards.js';
import type { FocusIdentity } from './boards.js';
import { demoKeymap } from './demo.js';

export interface SimulatorOptions {
  keysPerLayer?: number;
  onlyCustom?: 0 | 1;
  chunkSize?: number;
  lineEnding?: '\r\n' | '\n';
  version?: string;
  layout?: string;
  help?: string[];
  defaultLayers?: number;
  corruptSlot?: number;
  /** Custom layers to start with; all transparent when omitted. */
  custom?: number[];
  hardware?: string;
}

/** Independent text endpoint. The simulator stores firmware numbers, including matrix holes. */
export class KaleidoscopeSimulator {
  readonly commands: string[] = [];
  readonly writes: number[] = [];
  custom: number[];
  readonly defaults: number[];
  private input = '';
  private receive?: (bytes: Uint8Array) => void;

  constructor(private readonly options: SimulatorOptions = {}) {
    const size = options.keysPerLayer ?? 64;
    this.custom = options.custom?.slice() ?? Array<number>(size * 2).fill(65535);
    this.defaults = Array<number>(size * (options.defaultLayers ?? 2)).fill(4);
    if (!Number.isInteger(options.chunkSize ?? 1) || (options.chunkSize ?? 1) < 1)
      throw new RangeError('Invalid reply chunk size.');
  }

  /** A demo keyboard with two usable layers. */
  static demo(usb: FocusIdentity): KaleidoscopeSimulator {
    const { keysPerLayer, model } = resolveBoard(usb);
    return new KaleidoscopeSimulator({
      keysPerLayer,
      custom: demoKeymap(usb.productId),
      hardware: model,
    });
  }

  channel(): ByteChannel {
    return {
      onData: (cb) => {
        this.receive = cb;
        return () => {
          this.receive = undefined;
        };
      },
      close: async () => {
        this.receive = undefined;
        this.input = '';
      },
      write: async (bytes) => {
        this.writes.push(bytes.length);
        this.input += new TextDecoder().decode(bytes);
        const lines = this.input.split('\n');
        this.input = lines.pop()!;
        for (const line of lines) {
          this.commands.push(line);
          const eol = this.options.lineEnding ?? '\r\n';
          const reply = new TextEncoder().encode(this.answer(line) + eol + '.' + eol);
          const step = this.options.chunkSize ?? reply.length;
          for (let i = 0; i < reply.length; i += step) this.receive?.(reply.subarray(i, i + step));
        }
      },
    };
  }

  answer(line: string): string {
    const [name, ...args] = line.split(' ');
    switch (name) {
      case 'help':
        return (
          this.options.help ?? [
            'help',
            'version',
            'hardware.version',
            'hardware.layout',
            'settings.defaultLayer',
            'keymap.onlyCustom',
            'keymap.default',
            'keymap.custom',
          ]
        ).join(this.options.lineEnding ?? '\r\n');
      case 'version':
        return this.options.version ?? '1.99.0';
      case 'hardware.version':
        return this.options.hardware ?? 'Focus simulator';
      case 'hardware.layout':
        return this.options.layout ?? 'ANSI';
      case 'settings.defaultLayer':
        return '0';
      case 'keymap.onlyCustom':
        return String(this.options.onlyCustom ?? 1);
      case 'keymap.default':
        return this.defaults.join(' ') + ' ';
      case 'keymap.custom': {
        if (!args.length) return this.custom.join(' ') + ' ';
        if (args.length !== this.custom.length) return '';
        this.custom = args.map(Number);
        const slot = this.options.corruptSlot;
        if (slot !== undefined) this.custom[slot] = this.custom[slot]! ^ 1;
        return '';
      }
      default:
        return '';
    }
  }
}
