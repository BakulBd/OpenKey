import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ComponentProps, KeyboardEvent } from 'react';
import { BOUNCE_MS, charsOf, erase, isFinished, newRun, summarise, type } from './engine.js';
import type { Run, Summary } from './engine.js';
import { TYPING_CODES, matchLayout, typingLayout } from './keys.js';
import type { LayoutId } from './keys.js';

/** Something outside the typing itself that makes right keys come out wrong. */
export type TypingHint =
  | { kind: 'caps' }
  | { kind: 'alphabet' }
  | { kind: 'layout'; layout: LayoutId }
  | { kind: 'bounce'; key: string };

export interface Typist {
  run: Run;
  /** Set once the text or the time has run out. */
  result: Summary | null;
  focused: boolean;
  /** Seconds left in a timed test. */
  left: number | undefined;
  hint: TypingHint | null;
  /** The last key was wrong: what it typed. */
  wrong: string | undefined;
  /** No key for a moment: time to show what to press. */
  idle: boolean;
  field: ComponentProps<'textarea'>;
}

/** Fingers are still moving when a text ends; keys in this time must not start the next one. */
const CALM_MS = 800;
const IDLE_MS = 1400;
const LETTER = /^\p{L}$/u;
const LATIN = /^\p{Script=Latin}$/u;
const BASIC = /^[a-z]$/i;
const SIGN = /^\p{M}$/u;

/**
 * Whether `c` may still turn into the expected character. While an input method composes, a dead
 * key shows ´ before é and other scripts show Latin letters first; only a plain letter for a plain
 * letter is surely wrong (phones compose every word). Outside of that, a vowel sign can be the
 * first half of a longer one: ে before ো. A finished letter is never held back.
 */
export const mayBecome = (c: string, expected: string | undefined, composing: boolean): boolean =>
  c !== expected &&
  (composing
    ? !(BASIC.test(c) && expected && BASIC.test(expected))
    : SIGN.test(c) && !!expected?.normalize('NFD').startsWith(c));

/**
 * Takes keys through a real text field, so every way of typing works: input methods, dead keys and
 * the keyboard of a phone. What changed in the field since the last event is what was typed.
 */
