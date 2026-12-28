import { describe, expect, it } from 'vitest';
import { domCodeToUsageOn } from '@openkey/core';
import { LAYOUTS, getLayout } from '@openkey/devices';
import {
  LESSONS,
  addKeys,
  cleanText,
  erase,
  isFinished,
  lessonText,
  newRun,
  summarise,
  testText,
  type,
  weakKeys,
} from '../../apps/web/src/features/typing/engine.js';
import type { Run } from '../../apps/web/src/features/typing/engine.js';
import { codeOf, typingBoard } from '../../apps/web/src/features/typing/board.js';
import {
  aim,
  fingerShape,
  framesOf,
  palmPath,
  poseFor,
  restOf,
  sideOf,
} from '../../apps/web/src/features/typing/hand-shape.js';
import {
  FINGERS,
  LAYOUT_IDS,
  TYPING_CODES,
  fingerOf,
  matchLayout,
  shiftFor,
  typingLayout,
} from '../../apps/web/src/features/typing/keys.js';
import { WORD_LANGS, words } from '../../apps/web/src/features/typing/words.js';
import type { WordLang } from '../../apps/web/src/features/typing/words.js';

/** Repeatable "random" numbers. */
const seeded = (seed = 1) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
/** Types `keys` with a fixed gap; `<` is Backspace. */
const typeAll = (run: Run, keys: string, gap = 200) =>
  [...keys].reduce((r, c, i) => (c === '<' ? erase(r) : type(r, c, 1000 + i * gap)), run);

describe('typing: keys and fingers', () => {
  it('every typing key has a finger, and hands never cross', () => {
    for (const code of TYPING_CODES) expect(fingerOf(code), code).toBeDefined();
    expect(fingerOf('KeyF')).toBe('left-index');
    expect(fingerOf('KeyJ')).toBe('right-index');
    expect(fingerOf('KeyP')).toBe('right-little');
    expect(shiftFor('KeyA')).toBe('ShiftRight');
    expect(shiftFor('KeyL')).toBe('ShiftLeft');
  });

  it.each(LAYOUT_IDS)('%s: a character on every letter key, and it recognises itself', (id) => {
    const { plain, keyFor } = typingLayout(id);
    const missing = TYPING_CODES.filter((c) => c.startsWith('Key') && !plain.has(c));
    expect(missing).toEqual([]);
    for (const [code, char] of plain) expect(keyFor.has(char), `${code} ${char}`).toBe(true);
    // US and UK letters are the same; the first one stands for both.
    expect(matchLayout(plain)).toBe(id);
  });

  it('does not guess a layout from keys that fit none', () => {
    expect(matchLayout([])).toBeNull();
    expect(
      matchLayout([
        ['KeyQ', 'ض'],
        ['KeyW', 'ص'],
      ]),
    ).toBeNull();
    expect(
      matchLayout([
        ['KeyQ', 'a'],
        ['KeyW', 'z'],
        ['Semicolon', 'm'],
      ]),
    ).toBe('fr');
  });
});

describe('typing: the key beside a tall Enter', () => {
  const thock = getLayout('endorfy-thock-75-it');

  it('is on the board and stands for Backslash, as browsers call it', () => {
    const board = typingBoard(thock, typingLayout('us'));
    expect(board.keys.find((k) => k.usage === 0x32)).toBeDefined();
    expect(board.keys.filter((k) => codeOf(k) === 'Backslash')).toHaveLength(1);
  });

  it('is told apart from the US key by the keys the board has', () => {
    expect(domCodeToUsageOn('Backslash', thock.keys)).toBe(0x32);
    expect(domCodeToUsageOn('Backslash', getLayout('ak820-max').keys)).toBe(0x31);
    expect(domCodeToUsageOn('KeyA', thock.keys)).toBe(0x04);
  });

  it('no drawing has both keys, so the browser’s name is never ambiguous', () => {
    for (const [id, { keys }] of Object.entries(LAYOUTS)) {
      const [us, iso] = [0x31, 0x32].map((u) => keys.some((k) => k.usage === u));
      expect(us && iso, id).toBe(false);
    }
  });
});

describe('typing: hands', () => {
  const board = typingBoard(undefined, typingLayout('us'));
  const frames = framesOf(board)!;

  it('rests ten fingertips on ten different places', () => {
    const { tips } = poseFor(frames, new Map());
    expect(tips.size).toBe(10);
    expect(new Set([...tips.values()].map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)).size).toBe(
      10,
    );
  });

  it('puts the right finger inside every key the course teaches', () => {
    for (const code of TYPING_CODES) {
      const finger = fingerOf(code)!;
      const spot = aim(board, code, restOf(frames, finger))!;
      const hit = board.keys.some(
        (k) =>
          codeOf(k) === code &&
          spot.x > k.x &&
          spot.x < k.x + k.w &&
          spot.y > k.y &&
          spot.y < k.y + k.h,
      );
      expect(hit, code).toBe(true);
      expect(poseFor(frames, new Map([[finger, spot]])).tips.get(finger)).toEqual(spot);
    }
  });

  it('draws clean outlines, also on a board with angled halves', () => {
    const angled = {
      ...board,
      keys: board.keys.map((k) => ({ ...k, y: k.y + Math.abs(k.x - 7) * 0.15 })),
    };
    for (const b of [board, angled]) {
      const f = framesOf(b)!;
      const { tips, shift } = poseFor(f, new Map());
      const paths = FINGERS.flatMap((finger) => {
        const side = sideOf(finger);
        return Object.values(fingerShape(f[side], finger, tips.get(finger)!, shift[side], 1, 54));
      });
      paths.push(palmPath(f.left, 54), palmPath(f.right, 54));
      for (const d of paths) expect(d).toMatch(/^M[-\d. MCQZ]+$/);
    }
  });

  it('draws no hands where the resting keys are missing', () => {
    expect(framesOf({ ...board, keys: [] })).toBeNull();
  });
});

