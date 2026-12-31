import { useEditorRead } from '../shared/useEditorRead.js';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { SETTINGS_FEATURES, deepEqual, isMouseDriver } from '@openkey/core';
import type { FeatureId, SystemSettings, Transaction } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Card, Field, KV, PageHeader, SourceNote, Toggle } from '../../components/ui.js';
import { ChangeBar, useChangeTracking } from '../../components/ChangeBar.js';
import { WriteGateNote } from '../shared/WriteGateNote.js';

const KEYS: (keyof SystemSettings)[] = [
  'sleepTime',
  'keyResponseTime',
  'fnSwitch',
  'pollingRateHz',
  'disableWinKey',
  'disableAltTab',
  'disableAltF4',
  'gameMode',
  'nKeyRollover',
  'swapArrows',
];

/** The features shown as switches. */
const SWITCHES: readonly FeatureId[] = [
  'winLock',
  'altLocks',
  'nKeyRollover',
  'arrowSwap',
  'gameMode',
];

export default function DeviceSettings() {
  const t = useT();
  const { device, apply, gate } = useKeyboard();
  const [applied, setApplied] = useState<SystemSettings | null>(null);
  const [s, setS] = useState<SystemSettings | null>(null);
  const writable =
    device && !isMouseDriver(device.driver)
      ? SETTINGS_FEATURES.filter((f) => device.caps[f].write)
      : [];
  const changed = s && applied ? KEYS.filter((k) => !deepEqual(s[k], applied[k])).length : 0;
  const track = useChangeTracking('settings', writable, changed);
  const pending = useEditorRead(
    t('device.read'),
    (d) => d.getSystemSettings(),
    (v) => {
      setApplied(v);
      setS(v);
    },
    !writable.length || !!applied,
  );
  if (!device) return null;
  const schema = device.driver.getSettingsSchema();
  const caps = device.caps;
  const governing = writable[0];

  const doApply = async () => {
    if (!s || !applied || !governing) return;
    const tx: Transaction<SystemSettings> = {
      label: t('device.apply'),
      acknowledged: true,
      apply: (v) => device.driver.setSystemSettings(v),
      ...(caps[governing].read === 'device'
        ? { readbackFromDevice: () => device.driver.getSystemSettings() }
        : {}),
    };
    const r = await apply(governing, tx, applied, s);
    track.record(r);
    if (r && (r.outcome === 'VERIFIED' || r.outcome === 'SENT_UNVERIFIED')) setApplied(s);
  };

  return (
    <div className="page">
      <PageHeader title={t('nav.deviceSettings')} lead={t('device.lead')} />
      {governing && !applied && pending}
      {governing && s && applied && (
        <Card>
          <div className="row wrap between">
            <SourceNote source={caps[governing].read === 'device' ? 'device' : 'mirror'} />
            <WriteGateNote gate={gate(governing)} />
          </div>
          <div className="form-grid">
            {schema.sleepTime && caps.sleep.write && (
              <Field
                label={t(
                  device.driver.protocolId === 'qmk-via' ? 'device.wirelessSleep' : 'device.sleep',
                )}
              >
                <select
                  value={s.sleepTime ?? 0}
                  onChange={(e) => setS({ ...s, sleepTime: Number(e.target.value) })}
                >
                  {schema.sleepTime.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {schema.keyResponseTime && caps.keyResponse.write && (
              <Field label={t('device.keyResponse')} hint={t('device.keyResponseHint')}>
                <select
                  value={s.keyResponseTime ?? 1}
                  onChange={(e) => setS({ ...s, keyResponseTime: Number(e.target.value) })}
                >
                  {schema.keyResponseTime.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {schema.pollingRateHz && caps.pollingRate.write && (
              <Field label={t('mouse.rate')} hint={caps.pollingRate.note}>
                <select
                  value={s.pollingRateHz ?? schema.pollingRateHz[0]?.value ?? 1000}
                  onChange={(e) => setS({ ...s, pollingRateHz: Number(e.target.value) })}
                >
                  {schema.pollingRateHz.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {schema.fnSwitch && (
              <Field label={t('device.system')} hint={t('device.systemHint')}>
                <select
                  value={s.fnSwitch ?? 0}
                  onChange={(e) => setS({ ...s, fnSwitch: Number(e.target.value) })}
                >
                  {schema.fnSwitch.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          {SWITCHES.some((f) => caps[f].write) && (
            <div className="toggle-list">
              {caps.winLock.write && (
                <Toggle
                  label={t('device.winLock')}
                  hint={t('device.winLockHint')}
                  checked={!!s.disableWinKey}
                  onChange={(on) => setS({ ...s, disableWinKey: on })}
                />
              )}
              {caps.altLocks.write && (
                <>
                  <Toggle
                    label={t('device.altTab')}
                    checked={!!s.disableAltTab}
                    onChange={(on) => setS({ ...s, disableAltTab: on })}
                  />
                  <Toggle
                    label={t('device.altF4')}
                    checked={!!s.disableAltF4}
                    onChange={(on) => setS({ ...s, disableAltF4: on })}
                  />
                </>
              )}
              {caps.nKeyRollover.write && (
                <Toggle
                  label={t('device.nkro')}
                  hint={t('device.nkroHint')}
                  checked={!!s.nKeyRollover}
                  onChange={(on) => setS({ ...s, nKeyRollover: on })}
                />
              )}
              {caps.arrowSwap.write && (
                <Toggle
                  label={t('device.arrowSwap')}
                  checked={!!s.swapArrows}
                  onChange={(on) => setS({ ...s, swapArrows: on })}
                />
              )}
              {caps.gameMode.write && (
                <Toggle
                  label={t('device.gameMode')}
                  checked={!!s.gameMode}
                  onChange={(on) => setS({ ...s, gameMode: on })}
                />
              )}
            </div>
          )}
        </Card>
      )}
      {governing && s && applied && (
        <ChangeBar
          status={track.status}
          count={changed}
          verifies={caps[governing].read === 'device'}
          canApply={gate(governing).decision.kind !== 'blocked'}
          busy={track.busy}
          onDiscard={() => {
            setS(applied);
            track.discarded();
          }}
          onApply={() => void doApply()}
          applyLabel={t('common.apply')}
        />
      )}
      {!governing && <p className="callout info">{t('device.nothing')}</p>}
      <details className="disclosure" open={!governing}>
        <summary>{t('device.identity')}</summary>
        <KV
          rows={[
            ...device.info.fields.map((f) => [f.label, String(f.value)] as [string, string]),
            ...(['pollingRate', 'battery', 'encoder'] as const)
              .filter((f) => caps[f].status !== 'UNKNOWN' && !caps[f].write)
              .map((f): [string, ReactNode] => [
                t(`feature.${f}`),
                <span key={f} className="fixed-value">
                  {caps[f].value ?? t(`status.${caps[f].status}`)}
                  {caps[f].note && <span className="muted small">{caps[f].note}</span>}
                </span>,
              ]),
          ]}
        />
        <details className="small sources">
          <summary>{t('device.sources')}</summary>
          <ul>
            {device.info.fields.map((f) => (
              <li key={f.key}>
                <strong>{f.label}:</strong> <span className="muted">{f.source}</span>
              </li>
            ))}
          </ul>
        </details>
      </details>
    </div>
  );
}
