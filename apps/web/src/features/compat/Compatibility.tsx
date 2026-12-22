import { useDeferredValue, useMemo, useState } from 'react';
import { CATALOG, getProfile } from '@openkey/devices';
import type { CatalogEntry, CatalogStatus } from '@openkey/devices';
import { SERIAL_PROTOCOLS, createDefaultRegistry } from '@openkey/protocols';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { PageHeader, hex4 } from '../../components/ui.js';
import { Icon } from '../../components/Icon.js';
import { CONTRIBUTE_KEYBOARD_URL } from '../../config.js';
import { MoreButton, useSteps } from '../../components/steps.js';
import { ModelGuide } from './ModelGuide.js';
import { BRANDS, brandOf, catalogText, searcher } from './search.js';

const STATUSES: CatalogStatus[] = [
  'verified',
  'experimental',
  'community',
  'research',
  'unsupported',
];
/** Catalogue rows per step. */
const ROWS = 24;
const FAMILIES = 12;
const LINKS = ['usb', '2.4ghz', 'bluetooth'] as const;
const LINK_LABEL: Record<(typeof LINKS)[number], string> = {
  usb: 'USB',
  '2.4ghz': '2.4 GHz',
  bluetooth: 'Bluetooth',
};
const HARDWARE: [keyof CatalogEntry['hardware'], MessageKey][] = [
  ['rgb', 'compat.hw.rgb'],
  ['perKeyRgb', 'compat.hw.perKey'],
  ['tft', 'compat.hw.tft'],
  ['encoder', 'compat.hw.encoder'],
  ['hallEffect', 'compat.hw.he'],
];

/** Configuration support on a link, from the device definition when one exists. */
function linkConfig(e: CatalogEntry, link: (typeof LINKS)[number]): string | null {
  if (!e.definition) return null;
  return getProfile(e.definition)?.transportModes[link]?.configuration ?? null;
}

const keyOf = (e: CatalogEntry) =>
  `${e.vendorId}-${e.productId}-${e.productName ?? ''}-${e.model}-${e.link}`;

function DeviceRow({ e }: { e: CatalogEntry }) {
  const t = useT();
  const hw = HARDWARE.filter(([k]) => e.hardware[k]);
  const links = LINKS.map((l) => [l, linkConfig(e, l)] as const).filter(
    ([, v]) => v && v !== 'unsupported',
  );
  return (
    <li>
      <h3 className="row-name">
        {e.brand} {e.model}
      </h3>
      <div className="row-text">
        <p>
          <span className="mono">
            {hex4(e.vendorId)}:{hex4(e.productId)}
          </span>
          , {LINK_LABEL[e.link as (typeof LINKS)[number]] ?? e.link}
          {hw.length > 0 && `, ${hw.map(([, label]) => t(label)).join(', ')}`}
        </p>
        {links.length > 0 && (
          <p>
            {t('compat.configures')} {links.map(([l, v]) => `${LINK_LABEL[l]} (${v})`).join(', ')}
          </p>
        )}
        <details>
          <summary>{t('compat.evidence')}</summary>
          <p>{e.evidence}</p>
          <p>
            {t('compat.col.family')}: <code>{e.family}</code>. {e.mcu}
          </p>
        </details>
      </div>
      <span className={`pill row-state cs-${e.status}`}>{t(`compat.status.${e.status}`)}</span>
    </li>
  );
}

/**
 * Compatibility center: what OpenKey supports, one row per board. Every row states OpenKey's own
 * verification state; counts are shown per state and never added up into a single "supported" number. Families
 * that work for any brand (VIA) are shown separately, and so is everything that does not work yet.
 */
