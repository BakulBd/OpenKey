import { useId, useLayoutEffect, useRef } from 'react';
import { useT } from '../../i18n/i18n.js';
import type { Typist } from './useTypist.js';

/**
 * The text to type. An invisible text field lies over it and takes the keys, so a tap or click
 * anywhere on the text is enough to start.
 */
export function TypeField({ typist, lines }: { typist: Typist; lines?: number }) {
  const t = useT();
  const id = useId();
  const box = useRef<HTMLParagraphElement>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const caret = useRef<HTMLElement>(null);
  const { run, wrong, focused } = typist;
  const at = run.typed.length;

  // Runs of characters in the same state share one element: fewer nodes, and joined scripts stay joined.
  const parts: { from: number; ok: boolean; text: string }[] = [];
  for (let i = 0; i < at; i++) {
    const ok = run.typed[i] === run.text[i];
    const last = parts.at(-1);
    if (last?.ok === ok) last.text += run.text[i];
    else parts.push({ from: i, ok, text: run.text[i]! });
  }

  // The line being typed stays the second one, with the finished line above it. The caret is one
  // element that glides to the next character.
  useLayoutEffect(() => {
    const el = box.current;
    const c = cursor.current;
    const mark = caret.current;
    if (!el || !c || !mark) return;
    if (lines) el.scrollTop = Math.max(0, c.offsetTop - c.offsetHeight * 1.3);
    mark.style.transform = `translate(${c.offsetLeft}px, ${c.offsetTop}px)`;
    mark.style.height = `${c.offsetHeight}px`;
  });

  return (
    <div className={`type-field ${focused ? 'is-focused' : ''}`}>
      <p className="visually-hidden" id={id}>
        {run.text.join('')}
      </p>
      <p
        className="type-text"
        aria-hidden="true"
        ref={box}
        style={lines ? { maxHeight: `calc(${lines} * 1.7em)` } : undefined}
      >
        <i ref={caret} className="type-caret" hidden={at >= run.text.length} />
        {parts.map((p) => (
          <span key={p.from} className={p.ok ? 'type-ok' : 'type-wrong'}>
            {p.text}
          </span>
        ))}
        <span ref={cursor} className={`type-next ${run.strict && wrong ? 'is-missed' : ''}`}>
          {run.text[at]}
        </span>
        {run.text.slice(at + 1).join('')}
      </p>
      <textarea
        {...typist.field}
        className="type-input"
        aria-label={t('typing.field')}
        aria-describedby={id}
      />
      {!focused && (
        <span className="type-pause">
          {t(run.strokes.length ? 'typing.paused' : 'typing.click')}
        </span>
      )}
    </div>
  );
}
