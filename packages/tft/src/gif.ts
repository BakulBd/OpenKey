import { decompressFrames, parseGIF } from 'gifuct-js';
import type { RgbaImage } from './image.js';

export interface AnimationFrame {
  image: RgbaImage;
  delayMs: number;
}

/** Default delay for GIF frames that declare 0 (browsers use ~100 ms). */
export const DEFAULT_GIF_DELAY_MS = 100;

/**
 * Every frame is unpacked twice: what it draws, and the whole picture after it. Together this many
 * pixels at four bytes each (512 MB) is where a browser tab gets into trouble.
 */
const MAX_PIXELS = 128 * 1024 * 1024;
export class GifTooLargeError extends RangeError {}

/**
 * Decodes an animated GIF into fully composited RGBA frames, honouring frame disposal so each
 * output frame is what a browser would show at that moment.
 */
export function decodeGif(bytes: Uint8Array): AnimationFrame[] {
  const gif = parseGIF(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  );
  const width = gif.lsd.width;
  const height = gif.lsd.height;
  let pixels = 0;
  for (const f of gif.frames)
    if ('image' in f)
      pixels += width * height + f.image.descriptor.width * f.image.descriptor.height;
  if (!pixels) throw new Error('This GIF has no picture in it.');
  if (pixels > MAX_PIXELS) throw new GifTooLargeError('This GIF is too large to unpack.');
  const frames = decompressFrames(gif, true);
  const canvas = new Uint8ClampedArray(width * height * 4);
  const out: AnimationFrame[] = [];
  let previous: Uint8ClampedArray | null = null;
  for (const f of frames) {
    if (f.disposalType === 3) previous = canvas.slice();
    const { left, top, width: fw, height: fh } = f.dims;
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const s = (y * fw + x) * 4;
        if (f.patch[s + 3] === 0) continue;
        const dx = left + x;
        const dy = top + y;
        if (dx >= width || dy >= height) continue;
        canvas.set(f.patch.subarray(s, s + 4), (dy * width + dx) * 4);
      }
    }
    out.push({
      image: { width, height, data: canvas.slice() },
      delayMs: f.delay || DEFAULT_GIF_DELAY_MS,
    });
    if (f.disposalType === 2) {
      // A frame may reach past the picture; clearing must not run on into the next row.
      const end = Math.min(left + fw, width);
      for (let y = top; y < top + fh; y++)
        if (left < end) canvas.fill(0, (y * width + left) * 4, (y * width + end) * 4);
    } else if (f.disposalType === 3 && previous) {
      canvas.set(previous);
    }
  }
  return out;
}

/** Evenly drops frames to fit `max`, summing the delays of dropped frames into the kept ones. */
export function decimateFrames(frames: AnimationFrame[], max: number): AnimationFrame[] {
  if (frames.length <= max) return frames;
  const out: AnimationFrame[] = [];
  const step = frames.length / max;
  for (let i = 0; i < max; i++) {
    const start = Math.floor(i * step);
    const end = Math.floor((i + 1) * step);
    const delay = frames.slice(start, end).reduce((s, f) => s + f.delayMs, 0);
    out.push({ image: frames[start]!.image, delayMs: delay });
  }
  return out;
}
