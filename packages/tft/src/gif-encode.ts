import type { AnimationFrame } from './gif.js';
import type { RgbaImage } from './image.js';

/**
 * A small GIF89a writer (per-frame palettes, endless loop), so an animation can leave OpenKey as an
 * ordinary file. Pictures from a keyboard screen are small: size matters less than faithful colours.
 */

/** Colours are counted on a 5-6-5 grid, the one the keyboard screens use themselves. */
const cell = (r: number, g: number, b: number) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);

interface Box {
  cells: number[];
  count: number;
}

/** Median cut: splits the busiest, widest box until there are 256 or nothing is left to split. */
function palette(img: RgbaImage): { colours: Uint8Array; index: Uint8Array } {
  const { data } = img;
  const count = new Uint32Array(65536);
  const sum = [new Float64Array(65536), new Float64Array(65536), new Float64Array(65536)] as const;
  for (let i = 0; i < data.length; i += 4) {
    const c = cell(data[i]!, data[i + 1]!, data[i + 2]!);
    count[c]!++;
    for (let k = 0; k < 3; k++) sum[k]![c]! += data[i + k]!;
  }
  const used: number[] = [];
  for (let c = 0; c < 65536; c++) if (count[c]) used.push(c);
  const channel = (c: number, k: number) => sum[k]![c]! / count[c]!;
  const spread = (b: Box) => {
    let best = 0;
    let by = 0;
    for (let k = 0; k < 3; k++) {
      let lo = 255;
      let hi = 0;
      for (const c of b.cells) {
        const v = channel(c, k);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > best) [best, by] = [hi - lo, k];
    }
    return { range: best, by };
  };
  const total = (cells: number[]) => cells.reduce((n, c) => n + count[c]!, 0);
  const boxes = [{ cells: used, count: total(used) }].map((b) => ({ ...b, ...spread(b) }));
  while (boxes.length < 256) {
    let at = -1;
    let score = 0;
    boxes.forEach((b, i) => {
      const s = b.cells.length > 1 ? b.range * Math.sqrt(b.count) : 0;
      if (s > score) [score, at] = [s, i];
    });
    if (at < 0) break;
    const b = boxes[at]!;
    const sorted = [...b.cells].sort((x, y) => channel(x, b.by) - channel(y, b.by));
    let half = 0;
    let cut = 0;
    while (cut < sorted.length - 1 && half + count[sorted[cut]!]! <= b.count / 2)
      half += count[sorted[cut++]!]!;
    cut = Math.max(1, cut);
    const parts = [sorted.slice(0, cut), sorted.slice(cut)].map((cells) => {
      const box = { cells, count: total(cells) };
      return { ...box, ...spread(box) };
    });
    boxes.splice(at, 1, ...parts);
  }
  const colours = new Uint8Array(768);
  const index = new Uint8Array(65536);
  boxes.forEach((b, i) => {
    for (let k = 0; k < 3; k++)
      colours[i * 3 + k] = Math.round(b.cells.reduce((n, c) => n + sum[k]![c]!, 0) / b.count);
    for (const c of b.cells) index[c] = i;
  });
  return { colours, index };
}

/** Variable-width LZW as GIF wants it, already cut into sub-blocks of up to 255 bytes. */
function lzw(pixels: Uint8Array, out: number[]): void {
  const CLEAR = 256;
  const END = 257;
  let block: number[] = [];
  let bits = 0;
  let held = 0;
  let size = 9;
  let next = 258;
  let table = new Map<number, number>();
  const flush = () => {
    if (block.length) {
      out.push(block.length);
      for (const b of block) out.push(b);
    }
    block = [];
  };
  const write = (code: number) => {
    held |= code << bits;
    bits += size;
    while (bits >= 8) {
      block.push(held & 255);
      if (block.length === 255) flush();
      held >>>= 8;
      bits -= 8;
    }
  };
  out.push(8);
  write(CLEAR);
  let prefix = pixels[0]!;
  for (let i = 1; i < pixels.length; i++) {
    const p = pixels[i]!;
    const key = (prefix << 8) | p;
    const known = table.get(key);
    if (known !== undefined) {
      prefix = known;
      continue;
    }
    write(prefix);
    if (next === 4096) {
      write(CLEAR);
      table = new Map();
      next = 258;
      size = 9;
    } else {
      if (next === 1 << size) size++;
      table.set(key, next++);
    }
    prefix = p;
  }
  write(prefix);
  write(END);
  if (bits) block.push(held & 255);
  flush();
  out.push(0);
}

/** All frames must have the size of the first. A still image becomes a GIF with one frame. */
export function encodeGif(frames: readonly AnimationFrame[]): Uint8Array {
  const first = frames[0]?.image;
  if (!first) throw new RangeError('a GIF needs at least one frame');
  const { width, height } = first;
  const out: number[] = [];
  const text = (s: string) => {
    for (const c of s) out.push(c.charCodeAt(0));
  };
  const word = (n: number) => out.push(n & 255, (n >> 8) & 255);
  text('GIF89a');
  word(width);
  word(height);
  out.push(0x70, 0, 0);
  if (frames.length > 1) {
    out.push(0x21, 0xff, 11);
    text('NETSCAPE2.0');
    out.push(3, 1, 0, 0, 0);
  }
  for (const { image, delayMs } of frames) {
    if (image.width !== width || image.height !== height)
      throw new RangeError('all frames must have the same size');
    const { colours, index } = palette(image);
    // Viewers replace delays below 20 ms with 100 ms.
    const delay = frames.length > 1 ? Math.min(65535, Math.max(2, Math.round(delayMs / 10))) : 0;
    out.push(0x21, 0xf9, 4, 0x04);
    word(delay);
    out.push(0, 0, 0x2c);
    word(0);
    word(0);
    word(width);
    word(height);
    out.push(0x87);
    for (const v of colours) out.push(v);
    const pixels = new Uint8Array(width * height);
    for (let i = 0; i < pixels.length; i++) {
      const o = i * 4;
      pixels[i] = index[cell(image.data[o]!, image.data[o + 1]!, image.data[o + 2]!)]!;
    }
    lzw(pixels, out);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
