import { useDeferredValue, useMemo, useState } from 'react';
import type { GuideEntry } from '@openkey/devices/guide';
import type { ViaBoard } from '@openkey/devices/via-index';
import { Icon } from '../../components/Icon.js';
import { href } from '../../app/router.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { BRANDS, findKeyboards } from './search.js';
import { LEVEL_CLASS } from './levels.js';

const SHOWN = 6;
const POPULAR = 12;
const compat = (q: string) => `${href('compat')}?model=${encodeURIComponent(q)}`;

/** "Is my keyboard supported?" answered on the start page, before anything is connected. */
export function KeyboardFinder() {
  const t = useT();
  const [q, setQ] = useState('');
  const query = useDeferredValue(q);
  const [data, setData] = useState<{ guide: readonly GuideEntry[]; via: readonly ViaBoard[] }>();
  const [failed, setFailed] = useState(false);
  // The model lists (~250 KB) load on first use, not with the start page.
  const load = () => {
    if (data) return;
    void Promise.all([import('@openkey/devices/guide'), import('@openkey/devices/via-index')]).then(
      ([g, v]) => setData({ guide: g.MODEL_GUIDE, via: v.VIA_BOARDS }),
      () => setFailed(true),
    );
  };
  const hits = useMemo(
    () => findKeyboards(query, data?.guide ?? [], data?.via ?? []),
    [query, data],
  );
  const asked = query.trim().length > 1;
  return (
    <section className="finder" aria-labelledby="finder-h">
      <div className="finder-head">
        <h2 id="finder-h">{t('guide.title')}</h2>
        <p className="muted">{t('finder.lead')}</p>
        <p className="muted">{t('landing.flagship')}</p>
      </div>
      <div className="finder-body">
        <label className="search finder-search">
          <Icon name="search" />
          <input
            type="search"
            value={q}
            onFocus={load}
            onChange={(e) => {
              load();
              setQ(e.target.value);
            }}
            placeholder={t('guide.search')}
            aria-label={t('guide.search')}
          />
        </label>
        {!asked && (
          <ul className="finder-brands" aria-label={t('compat.brand')}>
            {BRANDS.slice(0, POPULAR).map(({ brand }) => (
              <li key={brand}>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    load();
                    setQ(brand);
                  }}
                >
                  {brand}
                </button>
              </li>
            ))}
            <li>
              <a href={href('compat')}>{t('finder.allBrands', { n: BRANDS.length })}</a>
            </li>
          </ul>
        )}
        <p className="visually-hidden" role="status">
          {asked && data ? t('compat.caption', { n: hits.length }) : ''}
        </p>
        {asked && hits.length > 0 && (
          <>
            <ul className="finder-hits">
              {hits.slice(0, SHOWN).map((h) => (
                <li key={h.name}>
                  <a href={compat(h.name)}>
                    <span className="finder-name">
                      <strong>{h.name}</strong>
                      <span className="small muted">{h.detail}</span>
                    </span>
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
            {hits.length > SHOWN && (
              <a className="btn small" href={compat(query.trim())}>
                {t('finder.all', { n: hits.length })}
              </a>
            )}
          </>
        )}
        {asked && data && hits.length === 0 && <p className="small">{t('guide.none')}</p>}
        {asked && !data && failed && <p className="small">{t('guide.viaFailed')}</p>}
      </div>
    </section>
  );
}
