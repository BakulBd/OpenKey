import { useStorageError } from '../../state/useStorageError.js';
import { useEffect, useState } from 'react';
import {
  collectBackup,
  diffBackups,
  formatDiffValue,
  planRestore,
  restoreBackup,
  sectionFeature,
  validateBackup,
} from '@openkey/core';
import type { Backup, BackupChange, BackupSection, RestorePlan, TxResult } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Card, EmptyState, PageHeader, download } from '../../components/ui.js';
import { Dialog } from '../../components/Dialog.js';
import { deleteRecord, listRecords, newId, saveRecord } from '../../state/db.js';
import type { StoredRecord } from '../../state/db.js';
import { APP_VERSION } from '../../config.js';
import { sectionNames } from '../shared/sections.js';

export const PROFILE_TEMPLATES = [
  'coding',
  'gaming',
  'writing',
  'streaming',
  'mac',
  'windows',
  'custom',
] as const;
export type ProfileTemplate = (typeof PROFILE_TEMPLATES)[number];

export interface ProfileData {
  template: ProfileTemplate;
  model: string;
  profileId: string;
  backup: Backup;
}

/**
 * Profiles are named snapshots of a keyboard's configuration kept in this browser. A template only
 * names the purpose; OpenKey does not invent keymaps for it. Applying a profile is a restore and
 * goes through the same diff, safety gate and verification.
 */
