import { useEditorRead } from '../shared/useEditorRead.js';
import { Fragment, useState } from 'react';
import { deepEqual, hexToRgb, rgbToHex } from '@openkey/core';
import type { LightZone, Transaction } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Card, Field, SourceNote } from '../../components/ui.js';
import { ChangeBar, useChangeTracking } from '../../components/ChangeBar.js';
import { WriteGateNote } from '../shared/WriteGateNote.js';

/**
 * Zones lit with one colour each (a knob ring, side light bars …), some with an effect of their own.
 * Controls change a local draft; Apply writes only changed zones, and the keyboard is read again
 * afterwards.
 */
export function ZonesStudio() {
  const t = useT();
  const { device, apply, gate, revision } = useKeyboard();
  const [applied, setApplied] = useState<LightZone[] | null>(null);
  const [draft, setDraft] = useState<LightZone[] | null>(null);
  const changedZones = draft && applied ? draft.filter((z, i) => !deepEqual(z, applied[i])) : [];
  const track = useChangeTracking('zones', ['lightZones'], changedZones.length);

  const pending = useEditorRead(
    t('zones.read'),
    (d) => d.getLightZones(),
    (value) => {
      setApplied(value);
      setDraft(value);
    },
    changedZones.length > 0,
    revision,
  );

  if (!device) return null;
  if (!draft || !applied) return pending;
  const caps = device.caps.lightZones;
  const g = gate('lightZones');

  const doApply = async () => {
    const tx: Transaction<LightZone[]> = {
      label: t('zones.apply'),
      acknowledged: true,
      apply: () => device.driver.setLightZones(changedZones),
      ...(caps.read === 'device'
        ? { readbackFromDevice: () => device.driver.getLightZones() }
        : {}),
    };
    const r = await apply('lightZones', tx, applied, draft);
    track.record(r);
    if (r && (r.outcome === 'VERIFIED' || r.outcome === 'SENT_UNVERIFIED')) setApplied(draft);
  };

  return (
    <>
      <div className="row wrap between">
        <SourceNote source={caps.read === 'device' ? 'device' : 'mirror'} />
        <WriteGateNote gate={g} />
      </div>
      <Card title={t('feature.lightZones')}>
        <div className="form-grid">
          {draft.map((z, i) => {
            const set = (p: Partial<LightZone>) =>
              setDraft(draft.map((x, j) => (j === i ? { ...x, ...p } : x)));
            return (
              <Fragment key={z.id}>
                {z.on !== undefined && (
                  <label className="check field-check">
                    <input
                      type="checkbox"
                      checked={z.on}
                      onChange={(e) => set({ on: e.target.checked })}
                    />
                    {z.name}
                  </label>
                )}
                {z.mode !== undefined && (
                  <Field label={t('rgb.effects')}>
                    <select value={z.mode} onChange={(e) => set({ mode: Number(e.target.value) })}>
                      {Array.from({ length: z.modes ?? 0 }, (_, mode) => (
                        <option key={mode} value={mode}>
                          {`L${mode + 1}`}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <Field
                  label={z.on === undefined ? z.name : t('rgb.color')}
                  hint={z.colorful ? t('zones.rainbow') : rgbToHex(z.color).toUpperCase()}
                >
                  <input
                    type="color"
                    value={rgbToHex(z.color)}
                    onChange={(e) =>
                      set({
                        color: hexToRgb(e.target.value),
                        ...(z.colorful === undefined ? {} : { colorful: false }),
                      })
                    }
                  />
                </Field>
                {(['brightness', 'speed'] as const).map((f) => {
                  const v = z[f];
                  return v === undefined ? null : (
                    <Field key={f} label={t(`rgb.${f}`, { v })}>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={v}
                        aria-valuetext={`${v} / 100`}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          set(f === 'speed' ? { speed: next } : { brightness: next });
                        }}
                      />
                    </Field>
                  );
                })}
              </Fragment>
            );
          })}
        </div>
        {caps.note && <p className="small muted">{caps.note}</p>}
      </Card>
      <ChangeBar
        status={track.status}
        count={changedZones.length}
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
