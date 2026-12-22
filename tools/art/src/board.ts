import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { galleryAnimation, renderGallery } from '@openkey/tft';
import { capTone } from '../../../apps/web/src/components/cap-tone.js';
import type { CapTone } from '../../../apps/web/src/components/cap-tone.js';

/** The keyboard drawing of the app (KeyboardView, styles.css) for pictures outside it. */

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** The app's light colours (apps/web/src/styles.css). */
export const COLORS = {
  bg: '#e6e8e6',
  text: '#171b1a',
  text2: '#404846',
  line: '#a4aca8',
  accent: '#0a5a62',
  case: '#9aa29e',
  legend: '#1a1f1d',
};
export const CAPS: Record<CapTone, [side: string, top: string, legend: string]> = {
  alpha: ['#cfd3ce', '#f7f8f4', COLORS.legend],
  mod: ['#8b9490', '#b9c1bd', COLORS.legend],
  esc: ['#9c2c11', '#d2411d', '#ffffff'],
};

export const n = (v: number) => String(Math.round(v * 100) / 100);
export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const fontFile = (name: string) =>
  readFileSync(path.join(ROOT, 'apps/web/src/fonts', name)).toString('base64');

/** The two typefaces as data URIs, for pictures that a browser renders without the app. */
export const fontFaces = () => `
@font-face{font-family:'National Park';font-weight:200 800;src:url(data:font/woff2;base64,${fontFile('national-park-latin-wght-normal.woff2')}) format('woff2')}
@font-face{font-family:'Atkinson Hyperlegible Next';font-weight:200 800;src:url(data:font/woff2;base64,${fontFile('atkinson-hyperlegible-next-latin-wght-normal.woff2')}) format('woff2')}`;

/** Three caps and a space bar: the mark on the app icon. `s` is the side of a square drawing area. */
export function mark(x: number, y: number, s: number): string {
  const gap = s * 0.045;
  const w = (s - 2 * gap) / 3;
  const h = (s - gap) / 2;
  const cap = (cx: number, cy: number, cw: number, [side, top]: readonly string[]) =>
    `<rect x="${n(cx)}" y="${n(cy)}" width="${n(cw)}" height="${n(h)}" rx="${n(s * 0.055)}" fill="${side}"/>` +
    `<rect x="${n(cx + s * 0.03)}" y="${n(cy + s * 0.018)}" width="${n(cw - s * 0.06)}" height="${n(h - s * 0.085)}" rx="${n(s * 0.04)}" fill="${top}"/>`;
  return [
    cap(x, y, w, CAPS.esc),
    cap(x + w + gap, y, w, CAPS.alpha),
    cap(x + 2 * (w + gap), y, w, CAPS.alpha),
    cap(x, y + h + gap, s, CAPS.mod),
  ].join('');
}

export interface BoardOptions {
  /** Pixels per key unit. */
  unit: number;
  /** Extra attributes for a key, and a painted face drawn over its moulded one. */
  key?: (
    k: PhysicalKey,
  ) => { attrs?: string; paint?: { fill: string; ink: string; attrs: string } } | undefined;
  /** What the board's screen shows, given its place. */
  screen?: (x: number, y: number, w: number, h: number) => string;
}

/** A gallery animation as one tall PNG strip, frame under frame, for pictures and CSS steps. */
export function filmStrip(id: string, size: number): { uri: string; frames: number; ms: number } {
  const frames = renderGallery(id, size, size);
  const rows = Buffer.alloc(frames.length * size * (1 + size * 3));
  let at = 0;
  for (const { image } of frames)
    for (let y = 0; y < size; y++) {
      rows[at++] = 0;
      for (let x = 0; x < size; x++)
        for (let c = 0; c < 3; c++) rows[at++] = image.data[(y * size + x) * 4 + c]!;
    }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size * frames.length, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return {
    uri: `data:image/png;base64,${png.toString('base64')}`,
    frames: frames.length,
    ms: frames.length * galleryAnimation(id)!.delayMs,
  };
}

