import { useState } from 'react';
import { Icon } from '../../components/Icon.js';
import { useI18n } from '../../i18n/i18n.js';
import { readPref, writePref } from '../../state/prefs.js';
import { printed } from './board.js';
import { Guide } from './KeyGuide.js';
import { LESSONS, addKeys, lessonText, testText, weakKeys } from './engine.js';
import type { Summary } from './engine.js';
import { Hint } from './Hint.js';
import { Missed } from './Missed.js';
import { typingLayout } from './keys.js';
import type { LayoutId } from './keys.js';
import type { TypingData } from './progress.js';
import { TypeField } from './TypeField.js';
import { useTypist } from './useTypist.js';
import type { WordLang } from './words.js';

/** Right keys needed to tick a lesson. Speed is never asked for: it follows from sure fingers. */
const GOAL = 0.95;
export type LessonId = number | 'weak';

export function Learn({
  layout,
  lang,
  data,
  change,
  first,
  onLayout,
}: {
  layout: LayoutId;
  lang: WordLang;
  data: TypingData;
  change: (f: (d: TypingData) => TypingData) => void;
  first?: LessonId;
  onLayout: (id: LayoutId) => void;
}) {
  const { t, formatNumber } = useI18n();
  const weak = weakKeys(data.keys);
  const make = (lesson: LessonId) => ({
    lesson,
    text:
      lesson === 'weak'
        ? testText({ layout, lang, source: 'weak', focus: weak }, 26)
        : lessonText(lesson, layout, lang),
  });
  const passed = (i: number) => (data.lessons[i]?.accuracy ?? 0) >= GOAL;
  const [round, setRound] = useState(() => {
    const open = LESSONS.findIndex((_, i) => !passed(i));
    return { id: 0, ...make(first ?? (open < 0 ? LESSONS.length - 1 : open)) };
  });
  const [colour, setColour] = useState(() => readPref('typing.colour') !== 'off');
  const start = (lesson: LessonId) => setRound((r) => ({ id: r.id + 1, ...make(lesson) }));

  const plain = typingLayout(layout).plain;
  const name = (i: number): string => {
    const codes: readonly string[] = LESSONS[i]!;
    if (codes[0] === 'ShiftLeft') return t('typing.capitals');
    const chars = codes.map((c) => printed(plain.get(c) ?? ''));
    return chars.length > 2 ? `${chars[0]} – ${chars.at(-1)}` : chars.join(' ');
  };
  const learned = new Set<string>(
    LESSONS.slice(0, round.lesson === 'weak' ? undefined : round.lesson + 1).flat(),
  );

  return (
    <>
      <nav className="course" aria-label={t('typing.lessons')}>
        <ol>
          {LESSONS.map((_, i) => (
            <li key={i}>
              <button
                type="button"
                className={`course-key ${passed(i) ? 'is-done' : ''}`}
                aria-current={round.lesson === i ? 'step' : undefined}
                aria-label={t(passed(i) ? 'typing.lesson.done' : 'typing.lesson', {
                  n: i + 1,
                  keys: name(i),
                })}
                onClick={() => start(i)}
              >
                {name(i)}
                {passed(i) && <Icon name="check" size={13} />}
              </button>
            </li>
          ))}
          {weak.length > 0 && (
            <li>
              <button
                type="button"
                className="course-key"
                aria-current={round.lesson === 'weak' ? 'step' : undefined}
                onClick={() => start('weak')}
              >
                {t('typing.weak')}
              </button>
            </li>
          )}
        </ol>
      </nav>
      <Lesson
        key={round.id}
        text={round.text}
        layout={layout}
        colour={colour}
        learned={learned}
        intro={
          round.lesson === 0
            ? t('typing.home', {
                left: ['KeyA', 'KeyS', 'KeyD', 'KeyF'].map((c) => printed(plain.get(c)!)).join(' '),
                right: ['KeyJ', 'KeyK', 'KeyL', 'Semicolon']
                  .map((c) => printed(plain.get(c)!))
                  .join(' '),
                f: printed(plain.get('KeyF')!),
                j: printed(plain.get('KeyJ')!),
              })
            : undefined
        }
        onLayout={onLayout}
        onEnd={(s) =>
          change((d) => {
            const best = d.lessons[round.lesson];
            const better = round.lesson !== 'weak' && (!best || s.accuracy >= best.accuracy);
            return {
              ...d,
              keys: addKeys(d.keys, s.keys),
              lessons: better
                ? { ...d.lessons, [round.lesson]: { accuracy: s.accuracy, wpm: s.wpm } }
                : d.lessons,
            };
          })
        }
        onRestart={() => start(round.lesson)}
        after={(s) => {
          const good = s.accuracy >= GOAL;
          const next = round.lesson === 'weak' ? undefined : round.lesson + 1;
          const more = next !== undefined && next < LESSONS.length ? next : undefined;
          const missed = Object.keys(s.keys).filter((c) => c !== ' ' && s.keys[c]!.misses > 1);
          const vars = {
            accuracy: formatNumber(Math.floor(s.accuracy * 100) / 100, { style: 'percent' }),
            goal: formatNumber(GOAL, { style: 'percent' }),
            wpm: formatNumber(Math.round(s.wpm)),
          };
          return {
            title: t(good ? 'typing.good' : 'typing.slower', vars),
            detail: `${t('typing.lessonSpeed', vars)} ${good && next === LESSONS.length ? t('typing.allDone') : ''}`,
            missed: missed.map(printed),
            actions:
              good && more !== undefined
                ? [
                    [t('typing.next', { keys: name(more) }), () => start(more)],
                    [t('typing.again'), () => start(round.lesson)],
                  ]
                : [
                    [t('typing.again'), () => start(round.lesson)],
                    ...(more !== undefined
                      ? [[t('typing.next', { keys: name(more) }), () => start(more)] as const]
                      : []),
                  ],
          };
        }}
      />
      <label className="check small">
        <input
          type="checkbox"
          checked={colour}
          onChange={(e) => {
            setColour(e.target.checked);
            writePref('typing.colour', e.target.checked ? 'on' : 'off');
          }}
        />
        {t('typing.colour')}
      </label>
    </>
  );
}

