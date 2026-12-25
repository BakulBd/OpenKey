import { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import type { KeyboardLayout } from '@openkey/core';
import { useReducedMotion } from '../../state/useReducedMotion.js';
import { aim, fingerShape, framesOf, nameOf, palmPath, poseFor, restOf } from './hand-shape.js';
import type { Point } from './hand-shape.js';
import { FINGERS } from './keys.js';
import type { Finger } from './keys.js';

/** The same scale and margin as the keyboard drawing, so both lie on top of each other. */
const UNIT = 54;
const MARGIN = 8;
/** How much of the hands shows below the board, in keys. */
const BELOW = 2.3;

/** Idle demonstration, in ms: rest, go to the key, press it, stay, come back. */
const LOOP = { go: 500, press: 950, release: 1150, back: 1750, end: 2300 };
/** How long a finger stays down on a key that was typed before it leaves for its place. */
const DOWN = 70;
/** Stiffness of the movement (1/s): a finger arrives after about a fifth of a second. */
const SPEED = 26;

interface Moving extends Point {
  vx: number;
  vy: number;
}
/** One step of a critically damped spring: fast, soft at the end, never past the goal. */
function follow(m: Moving, to: Point, dt: number): boolean {
  const e = Math.exp(-SPEED * dt);
  for (const [p, v] of [
    ['x', 'vx'],
    ['y', 'vy'],
  ] as const) {
    const off = m[p] - to[p];
    const k = (m[v] + SPEED * off) * dt;
    m[p] = to[p] + (off + k) * e;
    m[v] = (m[v] - SPEED * k) * e;
  }
  return Math.hypot(m.x - to.x, m.y - to.y) > 0.002 || Math.hypot(m.vx, m.vy) > 0.01;
}

/**
 * Two hands on the keyboard. The finger that presses next goes to its key and the hand follows, as it
 * does when a person types; nobody typing, it shows the whole movement again and again.
 */
export function Hands({
  board,
  active,
  colour,
  idle,
}: {
  board: KeyboardLayout;
  /** The key each busy finger goes to. */
  active: ReadonlyMap<Finger, string>;
  colour: boolean;
  idle: boolean;
}) {
  const id = useId();
  const still = useReducedMotion();
  const svg = useRef<SVGSVGElement>(null);
  const frames = useMemo(() => framesOf(board), [board]);
  const state = useRef<{
    tips: Map<Finger, Moving>;
    hands: { left: Moving; right: Moving };
    /** Fingers that have just typed, and until when they stay down. */
    down: Map<Finger, { at: Point; until: number }>;
    goal: ReadonlyMap<Finger, Point>;
  } | null>(null);
  const wanted = [...active].map(([f, code]) => `${f}:${code}`).join();

  const goal = useMemo(() => {
    const to = new Map<Finger, Point>();
    if (frames)
      for (const part of wanted ? wanted.split(',') : []) {
        const [finger, code] = part.split(':') as [Finger, string];
        const p = aim(board, code, restOf(frames, finger));
        if (p) to.set(finger, p);
      }
    return to;
  }, [board, frames, wanted]);

  // Another board: the hands start there instead of flying across.
  useLayoutEffect(() => {
    state.current = null;
  }, [frames]);

  useLayoutEffect(() => {
    if (!frames || !svg.current) return;
    const root = svg.current;
    const part = (name: string) => root.querySelector<SVGPathElement>(`[data-part="${name}"]`)!;
    const paths = FINGERS.map((f) => ({
      f,
      outline: part(`${f}-outline`),
      nail: part(`${f}-nail`),
      creases: part(`${f}-creases`),
    }));
    const palms = { left: part('left-palm'), right: part('right-palm') };
    const start = () => {
      const pose = poseFor(frames, new Map());
      const moving = (p: Point): Moving => ({ x: p.x, y: p.y, vx: 0, vy: 0 });
      return {
        tips: new Map([...pose.tips].map(([f, p]) => [f, moving(p)])),
        hands: { left: moving(pose.shift.left), right: moving(pose.shift.right) },
        down: new Map<Finger, { at: Point; until: number }>(),
        goal,
      };
    };
    const s = (state.current ??= start());
    const now = performance.now();
    // The keys that were next have just been typed: their fingers are down on them for a moment.
    if (!idle && s.goal !== goal)
      for (const [f, at] of s.goal) s.down.set(f, { at, until: now + DOWN });
    s.goal = goal;

    const draw = (press: ReadonlySet<Finger>) => {
      for (const { f, ...el } of paths) {
        const side = f.startsWith('left') ? 'left' : 'right';
        const shape = fingerShape(
          frames[side],
          f,
          s.tips.get(f)!,
          s.hands[side],
          press.has(f) ? 1 : 0,
          UNIT,
        );
        el.outline.setAttribute('d', shape.outline);
        el.nail.setAttribute('d', shape.nail);
        el.creases.setAttribute('d', shape.creases);
      }
      for (const side of ['left', 'right'] as const) {
        const { x, y } = s.hands[side];
        palms[side].setAttribute('transform', `translate(${x * UNIT} ${y * UNIT})`);
      }
    };

    if (still) {
      const pose = poseFor(frames, goal);
      for (const [f, p] of pose.tips) Object.assign(s.tips.get(f)!, p, { vx: 0, vy: 0 });
      for (const side of ['left', 'right'] as const) Object.assign(s.hands[side], pose.shift[side]);
      draw(new Set());
      return;
    }

    let frame = 0;
    let last = now;
    const step = (time: number) => {
      const dt = Math.min(0.04, Math.max(0, (time - last) / 1000));
      last = time;
      const loop = (time - now) % LOOP.end;
      const showing = !idle || (loop > LOOP.go && loop < LOOP.back);
      const reaching = new Map<Finger, Point>(showing ? goal : []);
      const press = new Set<Finger>();
      if (idle && loop > LOOP.press && loop < LOOP.release)
        for (const f of goal.keys()) press.add(f);
      for (const [f, d] of s.down)
        if (time > d.until) s.down.delete(f);
        else {
          press.add(f);
          if (!reaching.has(f)) reaching.set(f, d.at);
        }
      const pose = poseFor(frames, reaching);
      let busy = idle || s.down.size > 0;
      for (const [f, p] of pose.tips) {
        const to = press.has(f) ? { x: p.x, y: p.y + 0.07 } : p;
        busy = follow(s.tips.get(f)!, to, dt) || busy;
      }
      for (const side of ['left', 'right'] as const)
        busy = follow(s.hands[side], pose.shift[side], dt) || busy;
      draw(press);
      if (busy) frame = requestAnimationFrame(step);
    };
    draw(new Set());
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [frames, goal, idle, still]);

  // A hidden page gets no frames; nothing to clean up beyond the effect above.
  useEffect(() => () => void (state.current = null), []);

  if (!frames) return null;
  const width = board.width * UNIT + 2 * MARGIN;
  const height = (board.height + BELOW) * UNIT + 2 * MARGIN;
  const use = (part: string) => `#${id}-${part}`;
  return (
    <svg
      ref={svg}
      className="hands"
      viewBox={`${-MARGIN} ${-MARGIN} ${width} ${height}`}
      aria-hidden="true"
    >
      <defs>
        {(['left', 'right'] as const).map((side) => (
          <path
            key={side}
            id={`${id}-${side}-palm`}
            data-part={`${side}-palm`}
            d={palmPath(frames[side], UNIT)}
          />
        ))}
        {FINGERS.map((f) => (
          <path key={f} id={`${id}-${f}`} data-part={`${f}-outline`} />
        ))}
        {/* Colour is strongest at the fingertip and gone at the knuckle. */}
        {['little', 'ring', 'middle', 'index', 'active'].map((name) => (
          <linearGradient key={name} id={`${id}-tint-${name}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0.1" className={`hand-stop is-${name}`} />
            <stop
              offset={name === 'active' ? 0.85 : 0.6}
              className={`hand-stop is-${name}`}
              stopOpacity="0"
            />
          </linearGradient>
        ))}
        <linearGradient
          id={`${id}-fade`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1={(board.height + 0.4) * UNIT}
          y2={(board.height + BELOW) * UNIT}
        >
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask
          id={`${id}-wrist`}
          maskUnits="userSpaceOnUse"
          x={-200}
          y={-200}
          width={width + 400}
          height={height + 400}
        >
          <rect
            x={-200}
            y={-200}
            width={width + 400}
            height={height + 400}
            fill={`url(#${id}-fade)`}
          />
        </mask>
      </defs>
      {(['left', 'right'] as const).map((side) => {
        const parts = [`${side}-palm`, ...FINGERS.filter((f) => f.startsWith(side))];
        return (
          <g key={side} mask={`url(#${id}-wrist)`}>
            {/* All lines first, all fills over them: the parts join into one outline. */}
            <g className="hand-body">
              <g className="hand-line">
                {parts.map((p) => (
                  <use key={p} href={use(p)} />
                ))}
              </g>
              <g className="hand-skin">
                {parts.map((p) => (
                  <use key={p} href={use(p)} />
                ))}
              </g>
            </g>
            {FINGERS.filter((f) => f.startsWith(side)).map((f) => (
              <g key={f} className={active.has(f) ? 'hand-finger is-active' : 'hand-finger'}>
                {active.has(f) ? (
                  <use href={use(f)} fill={`url(#${id}-tint-active)`} />
                ) : (
                  colour &&
                  nameOf(f) !== 'thumb' && (
                    <use
                      href={use(f)}
                      className="hand-tint"
                      fill={`url(#${id}-tint-${nameOf(f)})`}
                    />
                  )
                )}
                <path className="hand-crease" data-part={`${f}-creases`} />
                <path className="hand-nail" data-part={`${f}-nail`} />
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
