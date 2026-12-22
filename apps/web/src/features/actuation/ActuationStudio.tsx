import { useEditorRead } from '../shared/useEditorRead.js';
import { useEffect, useState } from 'react';
import type { KeyboardLayout, Transaction } from '@openkey/core';
import type { hmk, via } from '@openkey/protocols';
import { useKeyboard } from '../../state/keyboard.js';
import { useNamedLayout } from '../../state/useNamedLayout.js';
import { useT } from '../../i18n/i18n.js';
import { Card, Field, FileButton, PageHeader, SourceNote, Toggle } from '../../components/ui.js';
import { KeyboardView } from '../../components/KeyboardView.js';
import { ChangeBar, useChangeTracking } from '../../components/ChangeBar.js';
import { WriteGateNote } from '../shared/WriteGateNote.js';

type Actuation = hmk.HmkActuation & { locked?: boolean };

interface GlobalDeadzoneConfig {
  globalTouchTravelMm: number;
  pressDeadMm: number;
  releaseDeadMm: number;
}

interface ActuationHost {
  readonly analogProfile?: number;
  readonly analogTravel?: via.ViaDriver['analogTravel'];
  getActuations(): Promise<Actuation[]>;
  setActuations(changes: Record<number, Actuation>): Promise<void>;
  getLayout(): KeyboardLayout;
  getGlobalDb?: () => Promise<GlobalDeadzoneConfig>;
  setGlobalDb?: (db: GlobalDeadzoneConfig) => Promise<void>;
  setSocdPair?: (
    keyA: number,
    keyB: number,
    mode: 'last-input' | 'key-b' | 'key-a' | 'neutral',
  ) => Promise<void>;
  setSwitchAxis?: (keyIds: readonly number[], axisId: number) => Promise<void>;
}

interface SwitchProfile {
  id: string;
  axisId: number;
  name: string;
  maxMm: number;
}

const SWITCH_PROFILES: readonly SwitchProfile[] = [
  { id: 'standard', axisId: 0, name: 'Standard Magnetic (4.0 mm)', maxMm: 4.0 },
  { id: 'rk-magnetic', axisId: 1, name: 'RK / SparkLink Magnetic (3.5 mm)', maxMm: 3.5 },
  { id: 'jade', axisId: 2, name: 'Gateron Magnetic Jade / Pro (3.5 mm)', maxMm: 3.5 },
  { id: 'lekker', axisId: 3, name: 'Lekker / Gateron Amber (4.0 mm)', maxMm: 4.0 },
  { id: 'low-profile', axisId: 4, name: 'Low-Profile HE (3.3 mm)', maxMm: 3.3 },
];

/** 0–255 of the key travel as a percentage and millimetres for the selected switch travel. */
const pct = (v: number) => Math.round((v / 255) * 100);
const mmFor = (v: number, maxMm: number) => ((v / 255) * maxMm).toFixed(2);
const same = (a?: Actuation, b?: Actuation) => JSON.stringify(a) === JSON.stringify(b);
const isStep = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255;
const isActuation = (a: Actuation) =>
  isStep(a.actuationPoint) &&
  isStep(a.rtDown) &&
  isStep(a.rtUp) &&
  typeof a.continuous === 'boolean';

// Hex colours let KeyboardView choose contrasting text on both light and dark keys.
const DEPTH_COLORS = [
  '#e3eeec',
  '#c8dedc',
  '#a9cbc9',
  '#88b7b6',
  '#66a1a2',
  '#458a8d',
  '#277378',
  '#125e65',
  '#0a4a51',
  '#07363c',
];
const WASD_LABELS = new Set(['W', 'A', 'S', 'D', 'w', 'a', 's', 'd']);

const ACTUATION_PRESETS: readonly {
  id: string;
  labelKey: 'act.preset.fps' | 'act.preset.balanced' | 'act.preset.typing';
  patch: Actuation;
}[] = [
  {
    id: 'fps',
    labelKey: 'act.preset.fps',
    patch: { actuationPoint: 26, rtDown: 10, rtUp: 10, continuous: true },
  },
  {
    id: 'balanced',
    labelKey: 'act.preset.balanced',
    patch: { actuationPoint: 96, rtDown: 19, rtUp: 19, continuous: false },
  },
  {
    id: 'typing',
    labelKey: 'act.preset.typing',
    patch: { actuationPoint: 140, rtDown: 0, rtUp: 0, continuous: false },
  },
];

