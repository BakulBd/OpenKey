import { FINGERS, reach } from './keys.js';
import type { Finger } from './keys.js';
import { fingerTint } from './tint.js';

/** Left hand, palm down; the right hand is the same drawing mirrored. x, top, turn. */
const LEFT: readonly [finger: string, x: number, top: number, turn: number][] = [
  ['little', 20, 42, -10],
  ['ring', 48, 17, -4],
  ['middle', 76, 8, 0],
  ['index', 104, 19, 5],
  ['thumb', 126, 70, 46],
];

/**
 * A hand seen from above. The finger that presses next is filled, stretches towards its key and taps
 * in time with it on the board.
 */
export function Hand({
  side,
  active,
  colour,
}: {
  side: 'left' | 'right';
  /** The key each busy finger goes to. */
  active: ReadonlyMap<Finger, string>;
  colour: boolean;
}) {
  return (
    <svg className={`hand hand-${side}`} viewBox="-12 -20 184 196" aria-hidden="true">
      <g transform={side === 'right' ? 'translate(160 0) scale(-1 1)' : undefined}>
        {LEFT.map(([name, x, top, turn]) => {
          const finger = FINGERS.find((f) => f === `${side}-${name}`)!;
          const code = active.get(finger);
          const { across, down } = code ? reach(code) : { across: 0, down: 0 };
          // The right hand is mirrored, and so is its way across.
          const move = `translate(${across * (side === 'left' ? 7 : -7)}px, ${down * 9}px)`;
          return (
            <g key={name} transform={`rotate(${turn} ${x} 116)`}>
              <g
                className={code ? 'hand-finger is-active' : 'hand-finger'}
                style={{ transform: move }}
              >
                <g className="hand-tap">
                  <rect x={x - 12.5} y={top} width={25} height={146 - top} rx={12.5} />
                  {colour && name !== 'thumb' && (
                    <circle cx={x} cy={top + 13} r={6} style={{ fill: fingerTint(finger) }} />
                  )}
                </g>
              </g>
            </g>
          );
        })}
        <path
          className="hand-palm"
          d="M6 118C4 102 10 96 24 95H102C116 95 119 104 118 116C117 138 104 148 101 176H33C31 152 9 142 6 118Z"
        />
      </g>
    </svg>
  );
}
