import { useState } from 'react';
import type { CSSProperties } from 'react';
import { Dialog } from '../../components/Dialog.js';
import { KeyboardView } from '../../components/KeyboardView.js';
import { Card, EmptyState } from '../../components/ui.js';
import { useI18n } from '../../i18n/i18n.js';
import { codeOf, printed } from './board.js';
import { useTypingBoard } from './KeyGuide.js';
import type { KeyResult } from './engine.js';
import { typingLayout } from './keys.js';
import type { LayoutId } from './keys.js';
import { LineChart } from './LineChart.js';
import type { TestResult, TypingData } from './progress.js';

/** Below this a share of mistakes says more about chance than about the finger. */
const ENOUGH = 5;
const mean = (n: readonly number[]) => n.reduce((a, b) => a + b, 0) / n.length;

export function Progress({
  layout,
  data,
  onTest,
  onClear,
}: {
  layout: LayoutId;
  data: TypingData;
  onTest: () => void;
  onClear: () => void;
}) {
  const { t, formatNumber, formatDate, locale } = useI18n();
  const [asking, setAsking] = useState(false);
  const percent = (n: number) => formatNumber(Math.floor(n * 100) / 100, { style: 'percent' });
  const day = (at: string) =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(at));
  const { results } = data;
  const fast = results.filter((r) => r.accuracy >= 0.8);
  const recent = results.slice(-10);
  const boards = new Map<string, TestResult[]>();
  for (const r of results)
    if (r.keyboard) boards.set(r.keyboard, [...(boards.get(r.keyboard) ?? []), r]);

  if (!results.length && !Object.keys(data.keys).length)
    return (
      <Card>
        <EmptyState
          title={t('typing.none')}
          actions={
            <button type="button" className="btn primary" onClick={onTest}>
              {t('typing.tab.test')}
            </button>
          }
        >
          {t('typing.none.text')}
        </EmptyState>
      </Card>
    );

  return (
    <>
      {results.length > 0 && (
        <Card title={t('typing.speed')}>
          <dl className="type-figures">
            <div>
              <dt>
                {recent.length > 1
                  ? t('typing.figure.recent', { n: recent.length })
                  : t('typing.figure.last')}
              </dt>
              <dd>
                <strong>{formatNumber(Math.round(mean(recent.map((r) => r.wpm))))}</strong>{' '}
                {t('typing.wpm')}
              </dd>
            </div>
            <div>
              <dt>{t('typing.figure.best')}</dt>
              <dd>
                <strong>{formatNumber(Math.round(Math.max(0, ...fast.map((r) => r.wpm))))}</strong>{' '}
                {t('typing.wpm')}
              </dd>
            </div>
            <div>
              <dt>{t('typing.figure.accuracy')}</dt>
              <dd>
                <strong>{percent(mean(recent.map((r) => r.accuracy)))}</strong>
              </dd>
            </div>
          </dl>
          {results.length > 1 && (
            <LineChart
              label={t('typing.speed.chart', { n: results.length })}
              points={results.map((r) => ({
                y: r.wpm,
                x: day(r.at),
                detail: `${Math.round(r.wpm)} ${t('typing.wpm')} · ${percent(r.accuracy)} · ${formatDate(r.at)}`,
              }))}
            />
          )}
          {boards.size > 1 && <Boards boards={boards} />}
          <details className="plain-details">
            <summary>{t('typing.results', { n: results.length })}</summary>
            <div className="table-wrap type-table">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{t('typing.col.date')}</th>
                    <th>{t('typing.wpm')}</th>
                    <th>{t('typing.col.accuracy')}</th>
                    <th>{t('typing.time')}</th>
                    <th>{t('typing.text')}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...results].reverse().map((r) => (
                    <tr key={r.at}>
                      <td>{formatDate(r.at)}</td>
                      <td className="num">{Math.round(r.wpm)}</td>
                      <td>{percent(r.accuracy)}</td>
                      <td>{t('typing.seconds', { n: r.seconds })}</td>
                      <td>{sourceName(r.source, t)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details className="plain-details">
            <summary>{t('typing.how')}</summary>
            <p>{t('typing.how.text')}</p>
          </details>
        </Card>
      )}
      <KeyMap layout={layout} data={data} />
      <div>
        <button type="button" className="btn danger" onClick={() => setAsking(true)}>
          {t('typing.clear')}
        </button>
      </div>
      {asking && (
        <Dialog
          title={t('typing.clear.title')}
          tone="danger"
          onClose={() => setAsking(false)}
          actions={
            <>
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  setAsking(false);
                  onClear();
                }}
              >
                {t('typing.clear')}
              </button>
            </>
          }
        >
          <p>{t('typing.clear.text')}</p>
        </Dialog>
      )}
    </>
  );
}