export default function Profiles() {
  const t = useT();
  const { device, read, confirmWrite, writing, notify } = useKeyboard();
  const [records, setRecords] = useState<StoredRecord<ProfileData>[]>([]);
  const [template, setTemplate] = useState<ProfileTemplate>('coding');
  const [name, setName] = useState('');
  const [results, setResults] = useState<{ section: BackupSection; result: TxResult<unknown> }[]>(
    [],
  );
  const focusId = location.hash.split('?')[1];

  const storageError = useStorageError();
  const refresh = () =>
    void listRecords<ProfileData>('profile').then(setRecords).catch(storageError);
  useEffect(refresh, []);

  const capture = async () => {
    if (!device) return;
    const b = await read(t('profiles.capture'), (d) =>
      collectBackup(d, { createdBy: 'OpenKey profiles', appVersion: APP_VERSION }),
    );
    if (!b) return;
    try {
      await saveRecord<ProfileData>({
        id: newId(),
        kind: 'profile',
        name: name.trim() || t(`profiles.template.${template}`),
        data: { template, model: device.info.model, profileId: device.info.profileId, backup: b },
      });
    } catch (err) {
      storageError(err);
      return;
    }
    setName('');
    refresh();
    notify({ kind: 'ok', title: t('profiles.saved') });
  };

  const [review, setReview] = useState<{
    r: StoredRecord<ProfileData>;
    backup: Backup;
    plan: RestorePlan;
    current: Backup;
    changes: BackupChange[];
  } | null>(null);

  /** Step 1: validate, check compatibility and compute what would change. Nothing is written. */
  const prepare = async (r: StoredRecord<ProfileData>) => {
    if (!device) return;
    const v = validateBackup(r.data.backup);
    if (!v.backup)
      return notify({ kind: 'error', title: t('profiles.invalid'), reason: v.errors.join('; ') });
    const plan = planRestore(v.backup, device.info, device.caps);
    if (!plan.compatible)
      return notify({
        kind: 'error',
        title: t('profiles.incompatible'),
        reason: plan.blocked.join(' '),
      });
    const current = await read(t('backup.readCurrent'), (d) =>
      collectBackup(d, { createdBy: 'OpenKey profiles', appVersion: APP_VERSION }),
    );
    if (!current) return;
    setReview({
      r,
      backup: v.backup,
      plan,
      current,
      changes: diffBackups(current, v.backup).filter((c) =>
        plan.sections.includes(c.section as BackupSection),
      ),
    });
  };

  /** Step 2: after the review, each section passes the safety gate, then is written and verified where possible. */
  const activate = async () => {
    if (!review || !device) return;
    const { r, backup, plan, current } = review;
    setReview(null);
    for (const s of plan.sections)
      if (
        s !== 'tft' &&
        !(await confirmWrite(
          sectionFeature(s, device.caps),
          t('profiles.activate', { name: r.name }),
        ))
      )
        return;
    const res = await writing(t('profiles.activate', { name: r.name }), (d) =>
      restoreBackup(d, backup, plan, current),
    );
    if (res) setResults(res);
  };

  const deviceProfiles = device?.caps.profiles;

  return (
    <div className="page">
      <PageHeader title={t('nav.profiles')} lead={t('profiles.lead')} />
      {device?.caps.keymap.includeInBackup === false && (
        <p className="callout warn">
          {t('backup.layoutRequired')} <a href="#/keymap">{t('nav.keymap')}</a>
        </p>
      )}
      {deviceProfiles && deviceProfiles.status !== 'UNKNOWN' && deviceProfiles.write && (
        <p className="callout info small">{t('profiles.hardware')}</p>
      )}
      {deviceProfiles?.blockedReason && (
        <p className="callout info small" role="note">
          {deviceProfiles.blockedReason}
        </p>
      )}
      {device ? (
        <Card title={t('profiles.new')}>
          <div className="row wrap align-end">
            <label className="field">
              <span className="field-label">{t('profiles.templateLabel')}</span>
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as ProfileTemplate)}
              >
                {PROFILE_TEMPLATES.map((p) => (
                  <option key={p} value={p}>
                    {t(`profiles.template.${p}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">{t('profiles.name')}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t(`profiles.template.${template}`)}
              />
            </label>
            <button type="button" className="btn primary" onClick={() => void capture()}>
              {t('profiles.capture')}
            </button>
          </div>
          <p className="small muted">{t('profiles.captureHelp')}</p>
        </Card>
      ) : (
        <EmptyState
          title={t('profiles.connectToCapture')}
          actions={
            <a className="btn primary" href="#/overview">
              {t('connect.title')}
            </a>
          }
        />
      )}
      <Card title={t('profiles.saved.list')}>
        {records.length === 0 ? (
          <EmptyState title={t('profiles.none')}>{t('profiles.noneHelp')}</EmptyState>
        ) : (
          <ul className="record-list">
            {records.map((r) => (
              <li key={r.id} className={r.id === focusId ? 'focus' : ''}>
                <span>
                  <strong>{r.name}</strong>{' '}
                  <span className="muted small">
                    {t(`profiles.template.${r.data.template}`)} · {r.data.model} ·{' '}
                    {new Date(r.updatedAt).toLocaleString()}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={!device || device.info.profileId !== r.data.profileId}
                  onClick={() => void prepare(r)}
                  title={
                    device && device.info.profileId !== r.data.profileId
                      ? t('profiles.otherModel')
                      : undefined
                  }
                >
                  {t('profiles.apply')}
                </button>
                <button
                  type="button"
                  className="btn ghost tiny"
                  onClick={() => download(`openkey-profile-${r.name}.json`, r.data.backup)}
                >
                  {t('backup.downloadShort')}
                </button>
                <button
                  type="button"
                  className="btn ghost tiny"
                  onClick={() => void deleteRecord(r.id).then(refresh).catch(storageError)}
                  aria-label={t('common.remove')}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {review && device && (
        <Dialog
          title={t('profiles.reviewTitle', { name: review.r.name })}
          onClose={() => setReview(null)}
          actions={
            <>
              <button type="button" className="btn ghost" onClick={() => setReview(null)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={!review.plan.sections.length || !review.changes.length}
                onClick={() => void activate()}
              >
                {t('profiles.applyN', { n: review.changes.length })}
              </button>
            </>
          }
        >
          <ul className="plan">
            <li>
              <span className="muted">{t('plan.target')}</span> {device.info.model}
              {device.demo ? ` (${t('mode.simulated')})` : ''}
            </li>
            <li>
              <span className="muted">{t('profiles.sections')}</span>{' '}
              {sectionNames(t, review.plan.sections)}
            </li>
          </ul>
          {review.plan.warnings.map((w) => (
            <p key={w} className="callout warn small">
              {w}
            </p>
          ))}
          {review.changes.length === 0 ? (
            <p className="muted">{t('profiles.noDifferences')}</p>
          ) : (
            <div className="table-wrap">
              <table className="tbl diff small">
                <caption className="small muted">
                  {t('backup.changes', { n: review.changes.length })}
                </caption>
                <tbody>
                  {review.changes.slice(0, 100).map((c, i) => (
                    <tr key={i}>
                      <th scope="row" className="mono">
                        {c.path}
                      </th>
                      <td className="del">{formatDiffValue(c.before)}</td>
                      <td className="ins">{formatDiffValue(c.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Dialog>
      )}
      {results.length > 0 && (
        <Card title={t('backup.results')}>
          <ul className="results">
            {results.map((r, i) => (
              <li key={r.section + i}>
                <span className={`pill tx-${r.result.outcome.toLowerCase()}`}>
                  {t(`txshort.${r.result.outcome}`)}
                </span>{' '}
                {sectionNames(t, [r.section])}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
