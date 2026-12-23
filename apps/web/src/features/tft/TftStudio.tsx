import { useEffect, useRef, useState } from 'react';
import type { TftFrame, TftInfo, Transaction, TxOutcome, UploadProgress } from '@openkey/core';
import { Card, Field, Loading, PageHeader, Spinner } from '../../components/ui.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { useKeyboard } from '../../state/keyboard.js';
import { WriteGateNote } from '../shared/WriteGateNote.js';
import { ScreenStudio } from './ScreenStudio.js';

/**
 * The screen of the connected keyboard. All processing is local; only the upload writes. Uploads
 * replace the keyboard's custom animation, which the firmware cannot export, so an upload is always
 * confirmed as high risk.
 */
export default function TftStudio() {
  const t = useT();
  const { device, read, apply, gate, operation } = useKeyboard();
  const [outcome, setOutcome] = useState<{ of: TftFrame[]; is: TxOutcome } | null>(null);
  const [clockOutcome, setClockOutcome] = useState<TxOutcome | null>(null);
  const [info, setInfo] = useState<TftInfo | null>(null);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!device?.caps.tft.write) return;
    void read(t('tft.read'), (d) => d.getTftInfo()).then((i) => i && setInfo(i));
  }, [device, read, t]);

  if (!device) return null;
  const caps = device.caps;
  /** An unrecognised model whose screen size has not been chosen yet: nothing may be uploaded. */
  const needsGeometry = !!info?.geometryChoices && !info.geometryId;
  const uploading = operation?.feature === 'tft' || operation?.feature === 'tftGif';

  const upload = async (frames: TftFrame[]) => {
    abort.current = new AbortController();
    const signal = abort.current.signal;
    const tx: Transaction<TftFrame[]> = {
      label: t('tft.upload'),
      acknowledged: true,
      apply: (fs) =>
        fs.length === 1
          ? device.driver.uploadTftImage(fs[0]!, setProgress, { signal })
          : device.driver.uploadTftGif(fs, setProgress, { signal }),
    };
    const r = await apply(frames.length === 1 ? 'tft' : 'tftGif', tx, undefined, frames);
    if (r) setOutcome({ of: frames, is: r.outcome });
    abort.current = null;
    setProgress(null);
  };
  const chooseGeometry = async (id: string) => {
    if (!id) return;
    await device.driver.setTftGeometry(id);
    const i = await read(t('tft.read'), (d) => d.getTftInfo());
    if (i) setInfo(i);
  };

  return (
    <div className="page">
      <PageHeader title={t('nav.screen')} lead={t('tft.lead')} />
      {caps.tft.write && <WriteGateNote gate={gate('tft')} />}
      {caps.tft.write && !info && <Loading />}
      {info?.geometryChoices && (
        <Card title={t('tft.geometry')}>
          <p className="small">{t('tft.geometryHint')}</p>
          <Field label={t('tft.geometry')}>
            <select
              value={info.geometryId ?? ''}
              onChange={(e) => void chooseGeometry(e.target.value)}
            >
              {!info.geometryId && <option value="">{t('tft.geometryPick')}</option>}
              {info.geometryChoices.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </Field>
        </Card>
      )}
      {info && (
        <ScreenStudio
          key={`${info.width}×${info.height}`}
          info={info}
          send={(frames) => (
            <>
              <div className="row wrap">
                <button
                  type="button"
                  className="btn primary"
                  disabled={needsGeometry || uploading || !frames.length}
                  onClick={() => void upload(frames)}
                >
                  {t('tft.upload')}
                </button>
                {uploading && progress && (
                  <button type="button" className="btn" onClick={() => abort.current?.abort()}>
                    {t('common.cancel')}
                  </button>
                )}
              </div>
              {uploading ? (
                <p className="row small" role="status">
                  <Spinner /> {t('config.saving')}
                  {progress && (
                    <progress
                      max={progress.total}
                      value={progress.sent}
                      aria-label={t('tft.progress')}
                    />
                  )}
                </p>
              ) : outcome?.of === frames ? (
                <p className={`small upload-outcome uo-${outcome.is.toLowerCase()}`} role="status">
                  {t(`tft.outcome.${outcome.is}` as MessageKey)}
                </p>
              ) : (
                <p className="small muted">
                  {t(needsGeometry ? 'tft.geometryFirst' : 'tft.uploadNote')}
                </p>
              )}
            </>
          )}
        />
      )}
      {caps.tftClock.write && (
        <Card title={t('tft.clock')}>
          <WriteGateNote gate={gate('tftClock')} />
          <button
            type="button"
            className="btn"
            disabled={!!operation}
            onClick={() =>
              void apply(
                'tftClock',
                {
                  label: t('tft.syncClock'),
                  acknowledged: true,
                  apply: (d: Date) => device.driver.syncClock(d),
                },
                undefined,
                new Date(),
              ).then((r) => r && setClockOutcome(r.outcome))
            }
          >
            {t('tft.syncClock')}
          </button>
          {clockOutcome && (
            <p className={`small upload-outcome uo-${clockOutcome.toLowerCase()}`} role="status">
              {t(`tft.clockOutcome.${clockOutcome}` as MessageKey)}
            </p>
          )}
        </Card>
      )}
      {caps.tftBuiltIn.status === 'NOT_YET_REVERSE_ENGINEERED' && (
        <Card title={t('tft.builtIn')}>
          <p>{t('tft.builtIn.text')}</p>
        </Card>
      )}
    </div>
  );
}
