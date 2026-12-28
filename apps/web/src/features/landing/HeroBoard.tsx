import { useEffect, useMemo, useRef, useState } from 'react';
import { domCodeToUsage, hexToRgb } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import ak820 from '@openkey/devices/layouts/ak820-max.json' with { type: 'json' };
import { Icon } from '../../components/Icon.js';
import { KeyboardView } from '../../components/KeyboardView.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { useReducedMotion } from '../../state/useReducedMotion.js';
import type { Look, Scene } from '../rgb/effect-look.js';
import { useLights } from '../rgb/useLights.js';

/** The AK820 MAX, with its screen and knob drawn roughly where the real board has them. */
const BOARD: KeyboardLayout = {
  ...(ak820 as KeyboardLayout),
  extras: [
    { id: 'screen', kind: 'screen', x: 14, y: 0, w: 1.1, h: 1.05 },
    { id: 'knob', kind: 'knob', x: 15.25, y: 0, w: 1, h: 1 },
  ],
};

const VIEWS = [
  ['keymap', 'landing.feat.keymap'],
  ['lighting', 'landing.feat.lighting'],
  ['actuation', 'nav.actuation'],
] as const satisfies readonly (readonly [string, MessageKey])[];
type View = (typeof VIEWS)[number][0];

/** A few remaps people really make. */
const REMAPS: Record<string, string> = {
  Caps: 'Ctrl',
  H: '←',
  J: '↓',
  K: '↑',
  L: '→',
  F9: 'Prev',
  F10: 'Play',
  F11: 'Next',
  F12: 'Macro 1',
  PgUp: 'Vol +',
  PgDn: 'Vol −',
};
const PAINTS = ['#0f6d74', '#4fb5a8', '#f2ca80', '#df5128', '#f4f6f2', '#0b0d0c'];
/** What the lighting view can play; null is painting by hand. */
const EFFECTS = [
  [null, 'hero.effect.paint'],
  ['wave', 'hero.effect.wave'],
  ['ripple', 'hero.effect.ripple'],
  ['rain', 'hero.effect.rain'],
] as const satisfies readonly (readonly [Look | null, MessageKey])[];
type Effect = (typeof EFFECTS)[number][0];
const FAST = new Set(['W', 'A', 'S', 'D']);

const travel = (k: PhysicalKey) =>
  FAST.has(k.label) ? 0.4 : k.label === 'Space' ? 2 : k.w > 1 ? 1.6 : k.x >= 13 ? 0.8 : 1.2;

/** Short travel is drawn dark, long travel light (one hue, petrol). */
function travelColor(mm: number): string {
  const at = Math.min(1, Math.max(0, (mm - 0.4) / 1.6));
  const mix = (a: number, b: number) =>
    Math.round(a + (b - a) * at)
      .toString(16)
      .padStart(2, '0');
  return `#${mix(0x0a, 0xd6)}${mix(0x5a, 0xe6)}${mix(0x62, 0xe4)}`;
}

const startPaint = (): Record<string, string> =>
  Object.fromEntries(
    BOARD.keys.map((k) => [
      k.id,
      FAST.has(k.label) || k.usage === 0x29
        ? PAINTS[3]!
        : PAINTS[Math.floor((k.x + k.y * 1.4) / 7.5) % 3]!,
    ]),
  );

/** The board's little screen: OpenKey's own gallery animations, loaded after the first paint. */
function Screen({ playing }: { playing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const SIZE = 64;
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    let timer = 0;
    let alive = true;
    void import('@openkey/tft')
      .then(({ renderGallery, galleryAnimation }) => {
        const frames = renderGallery('kitty', SIZE, SIZE);
        const delay = galleryAnimation('kitty')!.delayMs;
        const draw = (i: number) => {
          if (!alive) return;
          const { data } = frames[i % frames.length]!.image;
          ctx.putImageData(new ImageData(new Uint8ClampedArray(data), SIZE, SIZE), 0, 0);
          if (playing) timer = window.setTimeout(() => draw(i + 1), delay);
        };
        draw(0);
      })
      .catch(() => {
        /* The board is complete without its animation. */
      });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [playing]);
  return <canvas ref={ref} width={SIZE} height={SIZE} className="hero-screen" />;
}

