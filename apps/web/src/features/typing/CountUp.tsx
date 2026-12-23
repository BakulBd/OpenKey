import { useEffect, useState } from 'react';
import { useReducedMotion } from '../../state/useReducedMotion.js';

const MS = 700;

/** A result that counts up to its value once. */
export function CountUp({ value }: { value: number }) {
  const still = useReducedMotion();
  const [part, setPart] = useState(0);
  useEffect(() => {
    if (still) return;
    let frame = 0;
    let from: number | undefined;
    const step = (now: number) => {
      from ??= now;
      const p = Math.min(1, (now - from) / MS);
      setPart(1 - (1 - p) ** 3);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [still]);
  return (
    <>
      <span aria-hidden="true">{Math.round(value * (still ? 1 : part))}</span>
      <span className="visually-hidden">{Math.round(value)}</span>
    </>
  );
}
