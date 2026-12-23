import type { DynamicKey, DynamicStage, KeyAction } from '@openkey/core';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/i18n.js';
import { KeySelect } from './KeySelect.js';

type Dynamic = Extract<KeyAction, { kind: 'dynamic' }>;
const round = (mm: number) => Math.round(mm * 10) / 10;

/** Down past the first and second depth, then back up past the second and first. */
const STAGES = [
  ['down', 0],
  ['down', 1],
  ['up', 2],
  ['up', 3],
] as const;

/**
 * Two depths instead of the four the keyboard stores: like the makers' own page, a key comes back up
 * at the depths it went down.
 */
const withDepths = (a: Dynamic, first: number, second: number): Dynamic => ({
  ...a,
  depths: [round(first), round(second), round(second), round(first)],
});

/** Up to four keys sent at the depths of one press; only where the switches are magnetic. */
export function DynamicKeystroke({
  value,
  onChange,
  maxMm,
  own,
}: {
  value: KeyAction;
  onChange: (a: KeyAction) => void;
  /** How far the switches travel. */
  maxMm: number;
  /** HID usage of the key itself, to start with. */
  own: number;
}) {
  const t = useT();
  const start = () => {
    const second = Math.min(3, round(maxMm - 0.1));
    onChange({
      kind: 'dynamic',
      depths: [1.6, second, second, 1.6],
      // The key as it always was, down from the first depth until it is let go again.
      keys: [{ usage: own || 0x04, stages: ['hold', 'hold', 'hold', 'none'] }],
    });
  };
  if (value.kind !== 'dynamic')
    return (
      <fieldset className="macro-bind">
        <legend>{t('keymap.dynamic')}</legend>
        <p className="small muted">{t('keymap.dynamicHint')}</p>
        <button type="button" className="btn small" onClick={start}>
          {t('keymap.dynamicStart')}
        </button>
      </fieldset>
    );

  const [first, second] = value.depths;
  const setKey = (i: number, key: DynamicKey) =>
    onChange({ ...value, keys: value.keys.map((k, n) => (n === i ? key : k)) });
  const setStage = (i: number, at: number, stage: DynamicStage) => {
    const key = value.keys[i]!;
    const stages = key.stages.map((s, n) => (n === at ? stage : s)) as DynamicKey['stages'];
    setKey(i, { ...key, stages });
  };
  return (
    <fieldset className="macro-bind dynamic">
      <legend>{t('keymap.dynamic')}</legend>
      <p className="small muted">{t('keymap.dynamicHint')}</p>
      <div className="row wrap">
        <label className="picker-key">
          <span className="small muted">{t('keymap.dynamicFirst', { mm: first.toFixed(1) })}</span>
          <input
            type="range"
            min={0.1}
            max={round(maxMm - 0.1)}
            step={0.1}
            value={first}
            onChange={(e) => {
              const v = Number(e.target.value);
              onChange(withDepths(value, v, Math.max(second, v + 0.1)));
            }}
          />
        </label>
        <label className="picker-key">
          <span className="small muted">
            {t('keymap.dynamicSecond', { mm: second.toFixed(1) })}
          </span>
          <input
            type="range"
            min={0.2}
            max={round(maxMm)}
            step={0.1}
            value={second}
            onChange={(e) => {
              const v = Number(e.target.value);
              onChange(withDepths(value, Math.min(first, v - 0.1), v));
            }}
          />
        </label>
      </div>
      <ol className="dynamic-keys">
        {value.keys.map((key, i) => (
          <li key={i}>
            <div className="row">
              <KeySelect
                label={t('keymap.dynamicKey', { n: i + 1 })}
                value={key.usage}
                onPick={(usage) => setKey(i, { ...key, usage })}
              />
              {value.keys.length > 1 && (
                <button
                  type="button"
                  className="btn ghost icon-only"
                  aria-label={t('keymap.dynamicRemove', { n: i + 1 })}
                  title={t('keymap.dynamicRemove', { n: i + 1 })}
                  onClick={() => onChange({ ...value, keys: value.keys.filter((_, n) => n !== i) })}
                >
                  <Icon name="x" />
                </button>
              )}
            </div>
            <div className="dynamic-stages">
              {STAGES.map(([way, at]) => (
                <label key={at}>
                  <span className="small muted">
                    <span aria-hidden="true">{way === 'down' ? '↓' : '↑'}</span>{' '}
                    {t(way === 'down' ? 'keymap.dynamicDown' : 'keymap.dynamicUp', {
                      mm: value.depths[at].toFixed(1),
                    })}
                  </span>
                  <select
                    className={key.stages[at] === 'none' ? '' : 'on'}
                    value={key.stages[at]}
                    onChange={(e) => setStage(i, at, e.target.value as DynamicStage)}
                  >
                    <option value="none">{t('keymap.stage.none')}</option>
                    <option value="tap">{t('keymap.stage.tap')}</option>
                    {/* The last depth lets everything go. */}
                    {at < 3 && <option value="hold">{t('keymap.stage.hold')}</option>}
                  </select>
                </label>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {value.keys.length < 4 && (
        <button
          type="button"
          className="btn small"
          onClick={() =>
            onChange({
              ...value,
              keys: [...value.keys, { usage: 0xe1, stages: ['none', 'hold', 'none', 'none'] }],
            })
          }
        >
          {t('keymap.dynamicAdd')}
        </button>
      )}
      <p className="small muted">{t('keymap.dynamicHold')}</p>
      {value.keys.every((k) => k.stages.every((s) => s === 'none')) && (
        <p className="small callout">{t('keymap.dynamicEmpty')}</p>
      )}
    </fieldset>
  );
}
