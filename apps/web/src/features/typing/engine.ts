import { typingLayout } from './keys.js';
import type { LayoutId, TypingLayout } from './keys.js';
import { SENTENCES, words } from './words.js';
import type { WordLang } from './words.js';

/* ---------- One run through a text ---------- */

export interface Stroke {
  /** Milliseconds, any clock that only moves forward. */
  at: number;
  expected: string;
  ok: boolean;
}
export interface Run {
  /** One entry per character, in the composed spelling: ö is one, however it was typed. */
  text: readonly string[];
  /** What was typed for each position so far. In a lesson the position waits for the right key. */
  typed: readonly string[];
  strokes: readonly Stroke[];
  /** A lesson goes on only with the right key; a test lets mistakes stand until corrected. */
  strict: boolean;
}

/** Code points of the composed spelling, so a rare character is one position and not two halves. */
export const charsOf = (text: string): string[] => [...text.normalize('NFC')];

export const newRun = (text: string, strict = false): Run => ({
  text: charsOf(text),
  typed: [],
  strokes: [],
  strict,
});
export const isFinished = (r: Run): boolean => r.typed.length >= r.text.length;

export function type(r: Run, char: string, at: number): Run {
  const expected = r.text[r.typed.length];
  if (expected === undefined) return r;
  const ok = char === expected;
  const strokes = [...r.strokes, { at, expected, ok }];
  return ok || !r.strict ? { ...r, strokes, typed: [...r.typed, char] } : { ...r, strokes };
}

/** Takes back the last characters. A lesson has none to take back. */
export function erase(r: Run, count = 1): Run {
  if (r.strict || !r.typed.length) return r;
  return { ...r, typed: r.typed.slice(0, Math.max(0, r.typed.length - count)) };
}

export interface KeyResult {
  presses: number;
  misses: number;
  /** Total time from the key before to this one, for right presses that followed directly. */
  ms: number;
  timed: number;
}
export interface Summary {
  /** Right characters in the text ÷ 5 per minute: one word is five characters, spaces included. */
  wpm: number;
  /** Right presses ÷ all presses, 0–1. Corrected mistakes count as presses. */
  accuracy: number;
  seconds: number;
  keys: Record<string, KeyResult>;
  /** Speed so far at each full second, for the chart. */
  pace: number[];
}

/** Pauses longer than this say nothing about how fast a key is. */
const PAUSE_MS = 2000;
const wpmOf = (chars: number, ms: number) => (ms > 0 ? chars / 5 / (ms / 60_000) : 0);

/** `endAt`: when a timed test ran out; without it the last press ends the run. */
export function summarise(r: Run, endAt?: number): Summary {
  const first = r.strokes[0]?.at ?? 0;
  const end = endAt ?? r.strokes.at(-1)?.at ?? 0;
  const strokes = r.strokes.filter((s) => s.at <= end);
  const keys: Record<string, KeyResult> = {};
  let before: Stroke | undefined;
  for (const s of strokes) {
    const k = (keys[s.expected] ??= { presses: 0, misses: 0, ms: 0, timed: 0 });
    k.presses++;
    if (!s.ok) k.misses++;
    else if (before?.ok && s.at - before.at < PAUSE_MS) {
      k.ms += s.at - before.at;
      k.timed++;
    }
    before = s;
  }
  const right = r.typed.filter((c, i) => c === r.text[i]).length;
  const pace: number[] = [];
  for (let s = 1; s <= Math.floor((end - first) / 1000); s++) {
    const till = first + s * 1000;
    pace.push(wpmOf(strokes.filter((x) => x.ok && x.at <= till).length, s * 1000));
  }
  return {
    wpm: wpmOf(right, end - first),
    accuracy: strokes.length ? strokes.filter((s) => s.ok).length / strokes.length : 0,
    seconds: (end - first) / 1000,
    keys,
    pace,
  };
}

/* ---------- What the keys have taught us ---------- */

export type KeyStats = Record<string, KeyResult>;

