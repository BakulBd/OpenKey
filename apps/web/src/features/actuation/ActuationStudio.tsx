import { useEditorRead } from '../shared/useEditorRead.js';
import { useEffect, useRef, useState } from 'react';
import { SafetyLevel, travelScale } from '@openkey/core';
import type { KeyTravel, KeyboardLayout, PhysicalKey, Transaction } from '@openkey/core';
import type { hmk, via } from '@openkey/protocols';
import { useKeyboard } from '../../state/keyboard.js';
import { useNamedLayout } from '../../state/useNamedLayout.js';
import { useT } from '../../i18n/i18n.js';
import { Card, Field, FileButton, PageHeader, SourceNote, Toggle } from '../../components/ui.js';
import { KeyboardView } from '../../components/KeyboardView.js';
import { ChangeBar, useChangeTracking } from '../../components/ChangeBar.js';
import { WriteGateNote } from '../shared/WriteGateNote.js';
import { KeyPairs, hasKeyPairs } from '../shared/KeyPairs.js';
import { PressDemo } from './PressDemo.js';
import {
  checkProfile,
  deadzonesChanged,
  deadzoneTransaction,
  profileTarget,
  readLatest,
} from './profile.js';
import type { GlobalDeadzoneConfig } from './profile.js';

type Actuation = hmk.HmkActuation & { locked?: boolean };