const sourceName = (source: string, t: ReturnType<typeof useI18n>['t']) =>
  source === 'words' || source === 'sentences' || source === 'weak' || source === 'own'
    ? t(`typing.source.${source}`)
    : source;

function Boards({ boards }: { boards: Map<string, TestResult[]> }) {
  const { t, formatNumber } = useI18n();
  return (
    <div className="table-wrap type-table">
      <table className="tbl">
        <caption>{t('typing.boards')}</caption>
        <thead>
          <tr>
            <th>{t('typing.col.keyboard')}</th>
            <th>{t('typing.wpm')}</th>
            <th>{t('typing.col.accuracy')}</th>
            <th>{t('typing.col.tests')}</th>
          </tr>
        </thead>
        <tbody>
          {[...boards].map(([name, list]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td className="num">{Math.round(mean(list.map((r) => r.wpm)))}</td>
              <td>
                {formatNumber(Math.floor(mean(list.map((r) => r.accuracy)) * 100) / 100, {
                  style: 'percent',
                })}
              </td>
              <td>{list.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Which keys are missed or found slowly: one hue, stronger where it is worse. */
function KeyMap({ layout, data }: { layout: LayoutId; data: TypingData }) {
  const { t, formatNumber } = useI18n();
  const [by, setBy] = useState<'missed' | 'slow'>('missed');
  const board = useTypingBoard(layout);
  const { keyFor, plain } = typingLayout(layout);
  // Capitals and signs count for the key they are on.
  const perKey = new Map<string, KeyResult>();
  for (const [char, k] of Object.entries(data.keys)) {
    const code = keyFor.get(char)?.code;
    if (!code) continue;
    const o = perKey.get(code) ?? { presses: 0, misses: 0, ms: 0, timed: 0 };
    perKey.set(code, {
      presses: o.presses + k.presses,
      misses: o.misses + k.misses,
      ms: o.ms + k.ms,
      timed: o.timed + k.timed,
    });
  }
  const value = (k: KeyResult) =>
    by === 'missed'
      ? k.presses >= ENOUGH
        ? k.misses / k.presses
        : undefined
      : k.timed >= ENOUGH
        ? k.ms / k.timed
        : undefined;
  const values = [...perKey.values()].map(value).filter((v) => v !== undefined);
  // A key missed every fifth time is as bad as it gets; for speed the span is the typist's own.
  const low = by === 'missed' ? 0 : Math.min(...values);
  const high = by === 'missed' ? 0.2 : Math.max(...values, low + 1);
  const share = (v: number) => Math.min(1, (v - low) / (high - low));
  const heat = (part: number) =>
    `color-mix(in oklab, var(--heat) ${Math.round(part * 100)}%, var(--key-top))`;
  const show = (v: number) =>
    by === 'missed'
      ? formatNumber(v, { style: 'percent', maximumFractionDigits: 0 })
      : t('typing.ms', { n: Math.round(v) });
  const rows = [...perKey]
    .flatMap(([code, k]) => {
      const v = value(k);
      return v === undefined ? [] : [{ code, k, v }];
    })
    .sort((a, b) => b.v - a.v);
  const label = (code: string) =>
    code === 'Space' ? t('typing.space') : printed(plain.get(code) ?? '');
  if (!perKey.size) return null;
  return (
    <Card
      title={t('typing.keys')}
      actions={
        <div className="chips" role="group" aria-label={t('typing.keys')}>
          {(['missed', 'slow'] as const).map((x) => (
            <button
              key={x}
              type="button"
              className={`chip ${by === x ? 'on' : ''}`}
              aria-pressed={by === x}
              onClick={() => setBy(x)}
            >
              {t(`typing.keys.${x}`)}
            </button>
          ))}
        </div>
      }
    >
      <div className="type-map">
        <KeyboardView
          layout={board}
          label={t('typing.keys')}
          fill={(k) => {
            const r = perKey.get(codeOf(k) ?? '');
            const v = r && value(r);
            return v === undefined ? undefined : heat(share(v));
          }}
          legend={(k) => {
            const r = perKey.get(codeOf(k) ?? '');
            const v = r && value(r);
            return v ? show(v) : undefined;
          }}
        />
      </div>
      <p className="heat-key small muted">
        {t(`typing.keys.${by}.low`)}
        {[0, 0.25, 0.5, 0.75, 1].map((p) => (
          <i key={p} style={{ '--step': heat(p) } as CSSProperties} />
        ))}
        {t(`typing.keys.${by}.high`)}
      </p>
      <details className="plain-details">
        <summary>{t('typing.keys.table')}</summary>
        <div className="table-wrap type-table">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('typing.col.key')}</th>
                <th>{t(`typing.keys.${by}`)}</th>
                <th>{t('typing.col.presses')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ code, k, v }) => (
                <tr key={code}>
                  <th scope="row">{label(code)}</th>
                  <td className="num">{show(v)}</td>
                  <td>{Math.round(k.presses)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}
