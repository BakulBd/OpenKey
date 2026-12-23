import { createImage, galleryAnimation, renderGallery } from '@openkey/tft';
import type { RgbaImage } from '@openkey/tft';

/** Draws gallery thumbnails away from the page, so scrolling through many of them stays smooth. */
export interface ThumbJob {
  id: string;
  width: number;
  height: number;
  /** One picture from the middle of the loop: ready at once, while the animation is drawn. */
  still?: boolean;
}
export interface ThumbDone extends ThumbJob {
  delayMs: number;
  frames: Uint8ClampedArray<ArrayBuffer>[];
}

addEventListener('message', (e: MessageEvent<ThumbJob>) => {
  const { id, width, height, still } = e.data;
  const animation = galleryAnimation(id)!;
  let images: RgbaImage[] = [];
  // One picture that cannot be drawn must not stop the queue: it comes back without frames.
  try {
    if (still) {
      const image = createImage(width, height);
      animation.paint(image, 0.3);
      images = [image];
    } else images = renderGallery(id, width, height).map((f) => f.image);
  } catch (err) {
    console.error(`OpenKey: could not draw ${id}`, err);
  }
  const frames = images.map((image) => new Uint8ClampedArray(image.data));
  const done: ThumbDone = { ...e.data, frames, delayMs: animation.delayMs };
  (self as unknown as Worker).postMessage(
    done,
    frames.map((f) => f.buffer),
  );
});
