import { decodeGif, fromRgb565le } from '@openkey/tft';
import type { AnimationFrame } from '@openkey/tft';
import type { TftFrame } from '@openkey/core';
import type { StoredRecord } from '../../state/db.js';

/** Inputs larger than this are refused before decoding: the panel is tiny and decoding is in-memory. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const MAX_PHOTOS = 12;

export async function decodeFile(file: File): Promise<AnimationFrame[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file.type === 'image/gif' || (bytes[0] === 0x47 && bytes[1] === 0x49))
    return decodeGif(bytes);
  const bmp = await createImageBitmap(file);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return [{ image: { width: d.width, height: d.height, data: d.data }, delayMs: 0 }];
}

/** A picture kept in this browser, exactly as it went to the screen. */
export interface KeptPicture {
  frames: { delayMs: number; pixels: number[] }[];
  /** Missing in projects saved by older versions, which put the size into the name only. */
  width?: number;
  height?: number;
}
export function toKept(frames: TftFrame[], width: number, height: number): KeptPicture {
  return {
    width,
    height,
    frames: frames.map((f) => ({ delayMs: f.delayMs, pixels: Array.from(f.pixels) })),
  };
}
export function fromKept(r: StoredRecord<KeptPicture>): AnimationFrame[] | null {
  const named = /^(\d+)×(\d+)/.exec(r.name);
  const width = r.data.width ?? Number(named?.[1]);
  const height = r.data.height ?? Number(named?.[2]);
  if (!width || !height || !r.data.frames.length) return null;
  if (r.data.frames.some((f) => f.pixels.length !== width * height * 2)) return null;
  return r.data.frames.map((f) => ({
    delayMs: f.delayMs,
    image: fromRgb565le(Uint8Array.from(f.pixels), width, height),
  }));
}
