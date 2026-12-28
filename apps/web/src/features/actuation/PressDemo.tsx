import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/i18n.js';
import { useReducedMotion } from '../../state/useReducedMotion.js';
import { pressTrace } from './press-trace.js';
import type { PressSettings, TracePoint } from './press-trace.js';

const LOOP_MS = 5200;
/** The key stands left of its curve and shares the scale: its lower edge is where the curve is. */
const KEY = 66;
const TRACE = { x: 176, w: 420 };
/** Drawing units for the whole travel of the switch. */
const DEPTH = 84;
const SURFACE = 64;

/**
 * What the sliders mean, on one key seen from the side: how deep it goes, where it starts to count,
 * and with Rapid Trigger when it counts again. The curve alone says it all, so it also works still.
 */
export function PressDemo({
  point,
  down,
  up,
  continuous,
  travel,
  letter,
}: PressSettings & { letter: string }) {
  const t = useT();
  const still = useReducedMotion();
  const [playing, setPlaying] = useState(!still);
  useEffect(() => setPlaying(!still), [still]);
  const { points, presses } = useMemo(
    () => pressTrace({ point, down, up, continuous, travel }),
    [point, down, up, continuous, travel],
  );
  const cap = useRef<SVGGElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const y = (mm: number) => SURFACE + (mm / travel) * DEPTH;
  const x = (at: number) => TRACE.x + at * TRACE.w;

  useEffect(() => {
    const show = (p: TracePoint) => {
      const sink = (p.depth / travel) * DEPTH;
      cap.current?.setAttribute('transform', `translate(0 ${sink.toFixed(1)})`);
      cap.current?.classList.toggle('on', p.on);
      dot.current?.setAttribute('cx', (TRACE.x + p.at * TRACE.w).toFixed(1));
      dot.current?.setAttribute('cy', (SURFACE + sink).toFixed(1));
      dot.current?.classList.toggle('on', p.on);
    };
    if (!playing) {
      // Standing still, the key rests where it first counts.
      show(points.find((p) => p.on) ?? points[0]!);
      return;
    }
    let frame = requestAnimationFrame(function next(now) {
      const at = (now % LOOP_MS) / LOOP_MS;
      show(points[Math.min(points.length - 1, Math.floor(at * points.length))]!);
      frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, points, travel]);

  const line = (part: readonly TracePoint[]) =>
    part.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p.depth).toFixed(1)}`).join('');
  /** The stretches in which the key counts as pressed. */
  const held = useMemo(() => {
    const parts: TracePoint[][] = [];
    points.forEach((p, i) => {
      if (!p.on) return;
      if (!points[i - 1]?.on) parts.push([]);
      parts.at(-1)!.push(p);
    });
    return parts;
  }, [points]);

  return (
    <figure className="press-demo">
      <svg viewBox="0 0 668 180" role="img" aria-label={t('act.demo.label')}>
        {/* A drawing of its own cuts the stem off inside the housing, however deep the key goes. */}
        <svg width={TRACE.x} height={SURFACE + DEPTH + 20}>
          <g ref={cap}>
            <rect x={KEY - 7} y={SURFACE - 2} width={14} height={DEPTH + 14} className="pd-stem" />
            <path
              d={`M${KEY - 48} ${SURFACE}l8 -34q1 -4 5 -4h70q4 0 5 4l8 34z`}
              className="pd-cap"
              strokeLinejoin="round"
            />
          </g>
        </svg>
        <path
          d={`M${KEY - 30} ${SURFACE + DEPTH + 2}h60l6 12v14h-72v-14z`}
          className="pd-housing"
          strokeLinejoin="round"
        />
        {[0, travel].map((mm) => (
          <g key={mm}>
            <path d={`M${TRACE.x} ${y(mm)}h${TRACE.w}`} className="pd-edge" />
            <text x={TRACE.x - 8} y={y(mm) + 4} className="pd-scale">
              {mm.toFixed(1)}
            </text>
          </g>
        ))}
        <path d={`M8 ${y(point)}H${TRACE.x + TRACE.w}`} className="pd-point" />
        <text x={TRACE.x + TRACE.w + 8} y={y(point) + 4} className="pd-point-label">
          {point.toFixed(2)} mm
        </text>
        <path d={line(points)} className="pd-line" />
        {held.map((part, i) => (
          <g key={i}>
            <path d={line(part)} className="pd-held" />
            <rect
              x={x(part[0]!.at)}
              y={18}
              width={Math.max(3, x(part.at(-1)!.at) - x(part[0]!.at))}
              height={22}
              rx={4}
              className="pd-count"
            />
            <text x={x(part[0]!.at) + 8} y={34} className="pd-letter">
              {letter}
            </text>
          </g>
        ))}
        <circle ref={dot} r={6} className="pd-dot" />
      </svg>
      <figcaption>
        <strong>{t('act.demo.count', { n: presses })}</strong>
        <span>{t('act.demo.note')}</span>
        <button type="button" className="link-button" onClick={() => setPlaying(!playing)}>
          <Icon name={playing ? 'pause' : 'play'} size={14} />{' '}
          {t(playing ? 'motion.pause' : 'motion.play')}
        </button>
      </figcaption>
    </figure>
  );
}
