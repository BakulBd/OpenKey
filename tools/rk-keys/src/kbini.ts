import { readFileSync } from 'node:fs';

// Reading of the vendor software's `KB.ini` files; every field is parsed as a number.

/** The file as text (the vendor software writes UTF-16 or plain Latin-1). */
export function text(file: string): string {
  const raw = readFileSync(file);
  if (raw[0] === 0xff && raw[1] === 0xfe) return raw.subarray(2).toString('utf16le');
  return raw.toString('latin1');
}

export const num = (s: string): number => {
  const n = Number(s.trim());
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) throw new Error(`not a small integer: ${s}`);
  return n;
};

/** [x1, y1, x2, y2, vk, index] or, for a key of another type than 2, [..., type]. */
export type Key = number[];

const word = (s: string): number => {
  const n = Number(/^0x/i.test(s.trim()) ? s.trim() : parseInt(s.trim(), 10));
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff)
    throw new Error(`not a 32-bit integer: ${s}`);
  return n;
};

/** One factory function of an Fn layer: `Kn=type,a,b`. */
export type FnField = (type: number, a: number, b: number) => [type: number, value: number];

const plainFn: FnField = (type, a, b) => [type, type === 9 ? b : a];

export interface ByTechKeys {
  rgb: boolean;
  keys: Key[];
  direct: [number, number][];
  fn1: [number, number, number][];
  fn2: [number, number, number][];
}

/** The `[KEY]`, `[FN1]` and `[FN2]` sections of a BY Tech board (see `RkByTechKeys`). */
export function parseByTech(file: string, fnField: FnField = plainFn): ByTechKeys {
  let section = '';
  let rgb = false;
  const keys: Key[] = [];
  const indexOf = new Map<number, number>();
  const direct: [number, number][] = [];
  const fn: Record<string, [number, number, number][]> = { '[FN1]': [], '[FN2]': [] };
  for (const raw of text(file).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      section = line;
      continue;
    }
    if (section === '[OPT]' && /^RGBKb=/.test(line)) rgb = line.slice(6).trim() === '1';
    const m = /^K(\d+)=(.*)$/.exec(line);
    if (!m) continue;
    const f = m[2]!.split(',').map((x) => x.trim());
    if (section === '[KEY]' && f.length >= 8) {
      const [x1, y1, x2, y2] = f.slice(0, 4).map(num);
      const type = word(f[4]!);
      const index = num(f[7]!);
      indexOf.set(Number(m[1]), index);
      if (type === 2) keys.push([x1!, y1!, x2!, y2!, num(f[5]!), index]);
      else if (type === 9) direct.push([index, word(f[6]!)]);
    } else if (fn[section] && f.length >= 3) {
      const index = indexOf.get(Number(m[1]));
      if (index === undefined) continue;
      fn[section]!.push([index, ...fnField(word(f[0]!), word(f[1]!), word(f[2]!))]);
    }
  }
  return { rgb, keys, direct, fn1: fn['[FN1]']!, fn2: fn['[FN2]']! };
}