export function addKeys(a: KeyStats, b: KeyStats): KeyStats {
  const out = { ...a };
  for (const [char, k] of Object.entries(b)) {
    const o = out[char] ?? { presses: 0, misses: 0, ms: 0, timed: 0 };
    // Old practice fades: past 400 presses the earlier ones count half, so a learned key recovers.
    const f = o.presses > 400 ? 0.5 : 1;
    out[char] = {
      presses: o.presses * f + k.presses,
      misses: o.misses * f + k.misses,
      ms: o.ms * f + k.ms,
      timed: o.timed * f + k.timed,
    };
  }
  return out;
}

/** Keys missed often or found slowly, worst first. Needs a few presses before it judges a key. */
export function weakKeys(stats: KeyStats, count = 6): string[] {
  const seen = Object.entries(stats).filter(([c, k]) => c !== ' ' && k.presses >= 5);
  const ms = seen.reduce((a, [, k]) => a + k.ms, 0);
  const timed = seen.reduce((a, [, k]) => a + k.timed, 0);
  const mean = timed ? ms / timed : 0;
  return seen
    .map(([char, k]) => {
      const slow = mean && k.timed >= 3 ? Math.max(0, k.ms / k.timed / mean - 1.25) : 0;
      return [char, (k.misses / k.presses) * 4 + slow] as const;
    })
    .filter(([, score]) => score >= 0.2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([char]) => char);
}

/* ---------- Texts ---------- */

export type Random = () => number;
const pick = <T>(list: readonly T[], random: Random): T =>
  list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;

const typeable = (text: string, layout: TypingLayout) =>
  [...text].every((c) => layout.keyFor.has(c));

/** A pronounceable stand-in for places where no real word fits the keys learned so far. */
function madeUpWord(letters: readonly string[], must: readonly string[], random: Random): string {
  const length = 3 + Math.floor(random() * 3);
  const vowels = letters.filter((c) => /[aeiouyäöüаеиоуыэюяё]/i.test(c));
  const others = letters.filter((c) => !vowels.includes(c));
  const word = Array.from({ length }, (_, i) =>
    pick((i % 2 ? vowels : others).length ? (i % 2 ? vowels : others) : letters, random),
  );
  if (must.length) word[Math.floor(random() * length)] = pick(must, random);
  return word.join('');
}

/** The ten-finger course: new keys come in pairs, one for each hand, starting where fingers rest. */
export const LESSONS = [
  ['KeyF', 'KeyJ'],
  ['KeyD', 'KeyK'],
  ['KeyS', 'KeyL'],
  ['KeyA', 'Semicolon'],
  ['KeyG', 'KeyH'],
  ['KeyE', 'KeyI'],
  ['KeyR', 'KeyU'],
  ['KeyT', 'KeyY'],
  ['KeyW', 'KeyO'],
  ['KeyQ', 'KeyP'],
  ['KeyV', 'KeyM'],
  ['KeyB', 'KeyN'],
  ['KeyC', 'Comma'],
  ['KeyX', 'Period'],
  ['KeyZ', 'Slash'],
  ['ShiftLeft', 'ShiftRight'],
  ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'],
  ['Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'],
] as const satisfies readonly (readonly string[])[];