export default function Compatibility() {
  const t = useT();
  const [text, setText] = useState(
    () => new URLSearchParams(location.hash.split('?')[1]).get('model') ?? '',
  );
  const q = useDeferredValue(text.trim());
  const [status, setStatus] = useState<CatalogStatus | 'all'>('all');
  const [brand, setBrand] = useState<string>('all');
  const rows = useMemo(() => {
    const match = searcher(q);
    return CATALOG.filter(
      (e) =>
        (status === 'all' || e.status === status) &&
        (brand === 'all' || brandOf(e) === brand) &&
        match(catalogText(e)),
    );
  }, [q, status, brand]);
  const { shown, left, more } = useSteps(rows, ROWS, `${q}|${status}|${brand}`);
  const registry = useMemo(() => createDefaultRegistry(), []);
  const families = [
    ...registry.list().map((p) => ({ id: p.id, name: p.name, m: p.manifest })),
    ...SERIAL_PROTOCOLS.map((p) => ({ id: p.id, name: p.name, m: p.manifest })),
  ];
  const familySteps = useSteps(families, FAMILIES, '');
  const notYet = CATALOG.filter((e) => e.status === 'research' || e.status === 'unsupported');

  return (
    <div className="page">
      <PageHeader title={t('nav.compat')} lead={t('compat.lead')} />

      <label className="search page-search">
        <Icon name="search" />
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('guide.search')}
          aria-label={t('guide.search')}
        />
      </label>

      {!q && (
        <p className="any-brand">
          <strong>{t('compat.anyBrandTitle')}.</strong> {t('compat.anyBrandBody')}
        </p>
      )}

      <ModelGuide q={q} />

      <div className="section-bar">
        <h2 className="section-title">{t('compat.byId')}</h2>
        <span className="small muted" role="status">
          {t('compat.caption', { n: rows.length })}
        </span>
        <select
          aria-label={t('compat.brand')}
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
        >
          <option value="all">{t('compat.all')}</option>
          {BRANDS.map((b) => (
            <option key={b.brand} value={b.brand}>
              {b.brand} ({b.count})
            </option>
          ))}
        </select>
      </div>
      <ul className="state-filter" aria-label={t('compat.filter')}>
        {STATUSES.map((s) => {
          const n = CATALOG.filter((e) => e.status === s).length;
          const on = status === s;
          return (
            <li key={s}>
              <button type="button" aria-pressed={on} onClick={() => setStatus(on ? 'all' : s)}>
                <span className={`pill cs-${s}`}>{t(`compat.status.${s}`)}</span>
                <span className="state-count">{n}</span>
                <span className="small muted">{t(`compat.statusMeans.${s}` as MessageKey)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <ul className="rows">
        {shown.map((e) => (
          <DeviceRow key={keyOf(e)} e={e} />
        ))}
      </ul>
      <MoreButton left={left} onClick={more} />
      {rows.length === 0 && <p className="muted">{t('compat.none')}</p>}

      <section className="page-section" aria-labelledby="not-yet-h">
        <h2 id="not-yet-h" className="section-title">
          {t('compat.notYetTitle', { n: notYet.length })}
        </h2>
        <p className="section-lead">
          {t('compat.notYetLead')}{' '}
          <a href={CONTRIBUTE_KEYBOARD_URL} target="_blank" rel="noopener noreferrer">
            {t('footer.contribute')}
          </a>
        </p>
        <ul className="rows">
          {notYet.map((e) => (
            <li key={keyOf(e)}>
              <h3 className="row-name">
                {e.brand} {e.model}
              </h3>
              <div className="row-text">
                <p>
                  {t(e.status === 'unsupported' ? 'compat.why.unsupported' : 'compat.why.research')}
                </p>
                <p className="mono">
                  {hex4(e.vendorId)}:{hex4(e.productId)}
                </p>
              </div>
              <span className={`pill row-state cs-${e.status}`}>
                {t(`compat.status.${e.status}`)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="page-section" aria-labelledby="fam-h">
        <h2 id="fam-h" className="section-title">
          {t('compat.families')}
        </h2>
        <ul className="rows">
          {familySteps.shown.map((f) => (
            <li key={f.id}>
              <h3 className="row-name">{f.name}</h3>
              <div className="row-text">
                <p>{f.m.verification}</p>
                <p>
                  {t('compat.familyMeta', {
                    units: f.m.verifiedIdentities.length,
                    license: f.m.license,
                    version: f.m.version,
                  })}
                </p>
                {f.m.limitations.length > 0 && (
                  <details>
                    <summary>{t('compat.limitations', { n: f.m.limitations.length })}</summary>
                    <ul>
                      {f.m.limitations.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
              <span className={`pill row-state cs-${f.m.status}`}>
                {t(`compat.status.${f.m.status}`)}
              </span>
            </li>
          ))}
        </ul>
        <MoreButton left={familySteps.left} onClick={familySteps.all} />
      </section>
    </div>
  );
}