/** The strip inside the board's screen; `attrs` can animate it. */
export const film = (strip: ReturnType<typeof filmStrip>, attrs = '') =>
  ((x, y, w, h) =>
    `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" viewBox="0 0 100 100"><image href="${strip.uri}" width="100" height="${100 * strip.frames}" style="image-rendering:pixelated" ${attrs}/></svg>`) satisfies BoardOptions['screen'];

/** The board with its top left corner at 0,0, including the case around the keys. */
export function boardSvg(layout: KeyboardLayout, o: BoardOptions) {
  const U = o.unit;
  const pad = U * 0.24;
  const g = U * 0.05;
  const width = layout.width * U + 2 * pad;
  const height = layout.height * U + 2 * pad;
  const keys = layout.keys.map((k) => {
    const [side, top, ink] = CAPS[capTone(k)];
    const [x, y] = [pad + k.x * U + g / 2, pad + k.y * U + g / 2];
    const [w, h] = [k.w * U - g, k.h * U - g];
    const { label } = k;
    // Words are smaller than single characters, long words on narrow caps smaller still.
    const room = w - U * 0.32;
    const size = label.length === 1 ? U * 0.3 : Math.min(U * 0.2, room / label.length / 0.53);
    const face = (fill: string, color: string) =>
      `<rect x="${n(x + U * 0.074)}" y="${n(y + U * 0.037)}" width="${n(w - U * 0.148)}" height="${n(h - U * 0.167)}" rx="${n(U * 0.09)}" fill="${fill}"/>` +
      (label && size > U * 0.12
        ? `<text x="${n(x + U * 0.17)}" y="${n(y + U * 0.12 + size)}" font-size="${n(size)}" fill="${color}">${esc(label)}</text>`
        : '');
    const extra = o.key?.(k);
    const turn = k.angle
      ? ` transform="rotate(${n(k.angle)} ${n(x + w / 2)} ${n(y + h / 2)})"`
      : '';
    return (
      `<g${turn}><g ${extra?.attrs ?? ''}>` +
      `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(U * 0.11)}" fill="${side}"/>` +
      face(top, ink) +
      (extra?.paint
        ? `<g ${extra.paint.attrs}>${face(extra.paint.fill, extra.paint.ink)}</g>`
        : '') +
      '</g></g>'
    );
  });
  const extras = (layout.extras ?? []).map((e) => {
    const [x, y, w, h] = [pad + e.x * U, pad + e.y * U, e.w * U - g, e.h * U - g];
    if (e.kind === 'screen')
      return (
        `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(U * 0.07)}" fill="#0b0d0c"/>` +
        (o.screen?.(x + U * 0.07, y + U * 0.07, w - U * 0.14, h - U * 0.14) ?? '')
      );
    const r = Math.min(w, h) / 2;
    return (
      `<circle cx="${n(x + w / 2)}" cy="${n(y + h / 2)}" r="${n(r)}" fill="${CAPS.mod[0]}"/>` +
      `<circle cx="${n(x + w / 2)}" cy="${n(y + h / 2)}" r="${n(r * 0.8)}" fill="${CAPS.mod[1]}"/>` +
      `<path d="M${n(x + w / 2)} ${n(y + h / 2 - r * 0.7)}v${n(r * 0.36)}" stroke="${CAPS.esc[1]}" stroke-width="${n(U * 0.055)}"/>`
    );
  });
  return {
    width,
    height,
    svg:
      `<rect width="${n(width)}" height="${n(height)}" rx="${n(U * 0.28)}" fill="${COLORS.case}"/>` +
      extras.join('') +
      keys.join('\n'),
  };
}

/** The AK820 MAX of the start page, with its screen and knob where the real board has them. */
export const HERO_EXTRAS: KeyboardLayout['extras'] = [
  { id: 'screen', kind: 'screen', x: 14, y: 0, w: 1.1, h: 1.05 },
  { id: 'knob', kind: 'knob', x: 15.25, y: 0, w: 1, h: 1 },
];