interface ActuationHost {
  readonly analogProfile?: number;
  readonly analogTravel?: via.ViaDriver['analogTravel'];
  getActuations(): Promise<Actuation[]>;
  setActuations(changes: Record<number, Actuation>): Promise<void>;
  getLayout(): KeyboardLayout;
  /** What the switches accept, when the keyboard says so. */
  readonly travelMm?: KeyTravel;
  /** Rapid Trigger can stay on until the key is fully released. */
  readonly continuousRt?: boolean;
  /** Rapid Trigger cannot be switched on or off here, only its distances change. */
  readonly rtFixed?: boolean;
  /** Rapid Trigger has one distance for both directions. */
  readonly sameRt?: boolean;
  readonly deadZoneRangeMm?: { min: number; max: number };
  getGlobalDb?: () => Promise<GlobalDeadzoneConfig>;
  setGlobalDb?: (db: GlobalDeadzoneConfig) => Promise<void>;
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

const isStep = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255;

/** The slider's units: Keychron's tenths, the keyboard's own steps, or the bare 0–255 scale. */
function distanceScale(host: ActuationHost | undefined, switchMm: number) {
  const he = host?.analogTravel;
  if (he)
    return {
      min: he.min,
      max: he.max,
      rtMin: 1,
      rtMax: 39,
      /** The keyboard names its own distances, so there is no switch type to choose. */
      exact: true,
      toStep: he.toStep,
      fromStep: he.fromStep,
      valid: isStep,
      mm: (v: number) => (he.toStep(v) / 10).toFixed(1),
    };
  if (host?.travelMm) {
    const { mm, ...scale } = travelScale(host.travelMm);
    const digits = host.travelMm.step < 0.1 ? 2 : 1;
    return { ...scale, exact: true, mm: (v: number) => mm(scale.toStep(v)).toFixed(digits) };
  }
  const plain = (v: number) => v;
  return {
    min: 1,
    max: 255,
    rtMin: 1,
    rtMax: 128,
    exact: false,
    toStep: plain,
    fromStep: plain,
    valid: isStep,
    mm: (v: number) => mmFor(v, switchMm),
  };
}

/** Travel of Keychron's magnetic switches, whose settings stop a little earlier. */
const TRAVEL_MM = 4;

const same = (a?: Actuation, b?: Actuation) => JSON.stringify(a) === JSON.stringify(b);
const isActuation = (a: Actuation, valid: (v: unknown) => boolean) =>
  [a.actuationPoint, a.rtDown, a.rtUp].every(valid) && typeof a.continuous === 'boolean';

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
  const { device, apply, gate, notify, read } = useKeyboard();
  const host = device?.driver as unknown as ActuationHost | undefined;
  const layout = useNamedLayout();
  const [applied, setApplied] = useState<Actuation[] | null>(null);
  const [values, setValues] = useState<Actuation[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [switchProfileId, setSwitchProfileId] = useState('standard');
  const [globalDb, setGlobalDb] = useState<GlobalDeadzoneConfig | null>(null);
  const [savedDb, setSavedDb] = useState<GlobalDeadzoneConfig | null>(null);
  const [dbFailed, setDbFailed] = useState(false);
  const importId = useRef(0);
  const [testerActive, setTesterActive] = useState(false);
  const [lastTap, setLastTap] = useState<{ key: string; holdMs: number; downAt: number } | null>(
    null,
  );

  const profile = SWITCH_PROFILES.find((p) => p.id === switchProfileId) ?? SWITCH_PROFILES[0]!;
  const he = host?.analogTravel;
  const scale = distanceScale(host, profile.maxMm);
  const { toStep, fromStep, mm } = scale;
  const snap = (v: number) => fromStep(Math.max(scale.min, Math.min(scale.max, toStep(v))));
  /** 0 means Rapid Trigger is off. */
  const rtSnap = (v: number) =>
    v && fromStep(Math.max(scale.rtMin, Math.min(scale.rtMax, toStep(v))));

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
    setSavedDb(null);
    setGlobalDb(null);
    setDbFailed(false);
    // Some keyboards of a family have no deadzone setting; their range says so.
    if (!host?.getGlobalDb || ('deadZoneRangeMm' in host && !host.deadZoneRangeMm)) return;
    let active = true;
    void host
      .getGlobalDb()
      .then((db) => {
        if (!active) return;
        setSavedDb(db);
        setGlobalDb(db);
      })
      .catch(() => {
        if (active) setDbFailed(true);
      });
    return () => {
      active = false;
    };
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

  const deadZone = host?.deadZoneRangeMm ?? { min: 0.05, max: 1 };
  const changed = values && applied ? values.filter((v, i) => !same(v, applied[i])).length : 0;
  const dbChanged = !!globalDb && !!savedDb && deadzonesChanged(globalDb, savedDb);
  const count = changed + Number(dbChanged);
  const track = useChangeTracking('actuation', ['actuation', 'rapidTrigger'], count);
  if (!device || !host?.getActuations) return null;
  if (!values || !applied || !layout) return pending;
  const picked = [...selected];
  const first = values[picked[0] ?? -1];
  const editable = layout.keys.filter(
    (k) => k.slot >= 0 && values[k.slot] && !values[k.slot]!.locked,
  );
  const wasd = editable.filter((k) => WASD_LABELS.has(k.label.trim())).map((k) => k.slot);
  /** Before a key is chosen, the drawing still shows what the settings do, on one of the keys. */
  const sample = editable.find((k) => wasd.includes(k.slot)) ?? editable[0];
  const demo = (key: PhysicalKey, v: Actuation) => (
    <PressDemo
      point={Number(mm(v.actuationPoint))}
      down={v.rtDown ? Number(mm(v.rtDown)) : 0}
      up={v.rtUp ? Number(mm(v.rtUp)) : 0}
      continuous={!!host.continuousRt && v.continuous}
      letter={key.label}
      // The drawing spans the physical switch: `max` is the real travel, while `full` only names
      // what code 255 encodes (SparkLink keeps 4.0 even on 3.5 mm boards).
      travel={he ? TRAVEL_MM : (host.travelMm?.max ?? profile.maxMm)}
    />
  );

  const update = (patch: Partial<Actuation>) =>
    setValues(
      values.map((v, i) => {
        if (!selected.has(i) || v.locked) return v;
        const next = { ...v, ...patch };
        if (host.rtFixed && !patch.rtDown && !patch.rtUp)
          Object.assign(next, { rtDown: v.rtDown, rtUp: v.rtUp });
        if (host.sameRt) next.rtUp = next.rtDown;
        if (!host.continuousRt) next.continuous = false;
        if (!scale.exact) return next;
        // Only what the keyboard can store: whole steps, and both Rapid Trigger distances or none.
        for (const key of ['actuationPoint', 'rtDown', 'rtUp'] as const)
          if (patch[key] !== undefined)
            next[key] = key === 'actuationPoint' ? snap(next[key]) : rtSnap(next[key]);
        if (next.rtDown && !next.rtUp) next.rtUp = next.rtDown;
        return next;
      }),
    );

  const { actuation: pointCaps, rapidTrigger: rtCaps } = device.caps;
  const rtRemembered = rtCaps.read === 'mirror';
  // A value OpenKey only remembers would always match itself: that is not a check.
  const remembered =
    pointCaps.read === 'mirror' ||
    (rtRemembered &&
      values.some((v, i) => v.rtDown !== applied[i]?.rtDown || v.rtUp !== applied[i]?.rtUp));
  const temporary = pointCaps.safety === SafetyLevel.SAFE_VOLATILE;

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
      ...(remembered ? {} : { readbackFromDevice: () => host.getActuations() }),
    };
    const r = await apply('actuation', tx, applied, values);
    track.record(r);
    const done = r?.outcome === 'VERIFIED' || r?.outcome === 'SENT_UNVERIFIED';
    if (done) setApplied(values);
    return done;
  };

  const policy = gate('actuation').decision;
  const writeDb = async () => {
    if (!globalDb || !host.getGlobalDb || !host.setGlobalDb) return;
    const result = await apply(
      'actuation',
      deadzoneTransaction(
        t('act.dead.apply'),
        () => host.getGlobalDb!(),
        (next) => host.setGlobalDb!(next),
      ),
      undefined,
      { ...globalDb },
    );
    track.record(result);
    if (result?.outcome === 'VERIFIED') setSavedDb(globalDb);
  };

  const writeAll = async () => {
    if (changed && !(await write())) return;
    if (dbChanged) await writeDb();
  };

  /** A pair gives its second key the first one's distances: read them again, and keep other edits. */
  const reload = async () => {
    const fresh = await read(t('act.read'), () => host.getActuations());
    if (!fresh) return;
    setApplied(fresh);
    setValues((v) => fresh.map((f, i) => (v?.[i] && !same(v[i], applied[i]) ? v[i] : f)));
  };

  const target = profileTarget(device.info, host.analogProfile);
  const exportProfile = () => {
    const payload = JSON.stringify(
      {
        ...target,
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
    void readLatest(
      file,
      importId,
      (txt) => {
        const parsed = JSON.parse(txt) as {
          schema?: string;
          model?: string;
          keyboard?: string;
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
        // Both protocols store deadzones below the slider minimum.
        const { protocolId } = device.driver;
        const bounds =
          host.deadZoneRangeMm ??
          (protocolId === 'sparklink'
            ? { min: 0, max: 1 }
            : protocolId === 'wuque'
              ? { min: 0, max: host.travelMm?.full ?? 1 }
              : deadZone);
        checkProfile(parsed, target, bounds);
        const deadzone = parsed.globalDeadzone;
        if (deadzone && (!globalDb || !savedDb || !host.setGlobalDb)) {
          const waiting = !dbFailed && host.getGlobalDb && host.setGlobalDb;
          notify({
            kind: 'error',
            title: t(waiting ? 'act.dead.pending' : 'act.dead.failed'),
          });
          return;
        }
        const slots = new Set(layout.keys.map((k) => k.slot));
        // Built on the keyboard's own entries, so a file with another key order is not a change.
        setValues(
          parsed.actuations.map((a, i) => {
            const now = applied[i]!;
            if (!slots.has(i) || now.locked) return now;
            if (!isActuation(a, scale.valid) || (he && !he.valid(a)))
              throw new Error('Invalid settings');
            const own = scale.exact && !he;
            return {
              ...now,
              actuationPoint: own ? snap(a.actuationPoint) : a.actuationPoint,
              rtDown: own ? rtSnap(a.rtDown) : a.rtDown,
              rtUp: own ? rtSnap(a.rtUp || a.rtDown) : a.rtUp,
              continuous: !!host.continuousRt && a.continuous,
            };
          }),
        );
        if (!scale.exact && parsed.switchProfile) setSwitchProfileId(parsed.switchProfile);
        if (deadzone && globalDb)
          setGlobalDb({
            ...globalDb,
            pressDeadMm: deadzone.pressDeadMm,
            releaseDeadMm: deadzone.releaseDeadMm,
          });
        notify({
          kind: 'ok',
          title: t('act.import.done'),
        });
      },
      () => notify({ kind: 'error', title: t('act.import.failed') }),
    );
  };

  return (
    <div className="page actuation-studio">
      <PageHeader title={t('nav.actuation')} lead={t('act.lead')} />
      <div className="row wrap between">
        <SourceNote source={pointCaps.read === 'mirror' ? 'mirror' : 'device'} />
        <WriteGateNote gate={gate('actuation')} />
      </div>
      {temporary && <p className="callout muted-callout small">{t('act.volatile')}</p>}
      {dbFailed && <p role="alert">{t('act.dead.failed')}</p>}
      <Card
        title={t('act.keys')}
        actions={
          <div className="row wrap">
            {wasd.length > 0 && (
              <button
                type="button"
                className="btn small"
                onClick={() => setSelected(new Set(wasd))}
              >
                {t('act.wasd')}
              </button>
            )}
            <button
              type="button"
              className="btn small"
              onClick={() => setSelected(new Set(editable.map((k) => k.slot)))}
            >
              {t('act.all')}
            </button>
            <button
              type="button"
              className="btn ghost small"
              disabled={!selected.size}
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
        ) : scale.exact ? null : (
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
          saved={track.saved}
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
      {!first && sample && (
        <Card title={t('act.pick', { key: sample.label })}>
          {demo(sample, values[sample.slot]!)}
          <p>{t('act.pickText')}</p>
          <div className="row wrap">
            <button
              type="button"
              className="btn primary"
              onClick={() => setSelected(new Set(editable.map((k) => k.slot)))}
            >
              {t('act.pickAll')}
            </button>
            {wasd.length > 0 && (
              <button type="button" className="btn" onClick={() => setSelected(new Set(wasd))}>
                {t('act.pickWasd')}
              </button>
            )}
          </div>
        </Card>
      )}
      {first && (
        <Card title={t('act.settings', { n: selected.size })}>
          {demo(
            layout.keys.find((k) => k.slot === picked[0])!,
            first,
          )}
          <div className="row wrap act-presets" role="group" aria-label={t('act.presets')}>
            <span className="small muted">{t('act.presets')}</span>
            {ACTUATION_PRESETS.map((p) => (
              <button key={p.id} type="button" className="chip" onClick={() => update(p.patch)}>
                {t(p.labelKey, { mm: mm(snap(p.patch.actuationPoint)) })}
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
                min={scale.min}
                max={scale.max}
                value={toStep(first.actuationPoint)}
                onChange={(e) => update({ actuationPoint: fromStep(Number(e.target.value)) })}
              />
            </Field>
          </div>
          {!host.rtFixed && (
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
          )}
          {rtRemembered && pointCaps.read === 'device' && (
            <p className="small muted">{t('act.rtRemembered')}</p>
          )}
          {first.rtDown > 0 && (
            <div className="form-grid">
              <Field
                label={`${t('act.rtDown', { v: pct(first.rtDown) })} · ${mm(first.rtDown)} mm`}
              >
                <input
                  type="range"
                  min={scale.rtMin}
                  max={scale.rtMax}
                  value={toStep(first.rtDown)}
                  onChange={(e) => update({ rtDown: fromStep(Number(e.target.value)) })}
                />
              </Field>
              {!host.sameRt && (
                <Field
                  label={t('act.rtUp', {
                    v: first.rtUp ? `${pct(first.rtUp)}% (${mm(first.rtUp)} mm)` : t('act.same'),
                  })}
                >
                  <input
                    type="range"
                    min={scale.exact ? scale.rtMin : 0}
                    max={scale.rtMax}
                    value={toStep(first.rtUp)}
                    onChange={(e) => update({ rtUp: fromStep(Number(e.target.value)) })}
                  />
                </Field>
              )}
              {host.continuousRt && (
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
                min={deadZone.min * 100}
                max={deadZone.max * 100}
                value={Math.round(globalDb.pressDeadMm * 100)}
                onChange={(e) =>
                  setGlobalDb({ ...globalDb, pressDeadMm: Number(e.target.value) / 100 })
                }
              />
            </Field>
            <Field label={t('act.dead.bottom', { v: globalDb.releaseDeadMm.toFixed(2) })}>
              <input
                type="range"
                min={deadZone.min * 100}
                max={deadZone.max * 100}
                value={Math.round(globalDb.releaseDeadMm * 100)}
                onChange={(e) =>
                  setGlobalDb({ ...globalDb, releaseDeadMm: Number(e.target.value) / 100 })
                }
              />
            </Field>
          </div>
        </Card>
      )}
      {hasKeyPairs(device.driver) && (
        <KeyPairs feature="actuation" onChanged={() => void reload()} />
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
            {globalDb && <li>{t('act.safe.swap')}</li>}
            {!temporary && <li>{t('act.safe.replug')}</li>}
          </ol>
          <p className="small muted">{t('act.safe.never')}</p>
        </Card>
      )}
      <ChangeBar
        status={track.status}
        count={count}
        verifies={!remembered}
        canApply={policy.kind !== 'blocked'}
        blockedReason={policy.kind === 'blocked' ? policy.reason : undefined}
        busy={track.busy}
        onDiscard={() => {
          setValues(applied);
          setGlobalDb(savedDb);
          track.discarded();
        }}
        onApply={() => void writeAll()}
        applyLabel={t('common.apply')}
      />
    </div>
  );
}
