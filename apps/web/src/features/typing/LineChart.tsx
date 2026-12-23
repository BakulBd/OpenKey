import { useEffect, useId, useRef, useState } from 'react';

export interface ChartPoint {
  y: number;
  /** Under the axis; only the first and the last are printed. */
  x: string;
  /** What the pointer or the arrow keys show for this point. */
  detail: string;
}

const H = 170;
const PAD = { left: 34, right: 12, top: 12, bottom: 24 };

/** A round number just above the highest value, and the step between grid lines. */
function scale(max: number) {
  const step = [5, 10, 20, 25, 50, 100, 200].find((s) => max / s <= 4) ?? 500;
  return { step, top: Math.max(step, Math.ceil(max / step) * step) };
}

/** One series over time. Every value is also in a table next to it, so the chart is a picture. */
export function LineChart({ points, label }: { points: ChartPoint[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [at, setAt] = useState<number | null>(null);
  const tip = useId();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setWidth(Math.max(240, e!.contentRect.width)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  if (!points.length) return null;
  const { step, top } = scale(Math.max(...points.map((p) => p.y)));
  const w = width - PAD.left - PAD.right;
  const h = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * w : w / 2);
  const y = (v: number) => PAD.top + h - (v / top) * h;
  const grid = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const shown = at !== null ? points[at] : undefined;
  const last = points.length - 1;
  const mark = at ?? last;
  return (
    <div className="line-chart" ref={box}>
      <svg
        width={width}
        height={H}
        role="img"
        aria-label={label}
        aria-describedby={shown ? tip : undefined}
        tabIndex={0}
        onPointerMove={(e) => {
          const px = e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left;
          setAt(Math.min(last, Math.max(0, Math.round((px / w) * last))));
        }}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const move = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
          if (!move) return;
          e.preventDefault();
          setAt(Math.min(last, Math.max(0, (at ?? last + (move > 0 ? 0 : 1)) + move)));
        }}
      >
        {grid.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="lc-grid" />
            <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <text x={x(0)} y={H - 6} textAnchor={last ? 'start' : 'middle'}>
          {points[0]!.x}
        </text>
        {last > 0 && (
          <text x={x(last)} y={H - 6} textAnchor="end">
            {points[last]!.x}
          </text>
        )}
        {shown && <line x1={x(mark)} x2={x(mark)} y1={PAD.top} y2={y(0)} className="lc-cross" />}
        <path
          className="lc-line"
          d={points
            .map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`)
            .join('')}
        />
        <circle cx={x(mark)} cy={y(points[mark]!.y)} r={4.5} className="lc-dot" />
      </svg>
      {shown && (
        <div
          className="lc-tip"
          id={tip}
          style={{ left: Math.min(Math.max(x(mark), 80), width - 80), top: y(shown.y) }}
        >
          {shown.detail}
        </div>
      )}
    </div>
  );
}