/** Keys held on the visitor's own keyboard. Nothing is stored, sent or prevented. */
function useHeldKeys(): ReadonlySet<number> {
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const change = (e: KeyboardEvent, down: boolean) => {
      const usage = domCodeToUsage(e.code);
      if (usage === undefined) return;
      setHeld((now) => {
        if (now.has(usage) === down) return now;
        const next = new Set(now);
        if (down) next.add(usage);
        else next.delete(usage);
        return next;
      });
    };
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement && !!e.target.closest('input, textarea, select, dialog');
    const down = (e: KeyboardEvent) => {
      if (!typing(e)) change(e, true);
    };
    const up = (e: KeyboardEvent) => change(e, false);
    const clear = () => setHeld(new Set());
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', clear);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', clear);
    };
  }, []);
  return held;
}

/**
 * The start page's picture is the product: the same keyboard drawing the editors use, showing a key
 * map, per-key colours or key travel, and following the keys the visitor presses.
 */
export function HeroBoard() {
  const t = useT();
  const held = useHeldKeys();
  const [view, setView] = useState<View>('keymap');
  const [key, setKey] = useState<PhysicalKey | null>(null);
  const [brush, setBrush] = useState(PAINTS[3]!);
  const [paint, setPaint] = useState(startPaint);
  const [effect, setEffect] = useState<Effect>('wave');
  const box = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  const [playing, setPlaying] = useState(!still);
  useEffect(() => setPlaying(!still), [still]);
  const screen = useMemo(() => <Screen playing={playing} />, [playing]);
  const running = view === 'lighting' ? effect : null;
  const scene = useMemo<Scene | null>(
    () =>
      running && {
        look: running,
        color: hexToRgb(brush),
        rainbow: running === 'wave',
        brightness: 1,
        speed: 0.45,
        direction: running === 'rain' ? 'down' : 'right',
      },
    [running, brush],
  );
  useLights(box, BOARD, scene, playing);
  const use = (k: PhysicalKey) => {
    if (running) return;
    if (view === 'lighting') setPaint((p) => ({ ...p, [k.id]: brush }));
    else setKey(k);
  };
  const caption =
    key && view === 'keymap'
      ? t('hero.sends', { key: key.label, action: REMAPS[key.label] ?? key.label })
      : key && view === 'actuation'
        ? t('hero.travels', { key: key.label, mm: travel(key).toFixed(1) })
        : t(running ? `hero.effect.${running}.d` : `hero.hint.${view}`);
  return (
    <section className="hero-board" aria-label={t('hero.board')}>
      <div className="hero-bar">
        <div className="hero-views" role="group" aria-label={t('hero.view')}>
          {VIEWS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="view-key"
              aria-pressed={view === id}
              onClick={() => setView(id)}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <p className="hero-caption" role="status">
          {caption}
        </p>
        {view === 'lighting' && (
          <div className="hero-effects" role="group" aria-label={t('rgb.effects')}>
            {EFFECTS.map(([id, label]) => (
              <button
                key={label}
                type="button"
                className="chip"
                aria-pressed={effect === id}
                onClick={() => setEffect(id)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        )}
        {view === 'lighting' && running !== 'wave' && (
          <div className="hero-paints" role="group" aria-label={t('hero.colours')}>
            {PAINTS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                aria-pressed={brush === c}
                style={{ background: c }}
                onClick={() => setBrush(c)}
              />
            ))}
          </div>
        )}
      </div>
      <div ref={box} className={running ? 'lit' : undefined}>
        <KeyboardView
          layout={BOARD}
          label={t('hero.board')}
          selected={view === 'lighting' ? null : (key?.slot ?? null)}
          legend={(k) =>
            view === 'keymap'
              ? REMAPS[k.label]
              : view === 'actuation'
                ? travel(k).toFixed(1)
                : undefined
          }
          fill={(k) =>
            view === 'lighting'
              ? running
                ? undefined
                : paint[k.id]
              : view === 'actuation'
                ? travelColor(travel(k))
                : undefined
          }
          highlight={(k) => view === 'keymap' && k.label in REMAPS}
          pressed={(k) => held.has(k.usage)}
          onKey={use}
          onKeyDrag={use}
          screen={screen}
        />
      </div>
      <p className="hero-foot small muted">
        <span>{t('hero.private')}</span>
        <button
          type="button"
          className="link-button"
          aria-pressed={!playing}
          onClick={() => setPlaying(!playing)}
        >
          <Icon name={playing ? 'pause' : 'play'} size={14} />{' '}
          {t(playing ? 'motion.pause' : 'motion.play')}
        </button>
      </p>
    </section>
  );
}
