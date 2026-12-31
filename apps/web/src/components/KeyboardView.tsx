import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { capTone } from './cap-tone.js';
import { keyRows } from './key-rows.js';

export interface KeyboardViewProps {
  layout: KeyboardLayout;
  /** Accessible name of the whole board. */
  label: string;
  /** The selected slot, or a set of slots where several keys can be chosen. */
  selected?: number | null | ReadonlySet<number>;
  /** Secondary legend per key (e.g. the remapped action). */
  legend?: (key: PhysicalKey) => string | undefined;
  /** Optional cap-sized form of `legend`, shown only where `legend` is. The accessible name and tooltip retain the full legend. */
  shortLegend?: (key: PhysicalKey) => string | undefined;
  /** Whether `legend` is a change of the key (default) or only says what it does anyway. */
  mapped?: (key: PhysicalKey) => boolean;
  /** Key fill colour (per-key RGB). */
  fill?: (key: PhysicalKey) => string | undefined;
  /** Marks keys with a changed or staged value. */
  highlight?: (key: PhysicalKey) => boolean;
  /** The last write went through: the keys that were marked until then show it once. */
  saved?: boolean;
  /** Marks keys currently held (tester). */
  pressed?: (key: PhysicalKey) => boolean;
  /** Keys that cannot be edited here (shown dimmed, still focusable so they can be explained). */
  locked?: (key: PhysicalKey) => boolean;
  onKey?: (key: PhysicalKey) => void;
  onKeyDrag?: (key: PhysicalKey) => void;
  /** Shown on narrow screens, where the board scrolls sideways to keep keys touch-sized. */
  scrollHint?: string;
  /** Drawn inside the board's screen, if the layout declares one. */
  screen?: ReactNode;
}

const UNIT = 54;

/** Choose the higher contrast ink for a painted key, including saturated blues and yellows. */
function keyInk(hex: string): string {
  const linear = (offset: number) => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  return luminance > 0.179 ? '#000' : '#fff';
}