interface After {
  title: string;
  detail: string;
  missed: string[];
  /** The first is the primary one; Enter presses it. */
  actions: readonly (readonly [label: string, run: () => void])[];
}

function Lesson({
  text,
  layout,
  colour,
  learned,
  intro,
  onEnd,
  onRestart,
  onLayout,
  after,
}: {
  text: string;
  layout: LayoutId;
  colour: boolean;
  learned: ReadonlySet<string>;
  intro: string | undefined;
  onEnd: (s: Summary) => void;
  onRestart: () => void;
  onLayout: (id: LayoutId) => void;
  after: (s: Summary) => After;
}) {
  const [end, setEnd] = useState<After | null>(null);
  const typist = useTypist({
    text,
    layout,
    strict: true,
    onEnd: (s) => {
      setEnd(after(s));
      onEnd(s);
    },
    onRestart,
    onNext: () => end?.actions[0]?.[1](),
  });
  return (
    <section className="card type-card">
      {intro && !end && <p className="type-intro">{intro}</p>}
      <TypeField typist={typist} lines={3} />
      {end ? (
        <div className="type-end" role="status">
          <strong>{end.title}</strong>
          <p>{end.detail}</p>
          <Missed keys={end.missed} />
          <div className="row wrap">
            {end.actions.map(([label, go], i) => (
              <button
                key={label}
                type="button"
                className={`btn ${i ? '' : 'primary'}`}
                onClick={go}
              >
                {label}
                {!i && <kbd>Enter</kbd>}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <Hint hint={typist.hint} onLayout={onLayout} />
          <Guide
            next={typist.run.text[typist.run.typed.length]}
            layout={layout}
            colour={colour}
            learned={learned}
            idle={typist.idle}
          />
        </>
      )}
    </section>
  );
}