/**
 * Hall-effect keys: actuation distance, Rapid Trigger, Continuous RT, switch profiles, global
 * top/bottom deadzones, SOCD / Snap Tap pairs (where hardware supports them), live sensitivity
 * testing, JSON backup/restore, and a safe calibration guide.
 */
export default function ActuationStudio() {
  const t = useT();
  const { device, apply, gate, notify } = useKeyboard();
  const host = device?.driver as unknown as ActuationHost | undefined;
  const layout = useNamedLayout();
  const [applied, setApplied] = useState<Actuation[] | null>(null);
  const [values, setValues] = useState<Actuation[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [switchProfileId, setSwitchProfileId] = useState('standard');
  const [globalDb, setGlobalDb] = useState<GlobalDeadzoneConfig | null>(null);
  const [socdPair, setSocdPair] = useState<'ad' | 'ws'>('ad');
  const [socdMode, setSocdMode] = useState<'last-input' | 'neutral' | 'key-a' | 'key-b'>(
    'last-input',
  );
  const [testerActive, setTesterActive] = useState(false);
  const [lastTap, setLastTap] = useState<{ key: string; holdMs: number; downAt: number } | null>(
    null,
  );

  const profile = SWITCH_PROFILES.find((p) => p.id === switchProfileId) ?? SWITCH_PROFILES[0]!;
  const he = host?.analogTravel;
  const toStep = (v: number) => he?.toStep(v) ?? v;
  const fromStep = (n: number) => he?.fromStep(n) ?? n;
  const mm = (v: number) => (he ? (toStep(v) / 10).toFixed(1) : mmFor(v, profile.maxMm));

  const pending = useEditorRead(
    t('act.read'),
    () => host!.getActuations(),
    (v) => {
      setApplied(v);
      setValues(v);
    },
    !host?.getActuations || !!applied,
  );
  useEffect(() => {
    if (!host) return;
    if (host.getGlobalDb) {
      void host
        .getGlobalDb()
        .then((db) => setGlobalDb(db))
        .catch(() => undefined);
    }
  }, [host]);

  // Live sensitivity / tap-duration tester (100% local, zero network).
  useEffect(() => {
    if (!testerActive) return;
    const downTimes = new Map<string, number>();
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      downTimes.set(e.code, performance.now());
    };
    const onUp = (e: KeyboardEvent) => {
      const start = downTimes.get(e.code);
      if (start === undefined) return;
      downTimes.delete(e.code);
      setLastTap({
        key: e.key === ' ' ? 'Space' : e.key.toUpperCase(),
        holdMs: Math.max(1, Math.round(performance.now() - start)),
        downAt: Date.now(),
      });
    };
    addEventListener('keydown', onDown);
    addEventListener('keyup', onUp);
    return () => {
      removeEventListener('keydown', onDown);
      removeEventListener('keyup', onUp);
    };
  }, [testerActive]);

  const changed = values && applied ? values.filter((v, i) => !same(v, applied[i])).length : 0;
  const track = useChangeTracking('actuation', ['actuation', 'rapidTrigger'], changed);
  if (!device || !host?.getActuations) return null;
  if (!values || !applied || !layout) return pending;
  const picked = [...selected];
  const first = values[picked[0] ?? -1];

  const update = (patch: Partial<Actuation>) =>
    setValues(
      values.map((v, i) => {
        if (!selected.has(i) || v.locked) return v;
        const next = { ...v, ...patch };
        if (he) {
          next.continuous = false;
          for (const key of ['actuationPoint', 'rtDown', 'rtUp'] as const)
            next[key] = fromStep(toStep(next[key]));
        }
        return next;
      }),
    );

  const write = async () => {
    const tx: Transaction<Actuation[]> = {
      label: t('act.apply'),
      acknowledged: true,
      apply: (next) =>
        host.setActuations(
          Object.fromEntries(
            next
              .map((v, i) => [i, v])
              .filter(([i]) => !same(next[i as number], applied[i as number])),
          ),
        ),
      readbackFromDevice: () => host.getActuations(),
    };
    const r = await apply('actuation', tx, applied, values);
    track.record(r);
    if (r && (r.outcome === 'VERIFIED' || r.outcome === 'SENT_UNVERIFIED')) setApplied(values);
  };

  const exportProfile = () => {
    const payload = JSON.stringify(
      {
        schema: 'openkey-actuation-v1',
        ...(he ? { model: device.info.profileId, analogProfile: host.analogProfile } : {}),
        switchProfile: profile.id,
        globalDeadzone: globalDb,
        actuations: values,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `openkey-actuation-${device.info.model.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'profile'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importProfile = (file: File) => {
    void file.text().then((txt) => {
      try {
        const parsed = JSON.parse(txt) as {
          schema?: string;
          model?: string;
          analogProfile?: number;
          actuations?: Actuation[];
          globalDeadzone?: GlobalDeadzoneConfig | null;
          switchProfile?: string;
        };
        if (!Array.isArray(parsed.actuations) || parsed.actuations.length !== values.length) {
          notify({
            kind: 'error',
            title: t('act.import.other'),
          });
          return;
        }
        if (he || parsed.analogProfile !== undefined) {
          if (
            parsed.schema !== 'openkey-actuation-v1' ||
            !he ||
            parsed.model !== device.info.profileId ||
            parsed.analogProfile !== host.analogProfile
          )
            throw new Error('Profile mismatch');
        }
        const deadzone = parsed.globalDeadzone;
        if (deadzone && ![deadzone.pressDeadMm, deadzone.releaseDeadMm].every(Number.isFinite))
          throw new Error('Invalid deadzones');
        // Built on the keyboard's own entries, so a file with another key order is not a change.
        setValues(
          parsed.actuations.map((a, i) => {
            const now = applied[i]!;
            if (now.locked) return now;
            if (!isActuation(a) || (he && !he.valid(a))) throw new Error('Invalid settings');
            return {
              ...now,
              actuationPoint: a.actuationPoint,
              rtDown: a.rtDown,
              rtUp: a.rtUp,
              continuous: !he && a.continuous,
            };
          }),
        );
        if (!he && parsed.switchProfile) setSwitchProfileId(parsed.switchProfile);
        if (deadzone && globalDb) setGlobalDb(deadzone);
        notify({
          kind: 'ok',
          title: t('act.import.done'),
        });
      } catch {
        notify({ kind: 'error', title: t('act.import.failed') });
      }
    });
  };

  return (
    <div className="page actuation-studio">
      <PageHeader title={t('nav.actuation')} lead={t('act.lead')} />
      <div className="row wrap between">
        <SourceNote source="device" />
        <WriteGateNote gate={gate('actuation')} />
      </div>
      <Card
        title={t('act.keys')}
        actions={
          <div className="row wrap">
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const slots = layout.keys
                  .filter(
                    (k) =>
                      k.slot >= 0 && !values[k.slot]?.locked && WASD_LABELS.has(k.label.trim()),
                  )
                  .map((k) => k.slot);
                if (slots.length) setSelected(new Set(slots));
              }}
            >
              {t('act.wasd')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() =>
                setSelected(
                  new Set(
                    layout.keys
                      .filter((k) => k.slot >= 0 && !values[k.slot]?.locked)
                      .map((k) => k.slot),
                  ),
                )
              }
            >
              {t('act.all')}
            </button>
            <button
              type="button"
              className="btn ghost small"
              onClick={() => setSelected(new Set())}
            >
              {t('act.none')}
            </button>
            <button type="button" className="btn ghost small" onClick={exportProfile}>
              {t('act.export')}
            </button>
            <FileButton
              label={t('act.import')}
              accept="application/json"
              onFile={importProfile}
              variant="ghost"
              small
            />
          </div>
        }
      >
        {he ? (
          <p className="small">
            {t('act.keychron', { model: device.info.model, n: host.analogProfile! })}
          </p>
        ) : (
          <div className="form-grid">
            <Field label={t('act.switch')}>
              <select value={switchProfileId} onChange={(e) => setSwitchProfileId(e.target.value)}>
                {SWITCH_PROFILES.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <KeyboardView
          layout={layout}
          label={t('act.keys')}
          selected={selected}
          highlight={(k) => !same(values[k.slot], applied[k.slot])}
          locked={(k) => !!values[k.slot]?.locked}
          shortLegend={(k) => {
            const v = values[k.slot];
            if (!v || v.locked) return undefined;
            return `${mm(v.actuationPoint)}${v.rtDown ? ' RT' : ''}`;
          }}
          legend={(k) => {
            const v = values[k.slot];
            if (v?.locked) return t('act.locked');
            return v ? `${mm(v.actuationPoint)}mm${v.rtDown ? ' RT' : ''}` : undefined;
          }}
          fill={(k) => {
            const v = values[k.slot];
            // Shallow (light) to deep (dark) actuation, as a quick visual map.
            return v && !v.locked
              ? DEPTH_COLORS[Math.round((v.actuationPoint / 255) * (DEPTH_COLORS.length - 1))]
              : undefined;
          }}
          onKey={(k) =>
            setSelected((s) => {
              if (values[k.slot]?.locked) return s;
              const n = new Set(s);
              if (!n.delete(k.slot)) n.add(k.slot);
              return n;
            })
          }
          scrollHint={t('kb.scrollHint')}
        />
        <p className="small muted">{t('act.pickHint', { n: selected.size })}</p>
      </Card>
      {first && (
        <Card title={t('act.settings', { n: selected.size })}>
          <div className="row wrap act-presets" role="group" aria-label={t('act.presets')}>
            <span className="small muted">{t('act.presets')}</span>
            {ACTUATION_PRESETS.map((p) => (
              <button key={p.id} type="button" className="chip" onClick={() => update(p.patch)}>
                {t(p.labelKey, { mm: mm(p.patch.actuationPoint) })}
              </button>
            ))}
          </div>
          <div className="form-grid">
            <Field
              label={`${t('act.point', { v: pct(first.actuationPoint) })} · ${mm(first.actuationPoint)} mm`}
              hint={t('act.pointHint')}
            >
              <input
                type="range"
                min={he?.min ?? 1}
                max={he?.max ?? 255}
                value={toStep(first.actuationPoint)}
                onChange={(e) => update({ actuationPoint: fromStep(Number(e.target.value)) })}
              />
            </Field>
          </div>
          <Toggle
            label={t('act.rt')}
            hint={t('act.rtHint')}
            checked={first.rtDown > 0}
            onChange={(on) =>
              update(
                on
                  ? { rtDown: first.rtDown || 13, rtUp: first.rtUp || 13 }
                  : { rtDown: 0, rtUp: 0 },
              )
            }
          />
          {first.rtDown > 0 && (
            <div className="form-grid">
              <Field
                label={`${t('act.rtDown', { v: pct(first.rtDown) })} · ${mm(first.rtDown)} mm`}
              >
                <input
                  type="range"
                  min={1}
                  max={he ? 39 : 128}
                  value={toStep(first.rtDown)}
                  onChange={(e) => update({ rtDown: fromStep(Number(e.target.value)) })}
                />
              </Field>
              <Field
                label={t('act.rtUp', {
                  v: first.rtUp ? `${pct(first.rtUp)}% (${mm(first.rtUp)} mm)` : t('act.same'),
                })}
              >
                <input
                  type="range"
                  min={he ? 1 : 0}
                  max={he ? 39 : 128}
                  value={toStep(first.rtUp)}
                  onChange={(e) => update({ rtUp: fromStep(Number(e.target.value)) })}
                />
              </Field>
              {!he && (
                <Toggle
                  label={t('act.continuous')}
                  hint={t('act.continuousHint')}
                  checked={first.continuous}
                  onChange={(on) => update({ continuous: on })}
                />
              )}
            </div>
          )}
        </Card>
      )}
      {globalDb && host.setGlobalDb && (
        <Card title={t('act.dead')}>
          <p className="small muted">{t('act.dead.text')}</p>
          <div className="form-grid">
            <Field label={t('act.dead.top', { v: globalDb.pressDeadMm.toFixed(2) })}>
              <input
                type="range"
                min={5}
                max={100}
                value={Math.round(globalDb.pressDeadMm * 100)}
                onChange={(e) =>
                  setGlobalDb({ ...globalDb, pressDeadMm: Number(e.target.value) / 100 })
                }
              />
            </Field>
            <Field label={t('act.dead.bottom', { v: globalDb.releaseDeadMm.toFixed(2) })}>
              <input
                type="range"
                min={5}
                max={100}
                value={Math.round(globalDb.releaseDeadMm * 100)}
                onChange={(e) =>
                  setGlobalDb({ ...globalDb, releaseDeadMm: Number(e.target.value) / 100 })
                }
              />
            </Field>
          </div>
          <button
            type="button"
            className="btn small"
            onClick={() =>
              void apply(
                'actuation',
                {
                  label: t('act.dead.apply'),
                  acknowledged: true,
                  apply: (next: GlobalDeadzoneConfig) => host.setGlobalDb!(next),
                  readbackFromDevice: host.getGlobalDb,
                },
                undefined,
                globalDb,
              )
            }
          >
            {t('act.dead.apply')}
          </button>
        </Card>
      )}
      {host.setSocdPair && (
        <Card title={t('act.socd')}>
          <p className="small muted">{t('act.socd.text')}</p>
          <div className="form-grid">
            <Field label={t('act.socd.pair')}>
              <select value={socdPair} onChange={(e) => setSocdPair(e.target.value as 'ad' | 'ws')}>
                <option value="ad">{t('act.socd.ad')}</option>
                <option value="ws">{t('act.socd.ws')}</option>
              </select>
            </Field>
            <Field label={t('act.socd.mode')}>
              <select
                value={socdMode}
                onChange={(e) =>
                  setSocdMode(e.target.value as 'last-input' | 'neutral' | 'key-a' | 'key-b')
                }
              >
                <option value="last-input">{t('act.socd.last')}</option>
                <option value="neutral">{t('act.socd.neutral')}</option>
                <option value="key-a">{t('act.socd.first')}</option>
                <option value="key-b">{t('act.socd.second')}</option>
              </select>
            </Field>
          </div>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              // Standard HID usages: A=0x04, D=0x07, W=0x1A, S=0x16
              const [kA, kB] = socdPair === 'ad' ? [0x04, 0x07] : [0x1a, 0x16];
              void apply(
                'actuation',
                {
                  label: t('act.socd.apply'),
                  acknowledged: true,
                  apply: () => host.setSocdPair!(kA, kB, socdMode),
                },
                undefined,
                { kA, kB, socdMode },
              );
            }}
          >
            {t('act.socd.apply')}
          </button>
        </Card>
      )}
      <Card
        title={t('act.tap')}
        actions={
          <button type="button" className="btn small" onClick={() => setTesterActive((v) => !v)}>
            {t(testerActive ? 'act.tap.stop' : 'act.tap.start')}
          </button>
        }
      >
        <p className="small muted">
          {testerActive
            ? lastTap
              ? t('act.tap.last', { key: lastTap.key, ms: lastTap.holdMs })
              : t('act.tap.wait')
            : t('act.tap.text')}
        </p>
      </Card>
      {!he && (
        <Card title={t('act.safe')}>
          <ol className="steps small">
            <li>{t('act.safe.backup')}</li>
            <li>{t('act.safe.swap')}</li>
            <li>{t('act.safe.replug')}</li>
          </ol>
          <p className="small muted">{t('act.safe.never')}</p>
        </Card>
      )}
      <ChangeBar
        status={track.status}
        count={changed}
        verifies
        canApply={gate('actuation').decision.kind !== 'blocked'}
        busy={track.busy}
        onDiscard={() => {
          setValues(applied);
          track.discarded();
        }}
        onApply={() => void write()}
        applyLabel={t('common.apply')}
      />
    </div>
  );
}
