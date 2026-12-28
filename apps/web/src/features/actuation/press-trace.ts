/** Distances of one key, all in millimetres. Without Rapid Trigger `down` and `up` are 0. */
export interface PressSettings {
  point: number;
  down: number;
  up: number;
  continuous: boolean;
  travel: number;
}

export interface TracePoint {
  /** Place in time, 0 to 1. */
  at: number;
  /** How far the key is down. */
  depth: number;
  /** The keyboard counts the key as pressed. */
  on: boolean;
}

/**
 * The movement of the example: a press, letting go halfway, pressing again, and letting go. How deep
 * the finger goes is a share of the travel, so the same movement fits every switch.
 */
const MOVE: readonly (readonly [at: number, share: number])[] = [
  [0, 0],
  [0.08, 0],
  [0.24, 0.92],
  [0.34, 0.92],
  [0.46, 0.56],
  [0.52, 0.56],
  [0.64, 0.92],
  [0.74, 0.92],
  [0.9, 0],
  [1, 0],
];
const STEPS = 240;
const TOP = 0.05;

function depthAt(at: number, travel: number): number {
  const next = Math.max(
    1,
    MOVE.findIndex(([when]) => when >= at),
  );
  const [from, a] = MOVE[next - 1]!;
  const [to, b] = MOVE[next]!;
  const part = (at - from) / (to - from);
  // A finger speeds up and slows down.
  const eased = (1 - Math.cos(Math.PI * part)) / 2;
  return (a + (b - a) * eased) * travel;
}

/** Follows the movement as the keyboard does and says when the key counts as pressed. */
export function pressTrace(s: PressSettings): { points: TracePoint[]; presses: number } {
  const rapid = s.down > 0;
  const up = s.up || s.down;
  const points: TracePoint[] = [];
  let presses = 0;
  let on = false;
  /** Rapid Trigger is in charge from the actuation point on. */
  let inside = false;
  /** Deepest place while pressed, highest place while released. */
  let turn = 0;
  for (let i = 0; i <= STEPS; i++) {
    const at = i / STEPS;
    const depth = depthAt(at, s.travel);
    const was = on;
    if (!rapid) on = depth >= s.point;
    else if (!inside) {
      if (depth >= s.point) {
        inside = on = true;
        turn = depth;
      }
    } else if (depth < (s.continuous ? TOP : s.point)) inside = on = false;
    else if (on) {
      turn = Math.max(turn, depth);
      if (depth <= turn - up) {
        on = false;
        turn = depth;
      }
    } else {
      turn = Math.min(turn, depth);
      if (depth >= turn + s.down) {
        on = true;
        turn = depth;
      }
    }
    if (on && !was) presses++;
    points.push({ at, depth, on });
  }
  return { points, presses };
}
