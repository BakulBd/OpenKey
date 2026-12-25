import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { codeOf } from './board.js';
import { FINGERS } from './keys.js';
import type { Finger } from './keys.js';

/**
 * Hands drawn from the keyboard under them: every fingertip has a place on the board, and the finger
 * is a tapered tube from its knuckle to that place. One key is one unit.
 */
export interface Point {
  x: number;
  y: number;
}
export type Side = 'left' | 'right';
type Name = 'little' | 'ring' | 'middle' | 'index' | 'thumb';

/**
 * A left hand with the F key at 0,0 and A at -3,0. The right hand is its mirror image on J.
 * `rest`: fingertip, `knuckle`: where the finger leaves the hand, `bow`: how far it curves outwards.
 */
const HAND: Record<Name, { rest: Point; knuckle: Point; bow: number; wide: number }> = {
  little: { rest: { x: -2.95, y: 0.3 }, knuckle: { x: -2.98, y: 3.0 }, bow: -0.2, wide: 0.84 },
  ring: { rest: { x: -1.97, y: 0.2 }, knuckle: { x: -2.08, y: 3.2 }, bow: -0.1, wide: 0.94 },
  middle: { rest: { x: -1, y: 0.16 }, knuckle: { x: -1.12, y: 3.25 }, bow: 0, wide: 0.98 },
  index: { rest: { x: 0, y: 0.24 }, knuckle: { x: -0.16, y: 3.15 }, bow: 0.12, wide: 0.96 },
  thumb: { rest: { x: 1.02, y: 2.14 }, knuckle: { x: -0.1, y: 4.75 }, bow: 0.42, wide: 1.02 },
};
/** The back of the hand down to the wrist; the picture fades out before it ends. */
const PALM: readonly (readonly [x: number, y: number])[] = [
  [-3.47, 3.1],
  [-3.3, 2.5],
  [-2.5, 2.24],
  [-2.05, 2.3],
  [-1.57, 2.18],
  [-1.1, 2.26],
  [-0.6, 2.2],
  [-0.1, 2.3],
  [0.3, 2.6],
  [0.42, 3.05],
  [0.62, 3.45],
  [0.8, 4],
  [0.62, 4.7],
  [0.2, 5.4],
  [-0.2, 6.4],
  [-0.5, 7.6],
  [-3.6, 7.6],
  [-3.36, 6.4],
  [-3.3, 5.4],
  [-3.46, 4.4],
  [-3.5, 3.6],
];
/** Width along a finger, from the knuckle to the start of the round tip: joints are a little wider. */
const WIDTH: readonly (readonly [at: number, width: number])[] = [
  [0, 1],
  [0.2, 0.98],
  [0.34, 0.92],
  [0.46, 0.87],
  [0.54, 0.87],
  [0.66, 0.79],
  [0.78, 0.77],
  [0.9, 0.71],
  [1, 0.6],
];

export const nameOf = (finger: Finger) => finger.split('-')[1] as Name;
export const sideOf = (finger: Finger) => finger.split('-')[0] as Side;

const add = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k });

/** Where a hand lies: its F or J key, and which way its row of resting keys runs. */
interface Frame {
  place(p: Point): Point;
  /** Left: 1, right: -1. */
  flip: number;
}
export type Frames = Record<Side, Frame>;

const middleOf = (k: PhysicalKey): Point => ({ x: k.x + k.w / 2, y: k.y + k.h / 2 });

/** Both hands on the resting keys of this board, also where its halves are angled. */
export function framesOf(board: KeyboardLayout): Frames | null {
  const at = (code: string) => {
    const key = board.keys.find((k) => codeOf(k) === code);
    return key && middleOf(key);
  };
  const frame = (inner: string, outer: string, flip: number): Frame | null => {
    const origin = at(inner);
    const end = at(outer);
    if (!origin || !end) return null;
    // Along the row towards the thumb, and from there down towards the wrist.
    const x = { x: (origin.x - end.x) / 3, y: (origin.y - end.y) / 3 };
    const long = Math.hypot(x.x, x.y) || 1;
    const down = { x: (-x.y / long) * flip, y: (x.x / long) * flip };
    return { flip, place: (p) => add(add(origin, x, p.x), down, p.y) };
  };
  const left = frame('KeyF', 'KeyA', 1);
  const right = frame('KeyJ', 'Semicolon', -1);
  return left && right ? { left, right } : null;
}

/** The spot on a key a finger aims for: the near end of a wide key, not its middle. */
export function aim(board: KeyboardLayout, code: string, from: Point): Point | null {
  let best: Point | null = null;
  for (const k of board.keys) {
    if (codeOf(k) !== code) continue;
    const c = middleOf(k);
    const spare = Math.max(0, k.w / 2 - 0.5);
    const p = { x: Math.min(c.x + spare, Math.max(c.x - spare, from.x)), y: c.y + 0.1 };
    const far = (q: Point) => Math.hypot(q.x - from.x, q.y - from.y);
    if (!best || far(p) < far(best)) best = p;
  }
  return best;
}

export const restOf = (frames: Frames, finger: Finger): Point =>
  frames[sideOf(finger)].place(HAND[nameOf(finger)].rest);

