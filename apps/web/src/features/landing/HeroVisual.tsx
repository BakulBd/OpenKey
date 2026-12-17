import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/i18n.js';

const PALETTES = {
  aurora: ['#43dce3', '#6979ff', '#cf84ff'],
  sunset: ['#ffb648', '#ff597c', '#a56bff'],
  mint: ['#a8f284', '#40dfac', '#31c4ed'],
  ice: ['#b4dcff', '#e3ebff', '#b4cefc'],
} as const;
type Palette = keyof typeof PALETTES;

const SCREEN = 96;
const SHOWS = ['kitty', 'plasma', 'kitty-walk', 'aurora'] as const;

// Each row spans fifteen key units. Modifier widths stagger the letter rows.
const ROWS: (string | [string, number])[][] = [
  ['Esc', ...'1234567890-=', ['⌫', 2]],
  [['Tab', 1.5], ...'QWERTYUIOP[]', ['\\', 1.5]],
  [['Caps', 1.75], ..."ASDFGHJKL;'", ['Enter', 2.25]],
  [['Shift', 2.25], ...'ZXCVBNM,./', ['Shift', 2.75]],
  [['Ctrl', 1.25], ['◆', 1.25], ['Alt', 1.25], ['━', 6.25], 'Fn', '←', '↓', '↑', '→'],
];

/**
 * Hero illustration: a keyboard whose screen plays OpenKey's own gallery animations and whose keys
 * glow in a slow wave. Drawn locally (SVG + one canvas); the animation code loads after first paint
 * and stops for reduced-motion users.
 */
export function HeroVisual() {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  const [palette, setPalette] = useState<Palette>('aurora');
  const [paused, setPaused] = useState(
    () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [visible, setVisible] = useState(true);
  const [index, setIndex] = useState(0);
  const playing = visible && !paused;
  useEffect(() => {
    const canvas = ref.current!;
    let onScreen = true;
    const update = () => setVisible(!document.hidden && onScreen);
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = !!entry?.isIntersecting;
      update();
    });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    let timer = 0;
    let alive = true;
    void import('@openkey/tft')
      .then(({ renderGallery, galleryAnimation }) => {
        if (!alive) return;
        const id = SHOWS[index]!;
        const frames = renderGallery(id, SCREEN, SCREEN);
        const delay = galleryAnimation(id)!.delayMs;
        let i = 0;
        const draw = () => {
          const f = frames[i % frames.length]!;
          ctx.putImageData(
            new ImageData(new Uint8ClampedArray(f.image.data), SCREEN, SCREEN),
            0,
            0,
          );
          i++;
          if (playing)
            timer = window.setTimeout(() => {
              if (i * delay >= 4000 && i % frames.length === 0)
                setIndex((index + 1) % SHOWS.length);
              else draw();
            }, delay);
        };
        draw();
      })
      .catch(() => {
        /* The keyboard preview stays usable if the optional gallery is offline. */
      });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [playing, index]);

  const u = 26;
  const gap = 4;
  const w = 15 * u + 2 * 18;
  return (
    <section
      className="hero-preview"
      aria-label={t('preview.lighting')}
      style={{ '--light': PALETTES[palette][1] } as CSSProperties}
    >
      <div className="preview-header">
        <span>
          <Icon name="rgb" size={17} /> {t('preview.lighting')}
        </span>
        <button
          type="button"
          className="preview-motion"
          aria-label={t(paused ? 'preview.play' : 'preview.pause')}
          onClick={() => setPaused(!paused)}
        >
          <Icon name={paused ? 'play' : 'pause'} size={16} />
        </button>
      </div>
      <div className="hero-visual" aria-hidden="true" data-playing={playing}>
        <svg viewBox={`0 0 ${w + 150} ${5 * u + 60}`} className="hero-kb">
          <defs>
            <linearGradient id="hv-case" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--hv-case-top)" />
              <stop offset="1" stopColor="var(--hv-case-bottom)" />
            </linearGradient>
            <linearGradient id="hv-edge" x1="0" y1="0" x2="1" y2="0">
              {PALETTES[palette].map((color, i) => (
                <stop key={i} offset={i / 2} stopColor={color} />
              ))}
            </linearGradient>
            <linearGradient id="hv-cap" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity=".14" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect
            x="2"
            y="2"
            width={w + 146}
            height={5 * u + 56}
            rx="18"
            fill="url(#hv-case)"
            stroke="url(#hv-edge)"
            strokeWidth="2"
          />
          <rect x="18" y="166" rx="2" width="388" height="3" fill="url(#hv-edge)" />
          {ROWS.map((row, r) => {
            let offset = 0;
            return row.map((key, c) => {
              const [legend, units] = typeof key === 'string' ? ([key, 1] as const) : key;
              const x = 18 + offset * u;
              const y = 26 + r * u;
              offset += units;
              return (
                <g key={c} transform={`translate(${x},${y})`}>
                  <rect x="1" y="3" width={units * u - 2} height={u - 2} rx="5" fill="#0e111b" />
                  <rect
                    className="hv-key"
                    style={
                      {
                        '--key-light':
                          PALETTES[palette][Math.min(2, Math.floor((x - 18) / (5 * u)))],
                        animationDelay: `${(c + r) * 0.13 - 3.6}s`,
                      } as CSSProperties
                    }
                    x={gap / 2}
                    y={gap / 2}
                    width={units * u - gap}
                    height={u - gap}
                    rx="5"
                  />
                  <rect
                    x="2"
                    y="2"
                    width={units * u - gap}
                    height={u - gap - 2}
                    rx="5"
                    fill="url(#hv-cap)"
                  />
                  <text x={(units * u) / 2} y={u / 2 + 3} textAnchor="middle" className="hv-label">
                    {legend}
                  </text>
                </g>
              );
            });
          })}
          <rect x={w + 10} y="22" width="118" height="118" rx="12" fill="#07080c" />
          <circle cx={w + 69} cy={5 * u + 30} r="12" className="hv-knob" />
          <path
            d={`M${w + 69} ${5 * u + 20}v5`}
            stroke="#e1e5ff"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <canvas
          ref={ref}
          width={SCREEN}
          height={SCREEN}
          className="hero-screen"
          style={{
            left: `${((w + 21) / (w + 150)) * 100}%`,
            top: `${(33 / (5 * u + 60)) * 100}%`,
            width: `${(96 / (w + 150)) * 100}%`,
          }}
        />
      </div>
      <div className="preview-footer">
        <span>{t(`preview.${palette}`)}</span>
        <div className="preview-colors" role="group" aria-label={t('preview.colors')}>
          {(Object.keys(PALETTES) as Palette[]).map((p) => (
            <button
              key={p}
              type="button"
              aria-label={t(`preview.${p}`)}
              title={t(`preview.${p}`)}
              aria-pressed={palette === p}
              onClick={() => setPalette(p)}
            >
              <span
                style={{ background: 'linear-gradient(120deg,' + PALETTES[p].join(',') + ')' }}
              />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
