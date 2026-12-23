import { describe, expect, it } from 'vitest';
import { createImage, decodeGif, encodeGif, pattern, renderGallery } from '@openkey/tft';
import type { RgbaImage } from '@openkey/tft';

/** Mean difference per colour channel, 0–255. */
const difference = (a: RgbaImage, b: RgbaImage) => {
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) sum += Math.abs(a.data[i]! - b.data[i]!);
  return sum / (a.width * a.height * 3);
};

describe('GIF export', () => {
  it.each(['plasma', 'campfire', 'aurora'])('%s survives a round trip', (id) => {
    const frames = renderGallery(id, 64, 40, 8);
    const back = decodeGif(encodeGif(frames));
    expect(back).toHaveLength(8);
    frames.forEach((f, i) => {
      expect(back[i]!.image).toMatchObject({ width: 64, height: 40 });
      expect(back[i]!.delayMs).toBe(Math.max(20, Math.round(f.delayMs / 10) * 10));
      expect(difference(f.image, back[i]!.image)).toBeLessThan(3);
    });
  });

  it('keeps few colours exactly, and a still picture still', () => {
    const image = pattern('quadrants', 128, 128);
    const back = decodeGif(encodeGif([{ image, delayMs: 0 }]));
    expect(back).toHaveLength(1);
    expect(difference(image, back[0]!.image)).toBe(0);
  });

  it('survives noise, which fills the code table again and again', () => {
    const image = createImage(200, 120);
    let s = 1;
    for (let i = 0; i < image.data.length; i++)
      image.data[i] = i % 4 === 3 ? 255 : (s = (s * 16807) % 2147483647) % 256;
    const [back] = decodeGif(encodeGif([{ image, delayMs: 0 }]));
    expect(difference(image, back!.image)).toBeLessThan(25);
  });

  it('refuses nothing and mixed sizes', () => {
    expect(() => encodeGif([])).toThrow(RangeError);
    const mixed = [createImage(4, 4), createImage(5, 4)].map((image) => ({ image, delayMs: 50 }));
    expect(() => encodeGif(mixed)).toThrow(RangeError);
  });
});