export interface Pose {
  tips: ReadonlyMap<Finger, Point>;
  /** How far each hand has moved with its fingers. */
  shift: Record<Side, Point>;
}

/**
 * A finger never travels alone: the hand follows a long reach, and the other fingers go along a
 * little less. The little finger takes the hand further with it than the others.
 */
export function poseFor(frames: Frames, reaching: ReadonlyMap<Finger, Point>): Pose {
  const shift: Record<Side, Point> = { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } };
  for (const [finger, to] of reaching) {
    const rest = restOf(frames, finger);
    const name = nameOf(finger);
    const follow = name === 'little' ? 0.45 : name === 'thumb' ? 0 : 0.28;
    shift[sideOf(finger)] = add({ x: 0, y: 0 }, add(to, rest, -1), follow);
  }
  const tips = new Map<Finger, Point>();
  for (const f of FINGERS)
    tips.set(f, reaching.get(f) ?? add(restOf(frames, f), shift[sideOf(f)], 0.7));
  return { tips, shift };
}

const n = (v: number) => v.toFixed(1);
/** A smooth closed line through all points (Catmull-Rom as Bézier curves). */
function smooth(points: readonly Point[], scale: number): string {
  const p = (i: number) => points[(i + points.length) % points.length]!;
  const at = (q: Point) => `${n(q.x * scale)} ${n(q.y * scale)}`;
  let d = `M${at(p(0))}`;
  points.forEach((_, i) => {
    const c1 = add(p(i), add(p(i + 1), p(i - 1), -1), 1 / 6);
    const c2 = add(p(i + 1), add(p(i + 2), p(i), -1), -1 / 6);
    d += `C${at(c1)} ${at(c2)} ${at(p(i + 1))}`;
  });
  return `${d}Z`;
}

export const palmPath = (frame: Frame, scale: number): string =>
  smooth(
    PALM.map(([x, y]) => frame.place({ x, y })),
    scale,
  );

export interface FingerShape {
  outline: string;
  nail: string;
  creases: string;
}

/** One finger from its knuckle to `tip`. `press` is 1 while the finger is down on its key. */
export function fingerShape(
  frame: Frame,
  finger: Finger,
  tip: Point,
  shift: Point,
  press: number,
  scale: number,
): FingerShape {
  const { knuckle, bow, wide } = HAND[nameOf(finger)];
  const from = add(frame.place(knuckle), shift);
  const way = add(tip, from, -1);
  const long = Math.hypot(way.x, way.y) || 1;
  // A finger that is pulled in bends more than one that is stretched out.
  const bend = bow * frame.flip * Math.max(0.3, 1.9 - long / 3);
  const control = {
    x: from.x + way.x * 0.55 + (-way.y / long) * bend,
    y: from.y + way.y * 0.55 + (way.x / long) * bend,
  };
  const at = (t: number): { p: Point; side: Point; along: Point } => {
    const u = 1 - t;
    const p = {
      x: u * u * from.x + 2 * u * t * control.x + t * t * tip.x,
      y: u * u * from.y + 2 * u * t * control.y + t * t * tip.y,
    };
    const dx = u * (control.x - from.x) + t * (tip.x - control.x);
    const dy = u * (control.y - from.y) + t * (tip.y - control.y);
    const l = Math.hypot(dx, dy) || 1;
    return { p, along: { x: dx / l, y: dy / l }, side: { x: -dy / l, y: dx / l } };
  };
  const half = (w: number) => (w * wide * (1 - 0.05 * press)) / 2;
  const one: Point[] = [];
  const other: Point[] = [];
  for (const [t, w] of WIDTH) {
    const { p, side } = at(t);
    one.push(add(p, side, half(w)));
    other.unshift(add(p, side, -half(w)));
  }
  const end = at(1);
  const r = half(0.6);
  const round = [55, 90, 125].map((a) => {
    const rad = (a * Math.PI) / 180;
    return add(add(tip, end.side, Math.cos(rad) * r), end.along, Math.sin(rad) * r * 0.92);
  });
  // Seen from above, a thumb lies on its side and shows its nail towards the other hand.
  const thumb = nameOf(finger) === 'thumb';
  const lean = thumb ? 0.1 * frame.flip : 0;
  const nail = (along: number, side: number) =>
    add(add(tip, end.along, along), end.side, side * r + lean);
  const crease = (t: number, w: number) => {
    const c = at(t);
    const a = add(c.p, c.side, half(w));
    const b = add(c.p, c.side, -half(w));
    const m = add(c.p, c.along, 0.07);
    return `M${n(a.x * scale)} ${n(a.y * scale)}Q${n(m.x * scale)} ${n(m.y * scale)} ${n(b.x * scale)} ${n(b.y * scale)}`;
  };
  return {
    outline: smooth([...one, ...round, ...other], scale),
    nail: smooth(
      [
        nail(-0.12, 0.5),
        nail(0.08, 0.56),
        nail(0.2, 0.36),
        nail(0.23, 0),
        nail(0.2, -0.36),
        nail(0.08, -0.56),
        nail(-0.12, -0.5),
        nail(-0.18, 0),
      ],
      scale,
    ),
    creases: thumb ? crease(0.6, 0.4) : crease(0.47, 0.5) + crease(0.52, 0.56) + crease(0.77, 0.42),
  };
}