/** Nearest key in a direction, by key centres; used for arrow-key navigation. */
function neighbour(
  keys: PhysicalKey[],
  from: PhysicalKey,
  dx: number,
  dy: number,
): PhysicalKey | undefined {
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  let best: PhysicalKey | undefined;
  let bestScore = Infinity;
  for (const k of keys) {
    if (k === from) continue;
    const ex = k.x + k.w / 2 - cx;
    const ey = k.y + k.h / 2 - cy;
    const along = ex * dx + ey * dy;
    if (along <= 0.1) continue;
    const across = Math.abs(ex * dy - ey * dx);
    const score = along + across * 3;
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}

/**
 * Renders any layout from key-unit geometry; no board-specific code lives here. One key is in the
 * tab order at a time (roving tabindex); arrow keys move between keys, Enter/Space selects.
 */
export function KeyboardView({
  layout,
  label,
  selected,
  legend,
  shortLegend,
  mapped,
  fill,
  highlight,
  saved,
  pressed,
  locked,
  onKey,
  onKeyDrag,
  scrollHint,
  screen,
}: KeyboardViewProps) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const refs = useRef(new Map<string, SVGGElement>());
  const w = layout.width * UNIT;
  const h = layout.height * UNIT;
  const interactive = !!onKey;
  const rows = useMemo(() => keyRows(layout.keys), [layout]);
  const many = typeof selected === 'object' && selected !== null;
  const isSelected = (k: PhysicalKey) => (many ? selected.has(k.slot) : k.slot === selected);
  const tabKey =
    layout.keys.find((k) => k.id === focusId)?.id ??
    layout.keys.find(isSelected)?.id ??
    rows[0]?.[0]?.id;

  const staged = highlight
    ? layout.keys
        .filter((k) => highlight(k))
        .map((k) => k.id)
        .join('\n')
    : '';
  const before = useRef('');
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (saved && before.current && !staged) setSettled(new Set(before.current.split('\n')));
    else if (!saved) setSettled((now) => (now.size ? new Set() : now));
    before.current = staged;
  }, [saved, staged]);

  const onKeyDown = (k: PhysicalKey, e: KeyboardEvent) => {
    const dir: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const d = dir[e.key];
    if (d) {
      e.preventDefault();
      const n = neighbour(layout.keys, k, d[0], d[1]);
      if (n) {
        setFocusId(n.id);
        refs.current.get(n.id)?.focus();
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onKey?.(k);
    }
  };

  return (
    <div className="kb-wrap">
      <svg
        className="kb"
        viewBox={`-8 -8 ${w + 16} ${h + 16}`}
        role={interactive ? 'grid' : 'img'}
        aria-label={label}
        aria-multiselectable={interactive && many ? true : undefined}
      >
        <rect x={-8} y={-8} width={w + 16} height={h + 16} rx={12} className="kb-case" />
        {/* Only controls the layout declares are drawn; positions are never guessed. */}
        {layout.extras?.map((x) =>
          x.kind === 'knob' ? (
            <g
              key={x.id}
              transform={`translate(${(x.x + x.w / 2) * UNIT} ${(x.y + x.h / 2) * UNIT}) scale(${Math.min(x.w, x.h)})`}
            >
              <circle r="24" className="kb-knob" />
              <circle r="19" className="kb-dial" />
              <path d="M0 -16v6" className="kb-index" />
            </g>
          ) : (
            <g key={x.id}>
              <rect
                x={x.x * UNIT + 2}
                y={x.y * UNIT + 2}
                width={x.w * UNIT - 4}
                height={x.h * UNIT - 4}
                rx={4}
                className="kb-screen"
              />
              {screen && (
                <foreignObject
                  x={x.x * UNIT + 5}
                  y={x.y * UNIT + 5}
                  width={x.w * UNIT - 10}
                  height={x.h * UNIT - 10}
                >
                  {screen}
                </foreignObject>
              )}
            </g>
          ),
        )}
        {rows.map((row, i) => (
          <g key={i} role={interactive ? 'row' : undefined}>
            {row.map((k) => {
              const x = k.x * UNIT + 2;
              const y = k.y * UNIT + 2;
              const kw = k.w * UNIT - 4;
              const kh = k.h * UNIT - 4;
              const color = fill?.(k);
              const ink = color && /^#[0-9a-f]{6}$/i.test(color) ? keyInk(color) : undefined;
              const sub = legend?.(k);
              const isLocked = locked?.(k) ?? false;
              const cls = [
                'kb-key',
                `cap-${capTone(k)}`,
                color ? 'is-painted' : '',
                isSelected(k) ? 'is-selected' : '',
                highlight?.(k) ? 'is-staged' : '',
                settled.has(k.id) ? 'is-settled' : '',
                pressed?.(k) ? 'is-pressed' : '',
                sub && k.label && (mapped?.(k) ?? true) ? 'is-mapped' : '',
                isLocked ? 'is-locked' : '',
              ].join(' ');
              // Boards whose firmware sends no printed legends show the assigned action as the legend.
              const printed = k.label;
              // Long action names are shortened on the cap; the full text is in the accessible name and tooltip.
              const maxChars = Math.max(4, Math.floor(kw / 7));
              const compact = sub && (shortLegend?.(k) ?? sub);
              const shown =
                k.w < 0.65
                  ? undefined
                  : compact && compact.length > maxChars
                    ? `${compact.slice(0, maxChars - 1)}…`
                    : compact;
              const small = shown && printed;
              const main = printed || shown || '';
              // Legends sit top left, as on engraved caps; words are set smaller than single characters.
              const size = Math.min(
                main.length > 1 ? (small ? 10.5 : 11.5) : small ? 12 : 15,
                Math.max(7.5, (kw - 14) / (main.length * 0.58)),
              );
              return (
                <g
                  key={k.id}
                  ref={(el) => {
                    if (el) refs.current.set(k.id, el);
                    else refs.current.delete(k.id);
                  }}
                  className={cls}
                  data-key={k.id}
                  style={
                    {
                      '--x': Math.round(k.x * 10) / 10,
                      ...(color ? { '--paint': color } : {}),
                    } as CSSProperties
                  }
                  transform={
                    k.angle
                      ? `rotate(${k.angle} ${(k.x + k.w / 2) * UNIT} ${(k.y + k.h / 2) * UNIT})`
                      : undefined
                  }
                  tabIndex={interactive ? (k.id === tabKey ? 0 : -1) : undefined}
                  role={interactive ? 'gridcell' : undefined}
                  aria-selected={interactive ? isSelected(k) : undefined}
                  aria-disabled={interactive && isLocked ? true : undefined}
                  aria-label={interactive ? [k.label, sub].filter(Boolean).join(': ') : undefined}
                  onFocus={() => setFocusId(k.id)}
                  onPointerDown={(e: PointerEvent<SVGGElement>) => {
                    if (!interactive || e.pointerType === 'touch' || e.button > 0) return;
                    e.preventDefault();
                    e.currentTarget.focus({ preventScroll: true });
                    onKey?.(k);
                  }}
                  onPointerUp={(e) => {
                    if (e.pointerType === 'touch') onKey?.(k);
                  }}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch' && e.buttons === 1) onKeyDrag?.(k);
                  }}
                  onKeyDown={(e) => onKeyDown(k, e)}
                >
                  {(sub || ink) && (
                    <title>{[k.label, sub ?? color].filter(Boolean).join(' · ')}</title>
                  )}
                  <rect x={x} y={y} width={kw} height={kh} rx={6} className="kb-cap" />
                  <rect
                    x={x + 4}
                    y={y + 2}
                    width={kw - 8}
                    height={kh - 9}
                    rx={5}
                    className="kb-top"
                  />
                  <text
                    x={x + 9}
                    y={y + 5 + size}
                    style={{ fontSize: size, fill: ink }}
                    className={small ? 'kb-label kb-label-small' : 'kb-label'}
                  >
                    {main}
                  </text>
                  {small && (
                    <text
                      x={x + 9}
                      y={y + kh - 13}
                      className="kb-sub"
                      style={{
                        fill: ink,
                        fontSize: Math.min(11.5, Math.max(7, (kw - 15) / shown.length / 0.56)),
                      }}
                    >
                      {shown}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </svg>
      <p className="kb-scroll-hint small muted" aria-hidden="true">
        {scrollHint}
      </p>
    </div>
  );
}