const isLetter = (c: string) => c.toLowerCase() !== c.toUpperCase();
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** First the new keys on their own, then words that use them. Around `size` characters. */
export function lessonText(
  index: number,
  layoutId: LayoutId,
  lang: WordLang,
  random: Random = Math.random,
  size = 110,
): string {
  const layout = typingLayout(layoutId);
  const codes: readonly string[] = LESSONS[index]!;
  const charOf = (code: string) => layout.plain.get(code);
  const fresh = codes.map(charOf).filter((c): c is string => c !== undefined);
  const known = LESSONS.slice(0, index + 1)
    .flat()
    .map(charOf)
    .filter((c): c is string => c !== undefined);
  const letters = known.filter(isLetter);
  const parts: string[] = [];
  const length = () => parts.reduce((n, p) => n + p.length + 1, 0);
  const capitals = codes.includes('ShiftLeft');

  if (!capitals) {
    for (const c of fresh) parts.push(c.repeat(3));
    while (length() < size * 0.4)
      parts.push(
        Array.from({ length: 3 + Math.floor(random() * 2) }, () => pick(fresh, random)).join(''),
      );
  }

  const pool = words(lang).filter((w) => w.length > 1 && [...w].every((c) => letters.includes(c)));
  const freshLetters = fresh.filter(isLetter);
  const marks = fresh.filter((c) => !isLetter(c) && !/\d/.test(c));
  const fitting = freshLetters.length
    ? pool.filter((w) => freshLetters.some((c) => w.includes(c)))
    : pool;
  let last = '';
  while (length() < size) {
    if (codes[0]!.startsWith('Digit') && random() < 0.6) {
      parts.push(
        Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(fresh, random)).join(''),
      );
      continue;
    }
    // A handful of words repeated is dull and teaches the word, not the key: mix in made-up ones.
    const real = fitting.length && random() < Math.min(1, fitting.length / 12);
    let word = real ? pick(fitting, random) : madeUpWord(letters, freshLetters, random);
    if (word === last) continue;
    last = word;
    if (capitals) word = capital(word);
    if (marks.length && random() < 0.6) word += pick(marks, random);
    parts.push(word);
  }
  return parts.join(' ');
}

export interface TestOptions {
  layout: LayoutId;
  lang: WordLang;
  /** `weak`: words with the characters in `focus`. `own`: the text in `own`. */
  source: 'words' | 'sentences' | 'weak' | 'own';
  focus?: readonly string[];
  own?: string;
  /** Capital letters, full stops and commas between the words. */
  punctuation?: boolean;
  numbers?: boolean;
}

/** Curly quotes, long dashes and line breaks in a pasted text become what a key can type. */
export function cleanText(text: string): string {
  return text
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

/** At least `count` words of text for a test. */
export function testText(o: TestOptions, count: number, random: Random = Math.random): string {
  if (o.source === 'own') return cleanText(o.own ?? '');
  const layout = typingLayout(o.layout);
  if (o.source === 'sentences') {
    const usable = SENTENCES.filter((s) => typeable(s, layout));
    if (usable.length) {
      const out: string[] = [];
      const left = [...usable];
      let n = 0;
      while (n < count) {
        if (!left.length) left.push(...usable);
        const [s] = left.splice(Math.floor(random() * left.length), 1);
        out.push(s!);
        n += s!.split(' ').length;
      }
      return out.join(' ');
    }
  }
  const all = words(o.lang).filter((w) => typeable(w, layout));
  const letters = [...layout.plain.values()].filter(isLetter);
  const focus = (o.focus ?? []).map((c) => c.toLowerCase()).filter((c) => layout.keyFor.has(c));
  const weak = o.source === 'weak' && focus.length ? focus : null;
  // One entry per focus character in the word: words with several weak keys come up more often.
  const pool = weak
    ? all.flatMap((w) => Array<string>([...w].filter((c) => weak.includes(c)).length).fill(w))
    : all;
  const marks = weak?.filter((c) => !isLetter(c)) ?? [];
  const out: string[] = [];
  let start = true;
  while (out.length < count) {
    let word =
      pool.length >= 8 || (pool.length && random() < 0.5)
        ? pick(pool, random)
        : madeUpWord(letters, weak?.filter(isLetter) ?? [], random);
    if (word === out.at(-1)?.toLowerCase()) continue;
    if (o.numbers && random() < 0.15)
      word = String(Math.floor(random() * 10 ** (1 + Math.floor(random() * 4))));
    if (marks.length && random() < 0.5) word += pick(marks, random);
    if (o.punctuation) {
      if (start && typeable(capital(word), layout)) word = capital(word);
      const end = random();
      start = end < 0.12;
      word += start ? pick(['.', '.', '?', '!'], random) : end < 0.24 ? ',' : '';
    }
    out.push(typeable(word, layout) ? word : word.replace(/[^\p{L}\p{N}]/gu, ''));
  }
  return out.join(' ');
}

/* ---------- Switch bounce ---------- */

/** Shorter than any deliberate double press: the switch, not the finger, closed twice. */
export const BOUNCE_MS = 15;
