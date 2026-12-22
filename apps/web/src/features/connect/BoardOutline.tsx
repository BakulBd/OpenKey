import { useEffect, useState } from 'react';
import type { DemoKind } from '../../state/demo-kinds.js';
import { Icon } from '../../components/Icon.js';

interface Outlines {
  shapes: [w: number, h: number, keys: string, extras: string][];
  demos: Record<string, number>;
}
let cache: Outlines | undefined;
/** All boards are drawn to one scale, so a 60% board looks smaller than a full-size one. */
const FULL = 225;

/** The real key positions of a demo keyboard (pnpm demo:outlines writes them from its driver). */
export function BoardOutline({ kind, mouse }: { kind: DemoKind; mouse: boolean }) {
  const [data, setData] = useState(cache);
  useEffect(() => {
    if (cache) return;
    let alive = true;
    void import('./demo-outlines.json').then((m) => {
      cache = m.default as unknown as Outlines;
      if (alive) setData(cache);
    });
    return () => {
      alive = false;
    };
  }, []);
  const shape = data?.shapes[data.demos[kind] ?? -1];
  return (
    <span className="board-outline" aria-hidden="true">
      {mouse ? (
        <Icon name="mouse" size={34} />
      ) : (
        shape && (
          <svg
            viewBox={`0 0 ${shape[0]} ${shape[1]}`}
            style={{ width: `${(shape[0] / FULL) * 100}%` }}
          >
            <path d={shape[2]} />
            {shape[3] && <path d={shape[3]} className="extra" />}
          </svg>
        )
      )}
    </span>
  );
}