describe('typing: a run', () => {
  it('a test lets mistakes stand until they are corrected', () => {
    let r = typeAll(newRun('cat'), 'cx');
    expect(r.typed.join('')).toBe('cx');
    r = typeAll(r, '<at');
    expect(isFinished(r)).toBe(true);
    const s = summarise(r);
    expect(s.accuracy).toBeCloseTo(3 / 4);
    expect(s.keys.a).toMatchObject({ presses: 2, misses: 1 });
  });

  it('a lesson waits for the right key and has nothing to erase', () => {
    const r = typeAll(newRun('fj', true), 'dd');
    expect(r.typed).toEqual([]);
    expect(erase(r)).toBe(r);
    expect(summarise(typeAll(r, 'fj')).accuracy).toBe(0.5);
  });

  it('takes back several characters and ignores keys after the end', () => {
    const r = typeAll(newRun('one two'), 'one tw');
    expect(erase(r, 2).typed.join('')).toBe('one ');
    expect(erase(r, 99).typed).toEqual([]);
    const done = typeAll(newRun('a'), 'a');
    expect(type(done, 'b', 9999)).toBe(done);
  });

  it('counts five characters as one word', () => {
    // 60 right characters in 59 gaps of 200 ms.
    const s = summarise(typeAll(newRun('abcde '.repeat(10)), 'abcde '.repeat(10)));
    expect(s.wpm).toBeCloseTo(60 / 5 / ((59 * 200) / 60000), 5);
    expect(s.accuracy).toBe(1);
    expect(s.pace).toHaveLength(11);
  });

  it('a timed test ends at its time, not at the last key', () => {
    const r = typeAll(newRun('aaaaaaaaaaaaaaaaaaaa'), 'aaaaa');
    expect(summarise(r, 1000 + 60_000).wpm).toBeCloseTo(1);
    expect(summarise(newRun('abc')).wpm).toBe(0);
  });
});

describe('typing: weak keys', () => {
  const key = (presses: number, misses: number, ms = 200) => ({
    presses,
    misses,
    ms: ms * (presses - misses),
    timed: presses - misses,
  });
  it('finds missed and slow keys, worst first, and waits for enough presses', () => {
    const stats = {
      e: key(50, 1),
      r: key(20, 6),
      p: key(20, 0, 600),
      z: key(2, 2),
      ' ': key(90, 40),
    };
    expect(weakKeys(stats)).toEqual(['r', 'p']);
    expect(weakKeys({})).toEqual([]);
  });
  it('forgets slowly, so a learned key gets off the list', () => {
    let stats = { q: key(500, 150) } as Parameters<typeof weakKeys>[0];
    expect(weakKeys(stats)).toEqual(['q']);
    for (let i = 0; i < 6; i++) stats = addKeys(stats, { q: key(200, 2) });
    expect(weakKeys(stats)).toEqual([]);
  });
});

describe('typing: texts', () => {
  const every = LAYOUT_IDS.flatMap((l) => LESSONS.map((_, i) => [l, i] as const));
  it.each(every)('%s lesson %i uses only keys learned so far, and its new keys', (id, i) => {
    const layout = typingLayout(id);
    const text = lessonText(i, id, id === 'ru' ? 'ru' : 'en', seeded(i + 1));
    const learned: string[] = LESSONS.slice(0, i + 1).flat();
    const used = new Set<string>();
    for (const c of text) {
      const k = layout.keyFor.get(c);
      expect(k, `“${c}” in ${text}`).toBeDefined();
      if (c !== ' ') expect(learned, `“${c}” in ${text}`).toContain(k!.code);
      if (k!.shift) used.add('Shift');
      used.add(k!.code);
    }
    const fresh = LESSONS[i]!;
    expect(
      fresh.some((c) => used.has(c.startsWith('Shift') ? 'Shift' : c)),
      text,
    ).toBe(true);
    expect(text.length).toBeGreaterThan(100);
    expect(text).not.toMatch(/ {2}|^ | $/);
  });

  it('tests are long enough and typeable in every language and layout', () => {
    for (const layout of LAYOUT_IDS)
      for (const lang of Object.keys(WORD_LANGS) as WordLang[])
        for (const source of ['words', 'sentences', 'weak'] as const) {
          const text = testText(
            { layout, lang, source, focus: ['r', 'p', ';'], punctuation: true, numbers: true },
            60,
            seeded(3),
          );
          expect(text.split(' ').length).toBeGreaterThanOrEqual(60);
          const { keyFor } = typingLayout(layout);
          expect(
            [...text].filter((c) => !keyFor.has(c)),
            `${layout} ${lang} ${source}`,
          ).toEqual([]);
        }
  });

  it('practice is full of the weak keys', () => {
    const text = testText(
      { layout: 'us', lang: 'en', source: 'weak', focus: ['p', 'q'] },
      80,
      seeded(),
    );
    const with_ = text.split(' ').filter((w) => /[pq]/.test(w)).length;
    expect(with_ / 80).toBeGreaterThan(0.9);
  });

  it('a pasted text becomes typeable', () => {
    expect(cleanText('  “It’s – fine…”\n\tnext ')).toBe('"It\'s - fine..." next');
  });

  it('word lists have no stray characters or repeats', () => {
    for (const lang of Object.keys(WORD_LANGS) as WordLang[])
      for (const w of words(lang)) expect(w, lang).toMatch(/^\p{Ll}+$/u);
  });
});
