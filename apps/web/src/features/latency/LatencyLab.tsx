import { useEffect, useRef, useState } from 'react';
import { cadenceStats } from '@openkey/core';
import type { CadenceStats } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Card, KV, PageHeader } from '../../components/ui.js';
import { Tabs } from '../../components/Tabs.js';
import { startReportMonitor } from '../../lib/monitor.js';

const MODES = ['taps', 'repeat', 'reports'] as const;
type Mode = (typeof MODES)[number];
const MIN_SAMPLES = 10;
/** Gaps drawn in the live strip. */
const STRIP = 60;

/** The numbers most people want, large, with the last gaps drawn as they arrive. */
function Live({ stamps, stats }: { stamps: number[]; stats: CadenceStats | null }) {
  const t = useT();
  const recent = stamps.slice(-STRIP - 1);
  const gaps = recent.slice(1).map((at, i) => at - recent[i]!);
  const top = Math.max(...gaps, 1);
  return (
    <>
      <div className="gap-strip" aria-hidden="true">
        {gaps.map((g, i) => (
          <i
            key={stamps.length - gaps.length + i}
            style={{ height: `${Math.max(3, (g / top) * 100)}%` }}
          />
        ))}
      </div>
      {stats ? (
        <dl className="run-stats">
          <div>
            <dt>{t('latency.typical')}</dt>
            <dd>{stats.medianMs.toFixed(1)} ms</dd>
          </div>
          <div>
            <dt>{t('latency.steady')}</dt>
            <dd>± {stats.jitterMs.toFixed(1)} ms</dd>
          </div>
          <div>
            <dt>{t('latency.measuredRate')}</dt>
            <dd>
              {Number.isFinite(stats.measuredRateHz)
                ? `${stats.measuredRateHz.toFixed(0)} /s`
                : '—'}
            </dd>
          </div>
        </dl>
      ) : (
        <p role="status">{t('latency.progress', { n: stamps.length, total: MIN_SAMPLES })}</p>
      )}
    </>
  );
}

function AllNumbers({ s }: { s: CadenceStats }) {
  const t = useT();
  const ms = (v: number) => `${v.toFixed(2)} ms`;
  return (
    <KV
      rows={[
        [t('latency.samples'), String(s.samples)],
        [t('latency.mean'), ms(s.meanMs)],
        [t('latency.median'), ms(s.medianMs)],
        ['p95', ms(s.p95Ms)],
        ['p99', ms(s.p99Ms)],
        [t('latency.min'), ms(s.minMs)],
        [t('latency.max'), ms(s.maxMs)],
        [t('latency.jitter'), ms(s.jitterMs)],
      ]}
    />
  );
}

/**
 * Measures, never infers. The declared USB interval comes from the device's descriptors; the
 * measured cadence comes from events this browser actually received.
 */
export default function LatencyLab() {
  const t = useT();
  const { device } = useKeyboard();
  const [mode, setMode] = useState<Mode>('taps');
  const [running, setRunning] = useState(false);
  const [stamps, setStamps] = useState<number[]>([]);
  const stop = useRef<(() => void) | null>(null);
  const [reportsAvailable, setReportsAvailable] = useState<number | null>(null);

  useEffect(() => {
    if (!running) return;
    setStamps([]);
    if (mode === 'reports') {
      if (!device || device.demo) return setRunning(false);
      let alive = true;
      void startReportMonitor(
        device.group.identity,
        (r) => alive && setStamps((s) => [...s.slice(-4999), r.at]),
      ).then((m) => {
        setReportsAvailable(m.collections);
        stop.current = m.stop;
      });
      return () => {
        alive = false;
        stop.current?.();
      };
    }
    const on = (e: KeyboardEvent) => {
      if (mode === 'taps' && e.repeat) return;
      if (mode === 'repeat' && !e.repeat) return;
      e.preventDefault();
      setStamps((s) => [...s.slice(-4999), e.timeStamp]);
    };
    const halt = () => setRunning(false);
    addEventListener('keydown', on, true);
    addEventListener('blur', halt);
    return () => {
      removeEventListener('keydown', on, true);
      removeEventListener('blur', halt);
    };
  }, [running, mode, device]);

  const stats = stamps.length >= MIN_SAMPLES ? cadenceStats(stamps) : null;
  const declared = device?.caps.pollingRate;
  const realDevice = !!device && !device.demo;

  return (
    <div className="page">
      <PageHeader title={t('nav.latency')} lead={t('latency.lead')} />
      <Card>
        <Tabs
          label={t('nav.latency')}
          tabs={MODES.map((m) => [m, t(`latency.mode.${m}`)] as const)}
          value={mode}
          onChange={(m) => {
            setRunning(false);
            setStamps([]);
            setMode(m);
          }}
        />
        <div role="tabpanel" id={`panel-${mode}`} aria-labelledby={`tab-${mode}`}>
          <p>{t(`latency.mode.${mode}.help`)}</p>
          {mode === 'reports' && !realDevice && (
            <p className="callout info small">{t('latency.reportsNeedDevice')}</p>
          )}
          {mode === 'reports' && reportsAvailable === 0 && (
            <p className="callout info small">{t('latency.noVendorInput')}</p>
          )}
          <button
            type="button"
            className={`btn ${running ? 'danger' : 'primary'}`}
            aria-pressed={running}
            disabled={mode === 'reports' && !realDevice}
            onClick={() => setRunning(!running)}
          >
            {running ? t('latency.stop') : t('latency.start')}
          </button>
          {(running || stamps.length > 0) && <Live stamps={stamps} stats={stats} />}
          {stats && (
            <>
              <p className="small muted">{t(`latency.caveat.${mode}`)}</p>
              <details className="disclosure">
                <summary>{t('latency.all')}</summary>
                <AllNumbers s={stats} />
              </details>
            </>
          )}
        </div>
      </Card>
      <details className="disclosure">
        <summary>{t('latency.declared')}</summary>
        <p>
          {declared && declared.status !== 'UNKNOWN'
            ? declared.value
            : t('latency.declaredUnknown')}
        </p>
        <p className="small muted">{t('latency.declaredNote')}</p>
        <p>
          {declared?.write ? (
            <a href="#/settings-device">{t('latency.canChange')}</a>
          ) : (
            t('latency.notConfigurable')
          )}
        </p>
      </details>
    </div>
  );
}
