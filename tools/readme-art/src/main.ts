/**
 * Draws the two animated pictures of the README from OpenKey's own data (pnpm readme:art):
 *   docs/images/hero.svg  the AK820 MAX types the project's name, then a lighting effect crosses it
 *   docs/images/flow.svg  what happens between plugging a keyboard in and a verified change
 * They are plain SVG with CSS animations: no script, no external file, still for readers who ask
 * for reduced motion.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { KeyboardLayout } from '@openkey/core';
import { LAYOUTS } from '@openkey/devices';
import {
  CAPS,
  COLORS,
  HERO_EXTRAS,
  ROOT,
  boardSvg,
  film,
  filmStrip,
  fontFaces,
  n,
} from '../../art/src/board.js';

const OUT = path.join(ROOT, 'docs/images');
const STILL = '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';
const FONTS = `${fontFaces()}
text{font-family:'National Park',sans-serif;font-weight:600}
.body{font-family:'Atkinson Hyperlegible Next',sans-serif;font-weight:400}`;

/** The start page's paints: petrol, sea green, sand. */
const PAINTS = ['#0f6d74', '#4fb5a8', '#f2ca80'];

function hero(): string {
  const layout: KeyboardLayout = { ...LAYOUTS['ak820-max']!, extras: HERO_EXTRAS };
  const cat = filmStrip('kitty', 48);
  const W = 1200;
  const LOOP = 12;
  const word = 'OpenKey';
  const typedAt = (i: number) => 0.7 + i * 0.36;
  const unit = (W - 104) / (layout.width + 0.48);

  const board = boardSvg(layout, {
    unit,
    key: (k) => {
      const hits = [...word].flatMap((c, i) =>
        c.toUpperCase() === k.label ? [`press ${LOOP}s ${n(typedAt(i))}s infinite backwards`] : [],
      );
      const paint = Math.floor((k.x + k.y * 1.4) / 7.5) % PAINTS.length;
      const at = 4.2 + ((k.x + k.y * 1.4) / (layout.width + layout.height * 1.4)) * 3;
      return {
        ...(hits.length ? { attrs: `style="animation:${hits.join(',')}"` } : {}),
        ...(k.usage === 0x29
          ? {}
          : {
              paint: {
                fill: PAINTS[paint]!,
                ink: paint ? COLORS.legend : '#fff',
                attrs: `class="lit" style="animation-delay:${n(at)}s"`,
              },
            }),
      };
    },
    screen: film(cat, 'class="cat"'),
  });
  const letters = [...word]
    .map((c, i) => `<tspan class="ch" style="animation-delay:${n(typedAt(i))}s">${c}</tspan>`)
    .join('');
  const top = 186;
  const H = Math.round(top + board.height + 52);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">OpenKey</title>
<desc id="d">An AJAZZ AK820 MAX types the name OpenKey, then a lighting effect crosses its keys.</desc>
<style>${FONTS}
.lit{opacity:0;animation:lit ${LOOP}s linear infinite backwards}
.cat{animation:cat ${cat.ms}ms steps(${cat.frames}) infinite}
.ch{animation:type ${LOOP}s steps(1) infinite backwards}
@keyframes cat{to{transform:translateY(${-100 * cat.frames}px)}}
@keyframes press{0%{transform:translateY(0)}.5%{transform:translateY(4px)}1.8%{transform:translateY(4px)}2.6%{transform:translateY(0)}}
@keyframes lit{0%{opacity:0}2%{opacity:1}22%{opacity:1}28%{opacity:0}100%{opacity:0}}
@keyframes type{0%{fill-opacity:1}88%{fill-opacity:1}89%{fill-opacity:.14}100%{fill-opacity:.14}}
${STILL}
</style>
<rect width="${W}" height="${H}" rx="14" fill="${COLORS.bg}"/>
<text x="50" y="134" font-size="112" style="font-weight:750;letter-spacing:-.015em" fill="${COLORS.text}">${letters}</text>
<text class="body" x="566" y="98" font-size="27" fill="${COLORS.text2}">Set up your keyboard in the browser.<tspan x="566" dy="37">Nothing to install, nothing to sign up for.</tspan></text>
<g transform="translate(52 ${top})">${board.svg}</g>
</svg>
`;
}

function flow(): string {
  const steps: [string, string][] = [
    ['Plug in', 'USB, 2.4 GHz or serial'],
    ['Recognise', 'identity and reports'],
    ['Edit', 'nothing is sent yet'],
    ['Review', 'every change listed'],
    ['Write', 'after you confirm'],
    ['Read back', 'verified or restored'],
  ];
  const W = 1200;
  const H = 176;
  const LOOP = 9;
  const gap = 6;
  const w = (W - 104 - gap * (steps.length - 1)) / steps.length;
  const cap = (x: number, [side, top]: readonly string[]) =>
    `<rect x="${n(x)}" y="36" width="${n(w)}" height="66" rx="8" fill="${side}"/><rect x="${n(x + 5)}" y="38" width="${n(w - 10)}" height="54" rx="6" fill="${top}"/>`;
  const keys = steps.map(([title, text], i) => {
    const x = 52 + i * (w + gap);
    const delay = `style="animation-delay:${n((i / steps.length) * LOOP)}s"`;
    return (
      `<g class="press" ${delay}>${cap(x, CAPS.alpha)}<g class="on" ${delay}>${cap(x, ['#063b41', COLORS.accent])}</g>` +
      `<text x="${n(x + 17)}" y="72" font-size="23" fill="${COLORS.text}">${title}</text>` +
      `<text x="${n(x + 17)}" y="72" font-size="23" fill="#fff" class="on" ${delay}>${title}</text></g>` +
      `<text class="body" x="${n(x + 5)}" y="133" font-size="17.5" fill="${COLORS.text2}">${text}</text>`
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">How a change reaches the keyboard</title>
<desc id="d">${steps.map(([a, b], i) => `${i + 1}. ${a}: ${b}.`).join(' ')}</desc>
<style>${FONTS}
.on{opacity:0;animation:on ${LOOP}s linear infinite backwards}
.press{animation:press ${LOOP}s linear infinite backwards}
@keyframes on{0%{opacity:0}1%{opacity:1}16%{opacity:1}18%{opacity:0}100%{opacity:0}}
@keyframes press{0%{transform:translateY(0)}1%{transform:translateY(4px)}16%{transform:translateY(4px)}18%{transform:translateY(0)}}
${STILL}
</style>
<rect width="${W}" height="${H}" rx="14" fill="${COLORS.bg}"/>
${keys.join('\n')}
</svg>
`;
}

await writeFile(path.join(OUT, 'hero.svg'), hero());
await writeFile(path.join(OUT, 'flow.svg'), flow());
console.log('Drew docs/images/hero.svg and docs/images/flow.svg.');
