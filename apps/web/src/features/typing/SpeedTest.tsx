import { useState } from 'react';
import { Field } from '../../components/ui.js';
import { useI18n } from '../../i18n/i18n.js';
import { readPref, writePref } from '../../state/prefs.js';
import { useKeyboard } from '../../state/keyboard.js';
import { printed } from './board.js';
import { addKeys, cleanText, testText, weakKeys } from './engine.js';
import type { Summary, TestOptions } from './engine.js';
import { CountUp } from './CountUp.js';
import { Hint } from './Hint.js';
import type { LayoutId } from './keys.js';
import { LineChart } from './LineChart.js';
import { Missed } from './Missed.js';
import { withResult } from './progress.js';
import type { TypingData } from './progress.js';
import { TypeField } from './TypeField.js';
import { useTypist } from './useTypist.js';
import type { WordLang } from './words.js';

const TIMES = [15, 30, 60, 120] as const;
const SOURCES = ['words', 'sentences', 'weak', 'own'] as const;
type Source = TestOptions['source'];
/** Enough text for 260 words per minute; nobody runs out before the time does. */
const WORDS_PER_SECOND = 4.4;
const MAX_OWN = 5000;

export function SpeedTest({
  layout,
  lang,
  data,
  change,
  onPractise,
  onLayout,
}: {
  layout: LayoutId;
  lang: WordLang;
  data: TypingData;
  change: (f: (d: TypingData) => TypingData) => void;
  onPractise: () => void;
  onLayout: (id: LayoutId) => void;
}) {
  const { t } = useI18n();
  const { device } = useKeyboard();
  const weak = weakKeys(data.keys);
  const [seconds, setSeconds] = useState<number>(
    () => TIMES.find((s) => String(s) === readPref('typing.seconds')) ?? 30,
  );
  const [source, setSource] = useState<Source>('words');
  const [punctuation, setPunctuation] = useState(false);
  const [numbers, setNumbers] = useState(false);
  const [own, setOwn] = useState(() => readPref('typing.own') ?? '');
  const make = (o: Partial<TestOptions> & { seconds?: number } = {}) =>
    testText(
      { layout, lang, source, punctuation, numbers, own, focus: weak, ...o },
      Math.ceil((o.seconds ?? seconds) * WORDS_PER_SECOND),
    );
  const [round, setRound] = useState(() => ({ id: 0, text: make() }));
  const start = (o?: Parameters<typeof make>[0]) =>
    setRound((r) => ({ id: r.id + 1, text: make(o) }));

  const chips = <T extends string | number>(
    label: string,
    options: readonly (readonly [T, string])[],
    value: T,
    pick: (v: T) => void,
  ) => (
    <div className="chips wrap" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          className={`chip ${v === value ? 'on' : ''}`}
          aria-pressed={v === value}
          onClick={() => pick(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <div className="type-options">
        {chips(
          t('typing.time'),
          TIMES.map((s) => [s, t('typing.seconds', { n: s })] as const),
          seconds,
          (s) => {
            setSeconds(s);
            writePref('typing.seconds', String(s));
            start({ seconds: s });
          },
        )}
        {chips(
          t('typing.text'),
          SOURCES.filter((s) => s !== 'weak' || weak.length > 0).map(
            (s) => [s, t(`typing.source.${s}`)] as const,
          ),
          source,
          (s) => {
            setSource(s);
            start({ source: s });
          },
        )}
        {(source === 'words' || source === 'weak') && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={punctuation}
                onChange={(e) => {
                  setPunctuation(e.target.checked);
                  start({ punctuation: e.target.checked });
                }}
              />
              {t('typing.punctuation')}
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={numbers}
                onChange={(e) => {
                  setNumbers(e.target.checked);
                  start({ numbers: e.target.checked });
                }}
              />
              {t('typing.numbers')}
            </label>
          </>
        )}
      </div>
      {source === 'own' && (
        <Field label={t('typing.own')} hint={t('typing.own.hint')}>
          <textarea
            className="type-own"
            rows={4}
            maxLength={MAX_OWN}
            value={own}
            onChange={(e) => {
              setOwn(e.target.value);
              writePref('typing.own', e.target.value);
              start({ own: e.target.value });
            }}
          />
        </Field>
      )}
      {round.text && (
        <Test
          key={round.id}
          text={round.text}
          layout={layout}
          seconds={seconds}
          data={data}
          onLayout={onLayout}
          onRestart={() => start()}
          onPractise={onPractise}
          onEnd={(s) =>
            change((d) =>
              withResult(
                { ...d, keys: addKeys(d.keys, s.keys) },
                {
                  at: new Date().toISOString(),
                  wpm: s.wpm,
                  accuracy: s.accuracy,
                  seconds: Math.round(s.seconds),
                  source,
                  ...(device && !device.demo ? { keyboard: device.info.model } : {}),
                },
              ),
            )
          }
        />
      )}
      {source === 'own' && !cleanText(own) && <p className="muted">{t('typing.own.empty')}</p>}
    </>
  );
}

function Test({
  text,
  layout,
  seconds,
  data,
  onEnd,
  onRestart,
  onPractise,
  onLayout,
}: {
  text: string;
  layout: LayoutId;
  seconds: number;
  data: TypingData;
  onEnd: (s: Summary) => void;
  onRestart: () => void;
  onPractise: () => void;
  onLayout: (id: LayoutId) => void;
}) {
  const { t, formatNumber } = useI18n();
  // The best before this test: afterwards the test itself is among the results.
  const [best] = useState(() =>
    Math.max(0, ...data.results.filter((r) => Math.abs(r.seconds - seconds) < 2).map((r) => r.wpm)),
  );
  const typist = useTypist({ text, layout, seconds, onEnd, onRestart, onNext: onRestart });
  const s = typist.result;
  if (s) {
    const percent = formatNumber(Math.floor(s.accuracy * 100) / 100, { style: 'percent' });
    const missed = Object.entries(s.keys)
      .filter(([c, k]) => c !== ' ' && k.misses)
      .sort((a, b) => b[1].misses - a[1].misses)
      .slice(0, 6)
      .map(([c]) => printed(c));
    // Guesswork typed at speed is not a record.
    const counts = s.accuracy >= 0.8 && s.wpm >= 1;
    const weak = weakKeys(data.keys);
    return (
      <section className="card type-card">
        <div className="type-result" role="status">
          <p className="type-figure">
            <strong>
              <CountUp value={s.wpm} />
            </strong>{' '}
            {t('typing.wpm')}
          </p>
          <p>
            {t('typing.accuracy', { accuracy: percent })}{' '}
            {counts &&
              (s.wpm > best
                ? best > 0 && t('typing.record', { wpm: formatNumber(Math.round(best)) })
                : t('typing.best', { wpm: formatNumber(Math.round(best)), n: seconds }))}
          </p>
          <Missed keys={missed} />
        </div>
        {s.pace.length > 4 && (
          <LineChart
            label={t('typing.pace')}
            points={s.pace.map((y, i) => ({
              y,
              x: t('typing.seconds', { n: i + 1 }),
              detail: t('typing.pace.point', { n: i + 1, wpm: Math.round(y) }),
            }))}
          />
        )}
        <div className="row wrap">
          <button type="button" className="btn primary" onClick={onRestart}>
            {t('typing.again')} <kbd>Enter</kbd>
          </button>
          {weak.length > 0 && (
            <button type="button" className="btn" onClick={onPractise}>
              {t('typing.practise', { keys: weak.map(printed).join(' ') })}
            </button>
          )}
        </div>
        {/* Keeps the keys that are still coming, and takes Enter. */}
        <textarea
          {...typist.field}
          tabIndex={-1}
          className="visually-hidden"
          aria-label={t('typing.field')}
        />
      </section>
    );
  }
  return (
    <section className="card type-card">
      <div className="type-clock">
        <span className="num">{typist.left}</span>
        <button type="button" className="btn ghost small" onClick={onRestart}>
          {t('typing.newText')} <kbd>Esc</kbd>
        </button>
      </div>
      <TypeField typist={typist} lines={3} />
      <Hint hint={typist.hint} onLayout={onLayout} />
    </section>
  );
}