export function useTypist({
  text,
  layout,
  strict = false,
  seconds,
  onEnd,
  onRestart,
  onNext,
}: {
  text: string;
  layout: LayoutId;
  strict?: boolean;
  seconds?: number;
  onEnd: (s: Summary) => void;
  onRestart: () => void;
  /** Enter, once the result is on screen. */
  onNext: () => void;
}): Typist {
  const [run, setRun] = useState<Run>(() => newRun(text, strict));
  const [result, setResult] = useState<Summary | null>(null);
  const [focused, setFocused] = useState(false);
  const [left, setLeft] = useState(seconds);
  const [hint, setHint] = useState<TypingHint | null>(null);
  const [wrong, setWrong] = useState<string>();
  const [idle, setIdle] = useState(true);
  const field = useRef<HTMLTextAreaElement>(null);
  const now = useRef({
    run,
    value: [] as readonly string[],
    wrong: undefined as string | undefined,
    ended: 0,
    /** Time spent away from the page does not count. */
    away: 0,
    leftAt: undefined as number | undefined,
    released: new Map<string, number>(),
    bounces: 0,
    seen: new Map<string, string>(),
  });

  useEffect(() => {
    // On a phone the field would open the on-screen keyboard over a page nobody has read yet.
    // Somebody writing their own text starts a new test with every letter: leave the focus there.
    if (document.activeElement?.matches('.type-own')) return;
    if (matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true });
    // The result can come with a field of its own, which has to take Enter.
  }, [result]);

  const finish = (at?: number) => {
    const s = summarise(now.current.run, at);
    now.current.ended = performance.now();
    setResult(s);
    onEnd(s);
  };
  const deadline = () => {
    const first = now.current.run.strokes[0]?.at;
    return seconds && first !== undefined ? first + seconds * 1000 : Infinity;
  };

  const tick = useEffectEvent(() => {
    const at = performance.now() - now.current.away;
    if (at >= deadline()) finish(deadline());
    else setLeft(Math.ceil((deadline() - at) / 1000));
  });
  const running = !!seconds && focused && !result && run.strokes.length > 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (idle || result) return;
    const timer = setTimeout(() => setIdle(true), IDLE_MS);
    return () => clearTimeout(timer);
  }, [idle, result, run]);

  const typed = (input: string, stamp: number, composing: boolean) => {
    const s = now.current;
    if (s.ended) return;
    const at = stamp - s.away;
    if (at >= deadline()) return finish(deadline());
    const value = charsOf(input);
    let same = 0;
    while (same < s.value.length && s.value[same] === value[same]) same++;
    const added = value.slice(same);
    const removed = s.value.length - same;
    let next = s.run;
    let miss = s.wrong;
    if (removed) {
      next = erase(next, removed);
      miss = undefined;
    }
    let scored = same;
    for (const c of added) {
      const last = scored === value.length - 1;
      if ((composing || last) && mayBecome(c, next.text[next.typed.length], composing)) break;
      scored++;
      miss = c === next.text[next.typed.length] ? undefined : c;
      next = type(next, c, at);
    }
    s.value = value.slice(0, scored);
    s.run = next;
    s.wrong = miss;
    setRun(next);
    setWrong(miss);
    setIdle(false);
    if (isFinished(next)) finish();
  };

  const check = (e: KeyboardEvent) => {
    const s = now.current;
    const plainKey = e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;
    if (!plainKey) return;
    const up = s.released.get(e.code);
    if (up !== undefined && e.timeStamp - up < BOUNCE_MS) s.bounces++;
    const expected = s.run.text[s.run.typed.length] ?? '';
    if (!e.shiftKey && TYPING_CODES.includes(e.code)) s.seen.set(e.code, e.key);
    const known = typingLayout(layout).plain;
    const fits = [...s.seen].filter(([code, c]) => known.get(code) === c.toLowerCase()).length;
    const other = s.seen.size >= 5 && fits / s.seen.size < 0.7 ? matchLayout(s.seen) : null;
    if (e.getModifierState('CapsLock') && LETTER.test(e.key)) setHint({ kind: 'caps' });
    else if (other && other !== layout) setHint({ kind: 'layout', layout: other });
    else if (
      LETTER.test(e.key) &&
      LETTER.test(expected) &&
      LATIN.test(e.key) !== LATIN.test(expected)
    )
      setHint({ kind: 'alphabet' });
    else if (s.bounces >= 2) setHint({ kind: 'bounce', key: e.key.toUpperCase() });
    else setHint(null);
  };

  return {
    run,
    result,
    focused,
    left,
    hint,
    wrong,
    idle,
    field: {
      ref: field,
      autoComplete: 'off',
      autoCorrect: 'off',
      autoCapitalize: 'off',
      spellCheck: false,
      rows: 1,
      onInput: (e) => {
        const native = e.nativeEvent as InputEvent;
        typed(e.currentTarget.value, e.timeStamp, native.isComposing);
      },
      onCompositionEnd: (e) => typed(e.currentTarget.value, e.timeStamp, false),
      onPaste: (e) => e.preventDefault(),
      onDrop: (e) => e.preventDefault(),
      onSelect: (e) => {
        const el = e.currentTarget;
        const end = el.value.length;
        if (el.selectionStart !== end && el.selectionEnd !== end) el.setSelectionRange(end, end);
      },
      onKeyDown: (e) => {
        // Tab leaves the field, and an input method uses Escape to drop what it shows.
        if (e.key === 'Tab' || e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          return onRestart();
        }
        const s = now.current;
        if (s.ended) {
          if (e.ctrlKey || e.altKey || e.metaKey) return;
          e.preventDefault();
          if (e.key === 'Enter' && !e.repeat && performance.now() - s.ended > CALM_MS) onNext();
          return;
        }
        const moves = /^(Arrow|Home|End|Page|Enter|Delete)/.test(e.key);
        if (moves || (e.repeat && e.key !== 'Backspace')) return e.preventDefault();
        check(e);
      },
      onKeyUp: (e) => void now.current.released.set(e.code, e.timeStamp),
      onFocus: () => {
        const s = now.current;
        if (s.leftAt !== undefined) s.away += performance.now() - s.leftAt;
        s.leftAt = undefined;
        setFocused(true);
      },
      onBlur: () => {
        const s = now.current;
        if (s.run.strokes.length) s.leftAt = performance.now();
        setFocused(false);
      },
    },
  };
}
