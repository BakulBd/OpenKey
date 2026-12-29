import { useEffect, useState } from 'react';
import type { CableReason, TransportMode } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { linkKey } from '../../state/status.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { Icon } from '../../components/Icon.js';
import { href } from '../../app/router.js';
import { modelName } from '../../lib/model-name.js';
import { LEVEL_CLASS } from '../compat/levels.js';
import { findKeyboards } from '../compat/search.js';
import type { FinderHit } from '../compat/search.js';
import { CableArt } from './CableArt.js';

const STEPS = [
  ['plug', 'cable.step1', 'cable.step1.d'],
  ['switch', 'cable.step2', 'cable.step2.d'],
  ['list', 'cable.step3', 'cable.step3.d'],
] as const;

/**
 * From a wireless link to the cable in three moves, ending with the button that opens the browser's
 * list. Says what happened when the list was closed or the wireless entry was chosen again, and
 * offers a keyboard that is already plugged in without the list.
 */
export function CableSteps({
  action,
  primary = true,
}: {
  /** Label of the button that opens the list. */
  action: MessageKey;
  primary?: boolean;
}) {
  const t = useT();
  const { connect, openAuthorized, authorized, session, pickMiss, operation, support, conn } =
    useKeyboard();
  const busy = !!operation || (conn.status !== 'DISCONNECTED' && !session);
  const link = session?.group.transportHint ?? 'unknown';
  const plugged = authorized.filter((d) => !d.cable && d.key !== openKey(session));
  return (
    <div className="cable-steps-box">
      {plugged.map((d) => (
        <p key={d.key} className="cable-found">
          <Icon name="check" />
          <span>{t('cable.found', { name: d.productName || t('dev.unnamed') })}</span>
          <button
            type="button"
            className="btn primary"
            aria-label={t('connect.openNamed', { name: d.productName || t('dev.unnamed') })}
            disabled={busy}
            onClick={() => void openAuthorized(d.key)}
          >
            {t('connect.open')}
          </button>
        </p>
      ))}
      <ol className="cable-steps">
        {STEPS.map(([art, title, detail]) => (
          <li key={art}>
            <CableArt name={art} />
            <div>
              <strong>{t(title)}</strong>
              <p>{t(detail)}</p>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={`btn large ${primary && !plugged.length ? 'primary' : ''}`}
        disabled={!support.available || busy}
        onClick={() => void connect({ inline: true })}
      >
        <Icon name="plug" /> {t(action)}
      </button>
      <div role="status">
        {pickMiss && (
          <p key={pickMiss.n} className="callout warn">
            {pickMiss.kind === 'same'
              ? t(link === 'unknown' || link === 'usb' ? 'cable.sameTyping' : 'cable.same', {
                  link: t(linkKey(link)),
                })
              : t('cable.none')}
          </p>
        )}
      </div>
    </div>
  );
}

/** The key of an open keyboard that is already on a configurable link; it needs no "open" row. */
function openKey(session: ReturnType<typeof useKeyboard>['session']): string | null {
  return session?.kind === 'device' ? session.group.key : null;
}

/** What is known about the model by cable, so nobody looks for a cable without knowing why. */
function KnownByCable({ name }: { name: string }) {
  const t = useT();
  const model = modelName(name);
  const [hits, setHits] = useState<FinderHit[] | null>(null);
  useEffect(() => {
    let live = true;
    // The model list is large and only this answer needs it.
    void import('@openkey/devices/guide').then(
      (g) => live && setHits(findKeyboards(model, g.MODEL_GUIDE, [])),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [model]);
  if (!hits || model.length < 3) return null;
  const more = `${href('compat')}?model=${encodeURIComponent(model)}`;
  if (!hits.length)
    return (
      <p>
        {t('cable.notListed', { name: model })} <a href={href('compat')}>{t('cable.lookUp')}</a>
      </p>
    );
  return (
    <div>
      <h3>{t('cable.known')}</h3>
      <ul className="finder-hits">
        {hits.slice(0, 2).map((h) => (
          <li key={h.name}>
            <a href={`${href('compat')}?model=${encodeURIComponent(h.name)}`}>
              <strong>{h.name}</strong>
              <span className={`pill ${LEVEL_CLASS[h.state]}`}>
                {t(
                  (h.kind === 'level'
                    ? `guide.level.${h.state}`
                    : `compat.status.${h.state}`) as MessageKey,
                )}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {hits.length > 2 && <a href={more}>{t('finder.all', { n: hits.length })}</a>}
    </div>
  );
}

/**
 * The page for a keyboard whose current link carries typing only. It answers, in this order: why
 * nothing can be changed, how to change that, whether it is worth it for this model, and what works
 * meanwhile. `waiting`: the wireless link just ended, so the keyboard is on its way to the cable.
 */
export function CableGuide({
  name,
  link,
  reason,
  waiting = false,
}: {
  name: string;
  link: TransportMode;
  reason: CableReason;
  waiting?: boolean;
}) {
  const t = useT();
  const { inspect, connectDemo, operation } = useKeyboard();
  const lead = waiting
    ? t('cable.waiting', { name })
    : reason === 'typing-only'
      ? t('cable.leadTyping', { name })
      : t(link === '2.4ghz' ? 'cable.leadReceiver' : 'cable.leadBluetooth', { name });
  return (
    <section className="cable-guide" aria-labelledby="cable-h">
      <h2 id="cable-h">{t(waiting ? 'cable.titleWaiting' : 'cable.title')}</h2>
      <p className="lead">{lead}</p>
      <CableSteps action="cable.connect" />
      <div className="cable-more">
        {name && <KnownByCable name={name} />}
        <div>
          <h3>{t('cable.now')}</h3>
          <ul className="link-list">
            <li>
              <a href={href('tester')}>{t('cable.now.tester')}</a>
            </li>
            <li>
              <a href={href('latency')}>{t('cable.now.latency')}</a>
            </li>
            <li>
              <button
                type="button"
                className="link-button"
                disabled={!!operation}
                onClick={() => void connectDemo()}
              >
                {t('cable.now.demo')}
              </button>
            </li>
          </ul>
        </div>
      </div>
      <details className="plain-details">
        <summary>{t('cable.already')}</summary>
        <ul>
          <li>{t('cable.already.1')}</li>
          <li>{t('connect.trouble.busy')}</li>
          <li>{t('cable.already.2')}</li>
        </ul>
        <div className="row wrap">
          <button
            type="button"
            className="btn small"
            onClick={() => void inspect({ inline: true })}
          >
            {t('action.inspect')}
          </button>
          <a className="btn small ghost" href={href('doctor')}>
            <Icon name="doctor" /> {t('connect.doctor')}
          </a>
        </div>
      </details>
    </section>
  );
}
