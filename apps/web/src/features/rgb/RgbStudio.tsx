import { useEditorRead } from '../shared/useEditorRead.js';
import { useState } from 'react';
import { deepEqual, hexToRgb, rgbToHex, usedRgbFields } from '@openkey/core';
import type { Direction, EffectDescriptor, Rgb, RgbConfig, Transaction } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Card, Field, SourceNote } from '../../components/ui.js';
import { ChangeBar, useChangeTracking } from '../../components/ChangeBar.js';
import { WriteGateNote } from '../shared/WriteGateNote.js';
import { EffectPreview } from './EffectPreview.js';

const FIELDS: (keyof RgbConfig)[] = [
  'effect',
  'color',
  'colorful',
  'color2',
  'brightness',
  'speed',
  'direction',
];

function EffectColor({
  label,
  value,
  palette,
  onChange,
}: {
  label: string;
  value: Rgb;
  palette: readonly Rgb[] | undefined;
  onChange(color: Rgb): void;
}) {
  const hex = rgbToHex(value).toUpperCase();
  if (!palette)
    return (
      <label className="field">
        <span className="field-label">{label}</span>
        <span className="row">
          <input type="color" value={hex} onChange={(e) => onChange(hexToRgb(e.target.value))} />
          <code>{hex}</code>
        </span>
      </label>
    );
  return (
    <div className="field palette" role="group" aria-label={label}>
      <span className="field-label">
        {label} <code>{hex}</code>
      </span>
      <div className="row wrap">
        {palette.map((c) => {
          const swatch = rgbToHex(c).toUpperCase();
          return (
            <button
              key={swatch}
              type="button"
              className="palette-color"
              style={{ backgroundColor: swatch }}
              aria-label={swatch}
              title={swatch}
              aria-pressed={swatch === hex}
              onClick={() => onChange(c)}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * Hardware lighting effects: they run on the keyboard's own controller. Controls change a local
 * draft only; nothing is written until Apply, because lighting settings live in flash. The drawing
 * next to them is an example of the effect, not the firmware's own pattern.
 */
/** Whether the effect has anything to choose; the keyboard's own lighting, for example, has not. */
const hasOptions = (c: EffectDescriptor['controls']) =>
  c.color || !!c.color2 || c.colorful || c.brightness || c.speed || c.direction.length > 0;

export function RgbStudio() {
  const t = useT();
  const { device, apply, gate, revision } = useKeyboard();
  const [applied, setApplied] = useState<RgbConfig | null>(null);
  const [draft, setDraft] = useState<RgbConfig | null>(null);
  const cat = draft && applied ? device?.driver.getRgbEffects() : undefined;
  let changed = 0;
  if (draft && applied && cat) {
    // Switching effects can leave an unused setting, such as direction, in the draft.
    const sameEffect = draft.effect === applied.effect;
    const before = sameEffect ? usedRgbFields(applied, cat) : applied;
    const after = sameEffect ? usedRgbFields(draft, cat) : draft;
    // Rainbow on or off is one change: the colour it hides or shows again is not a second one.
    const hidden = !before.color || !after.color;
    changed = FIELDS.filter(
      (field) => !(field === 'color' && hidden) && !deepEqual(before[field], after[field]),
    ).length;
  }
  const track = useChangeTracking('rgb', ['rgb'], changed);

  // Read on open, and again after another editor wrote (per-key colours switch the effect), unless
  // the user has local edits that a re-read would overwrite.
  const pending = useEditorRead(
    t('rgb.read'),
    (d) => d.getRgbConfig(),
    (value) => {
      setApplied(value);
      setDraft(value);
    },
    changed > 0,
    revision,
  );

  if (!device) return null;
  if (!draft || !applied || !cat) return pending;
  const caps = device.caps.rgb;
  const effect = cat.effects.find((e) => e.id === draft.effect);
  const ctl = effect?.controls;
  const set = (p: Partial<RgbConfig>) => setDraft({ ...draft, ...p });
  const g = gate('rgb');
  const custom = cat.customEffect !== undefined && draft.effect === cat.customEffect && !effect;
  const leavingPerKey =
    cat.customEffect !== undefined &&
    applied.effect === cat.customEffect &&
    draft.effect !== cat.customEffect;

  const doApply = async () => {
    const tx: Transaction<RgbConfig> = {
      label: t('rgb.apply'),
      acknowledged: caps.acknowledged ?? true,
      normalize: (c) => usedRgbFields(c, cat),
      apply: (c) => device.driver.setRgbConfig(c),
      ...(caps.read === 'device' ? { readbackFromDevice: () => device.driver.getRgbConfig() } : {}),
    };
    const r = await apply('rgb', tx, applied, draft);
    track.record(r);
    if (r && (r.outcome === 'VERIFIED' || r.outcome === 'SENT_UNVERIFIED')) setApplied(draft);
  };

  return (
    <>
      <div className="row wrap between">
        <SourceNote source={caps.read === 'device' ? 'device' : 'mirror'} />
        <WriteGateNote gate={g} />
      </div>
      <div className="rgb-studio">
        <EffectPreview config={draft} catalog={cat} />
        <div className="rgb-controls">
          <Card title={t('rgb.chooseTitle')}>
            <div className="chips wrap" role="radiogroup" aria-label={t('rgb.effects')}>
              {cat.effects.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="radio"
                  aria-checked={e.id === draft.effect}
                  className={`chip ${e.id === draft.effect ? 'on' : ''}`}
                  onClick={() =>
                    set({
                      effect: e.id,
                      ...(e.controls.direction.length &&
                      !e.controls.direction.includes(draft.direction)
                        ? { direction: e.controls.direction[0]! }
                        : {}),
                      ...(e.palette && !e.palette.some((c) => deepEqual(c, draft.color))
                        ? { color: e.palette[0]! }
                        : {}),
                    })
                  }
                >
                  {e.name}
                </button>
              ))}
              {cat.customEffect !== undefined && draft.effect === cat.customEffect && (
                <span className="chip on" aria-current="true">
                  {t('rgb.perKeyMode')}
                </span>
              )}
            </div>
            {leavingPerKey && <p className="callout warn small">{t('rgb.leavingPerKey')}</p>}
          </Card>
          {custom ? (
            <p className="callout info">{t('rgb.chooseEffect')}</p>
          ) : ctl && !cat.capsLockTurnsWhite && !hasOptions(ctl) ? null : (
            <Card title={t('rgb.parameters')}>
              {cat.capsLockTurnsWhite && <p className="small muted">{t('rgb.capsLock')}</p>}
              <div className="form-grid">
                {(ctl?.color ?? true) && (
                  <EffectColor
                    label={t('rgb.color')}
                    value={draft.color}
                    palette={effect?.palette ?? cat.palette}
                    onChange={(color) =>
                      set({ color, ...(ctl?.colorful ? { colorful: false } : {}) })
                    }
                  />
                )}
                {ctl?.color2 && (
                  <EffectColor
                    label={t('rgb.color2')}
                    value={draft.color2 ?? draft.color}
                    palette={cat.palette}
                    onChange={(color2) => set({ color2 })}
                  />
                )}
                {(ctl?.colorful ?? true) && (
                  <label className="check field-check">
                    <input
                      type="checkbox"
                      checked={draft.colorful}
                      onChange={(e) => set({ colorful: e.target.checked })}
                    />
                    {t('rgb.rainbow')}
                  </label>
                )}
                {(ctl?.brightness ?? true) && (
                  <Field label={t('rgb.brightness', { v: draft.brightness })}>
                    <input
                      type="range"
                      min={cat.brightness.min}
                      max={cat.brightness.max}
                      value={draft.brightness}
                      aria-valuetext={`${draft.brightness} / ${cat.brightness.max}`}
                      onChange={(e) => set({ brightness: Number(e.target.value) })}
                    />
                  </Field>
                )}
                {(ctl?.speed ?? true) && (
                  <Field label={t('rgb.speed', { v: draft.speed })}>
                    <input
                      type="range"
                      min={cat.speed.min}
                      max={cat.speed.max}
                      value={draft.speed}
                      aria-valuetext={`${draft.speed} / ${cat.speed.max}`}
                      onChange={(e) => set({ speed: Number(e.target.value) })}
                    />
                  </Field>
                )}
                {ctl && ctl.direction.length > 0 && (
                  <Field label={t('rgb.direction')}>
                    <select
                      value={draft.direction}
                      onChange={(e) => set({ direction: e.target.value as Direction })}
                    >
                      {ctl.direction.map((d) => (
                        <option key={d} value={d}>
                          {t(`rgb.dir.${d}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
      <ChangeBar
        status={track.status}
        count={changed}
        verifies={caps.read === 'device'}
        canApply={caps.write && g.decision.kind !== 'blocked'}
        busy={track.busy}
        blockedReason={g.decision.kind === 'blocked' ? g.decision.reason : undefined}
        onDiscard={() => {
          setDraft(applied);
          track.discarded();
        }}
        onApply={() => void doApply()}
        applyLabel={t('common.apply')}
      />
    </>
  );
}
