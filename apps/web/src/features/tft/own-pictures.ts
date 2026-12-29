import { GifTooLargeError, decodeGif, fitImage, fromRgb565le, slideshow } from '@openkey/tft';
import type { AnimationFrame } from '@openkey/tft';
import type { TftFrame } from '@openkey/core';
import type { StoredRecord } from '../../state/db.js';
import type { Pick, ScreenSize, pictureRequests } from './choice.js';

/** Inputs larger than this are refused before decoding: the panel is tiny and decoding is in-memory. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const MAX_PHOTOS = 12;

/** Unpacking is the slow part: not started for a file nobody waits for any more. */
export async function decodeFile(file: File, wanted = () => true): Promise<AnimationFrame[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!wanted()) return [];
  if (file.type === 'image/gif' || (bytes[0] === 0x47 && bytes[1] === 0x49))
    return decodeGif(bytes);
  const bmp = await createImageBitmap(file);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return [{ image: { width: d.width, height: d.height, data: d.data }, delayMs: 0 }];
}

export async function decodeSelection(
  files: File[],
  size: { width: number; height: number },
  current: () => boolean,
): Promise<AnimationFrame[] | undefined> {
  if (files.length === 1) return decodeFile(files[0]!, current);
  // Keep only a panel-sized first frame while opening the next photo.
  const images = [];
  for (const file of files) {
    const frames = await decodeFile(file, current);
    if (!current()) return;
    images.push(fitImage(frames[0]!.image, size.width, size.height));
  }
  return slideshow(images, size.width, size.height);
}

export function ownSelection(
  requests: ReturnType<typeof pictureRequests>,
  size: ScreenSize,
  onPick: Pick,
  slideshowName: string,
  report: (reason: 'badType' | 'tooLarge' | 'gifLimit' | 'decodeFailed') => void,
) {
  const pick: Pick = (choice, frames) => {
    requests.cancel();
    onPick(choice, frames);
  };

  const open = async (list: File[]) => {
    const files = list.slice(0, MAX_PHOTOS);
    if (!files.length) return;
    const current = requests.start();
    if (files.some((f) => !IMAGE_TYPES.includes(f.type))) return report('badType');
    if (files.some((f) => f.size > MAX_FILE_BYTES)) return report('tooLarge');
    try {
      const frames = await decodeSelection(files, size, current);
      if (!current() || !frames) return;
      const name = files[0]!.name.replace(/\.[^.]+$/, '');
      onPick(
        { id: `file:${name}`, name: files.length === 1 ? name : slideshowName, own: true },
        frames,
      );
    } catch (error) {
      if (current()) report(error instanceof GifTooLargeError ? 'gifLimit' : 'decodeFailed');
    }
  };
  return { open, pick, cancel: requests.cancel };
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
