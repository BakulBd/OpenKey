import { useEffect, useEffectEvent, useMemo } from 'react';
import type { RefObject } from 'react';
import { domCodeToUsageOn } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import { boardOf, followsTyping, ownPresses, paint, stillAt } from './effect-look.js';
import type { Press, Scene } from './effect-look.js';

const FRAME_MS = 33;
/** How long the drawing leaves the typing to the person after a real key. */
const HANDS_ON_S = 3;
const DOWN_S = 0.13;

/**
 * Plays an effect on the keyboard drawing inside `box` by setting `--light` on its keys, without
 * rendering the page again for every picture. It rests while the drawing is out of sight. Keys the
 * visitor presses light up in effects that follow typing; nothing is stored, sent or prevented.
 */
export function useLights(
  box: RefObject<HTMLElement | null>,
  layout: KeyboardLayout | undefined,
  scene: Scene | null,
  playing: boolean,
): void {
  const board = useMemo(() => (layout?.keys.length ? boardOf(layout.keys) : null), [layout]);
  const on = !!scene && !!board;
  const typed = !!scene && followsTyping(scene.look);

  const draw = useEffectEvent((keys: (HTMLElement | null)[], t: number, real: Press[]) => {
    if (!scene || !board) return;
    const presses =
      real.length && t - real.at(-1)!.at < HANDS_ON_S ? real : typed ? ownPresses(board, t) : [];
    const down = new Set(presses.filter((p) => t - p.at < DOWN_S).map((p) => p.key));
    paint(scene, board, t, presses).forEach((colour, i) => {
      const key = keys[i];
      // A key without a light of its own stays dark, as on the desk.
      if (!key || layout!.keys[i]!.light === null) return;
      key.style.setProperty('--light', colour);
      key.classList.toggle('is-down', down.has(i));
    });
  });
  const still = useEffectEvent(() => (scene ? stillAt(scene) : 0));
  /** What a picture without movement depends on. */
  const picture = playing ? '' : JSON.stringify(scene);

  useEffect(() => {
    const root = box.current;
    if (!root || !on || !layout) return;
    const byId = new Map(
      [...root.querySelectorAll<HTMLElement>('[data-key]')].map((el) => [el.dataset.key, el]),
    );
    const keys = layout.keys.map((k) => byId.get(k.id) ?? null);
    const clear = () => {
      for (const key of keys) {
        key?.style.removeProperty('--light');
        key?.classList.remove('is-down');
      }
    };
    if (!playing) {
      draw(keys, still(), []);
      return clear;
    }
    const real: Press[] = [];
    let seconds = 0;
    let last = 0;
    let frame = 0;
    const next = (now: number) => {
      frame = requestAnimationFrame(next);
      if (now - last < FRAME_MS) return;
      // After a pause (another tab, scrolled away) the drawing goes on where it was.
      seconds += Math.min(100, now - (last || now)) / 1000;
      last = now;
      draw(keys, seconds, real);
    };
    const seen = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(frame);
      if (e?.isIntersecting) frame = requestAnimationFrame(next);
    });
    seen.observe(root);
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const usage = domCodeToUsageOn(e.code, layout.keys);
      const key = layout.keys.findIndex((k) => k.usage !== 0 && k.usage === usage);
      if (key >= 0) real.push({ key, at: seconds });
      if (real.length > 12) real.shift();
    };
    if (typed) addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      removeEventListener('keydown', onKey);
      clear();
    };
  }, [box, layout, on, typed, playing, picture]);
}
