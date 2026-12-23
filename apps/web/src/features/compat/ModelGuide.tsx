import { OTHER_MAKERS, VIA_PROFILES } from '@openkey/devices/catalog';
import { href } from '../../app/router.js';
import { useKeyboard } from '../../state/keyboard.js';
import { useEffect, useMemo, useState } from 'react';
import type { ViaBoard } from '@openkey/devices/via-index';
import { MODEL_GUIDE } from '@openkey/devices/guide';
import type { GuideEntry, RevisionStatus } from '@openkey/devices/guide';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { MoreButton, useSteps } from '../../components/steps.js';
import { LEVEL_CLASS } from './levels.js';
import { guideText, profileText, revisionsFor, searcher, viaText } from './search.js';

const GROUPS: GuideEntry['group'][] = ['bangladesh', 'asia', 'via', 'gaming', 'enthusiast'];
const REV_CLASS: Record<RevisionStatus, string> = {
  verified: 'cs-verified',
  community: 'cs-community',
  'read-only': 'cs-experimental',
  research: 'cs-research',
  none: 'cs-unsupported',
};

const PER_GROUP = 6;
const VIA_SHOWN = 24;
const CODES_NAMED = 6;

function GuideRow({ e, q }: { e: GuideEntry; q: string }) {
  const t = useT();
  const revisions = q ? revisionsFor(e, searcher(q)) : (e.revisions ?? []);
  // Boards without a brand share an entry; a search names the ones it found.
  const codes = [...new Set(revisions.map((r) => r.name.split(', ')[0]))];
  const name =
    e.brand !== OTHER_MAKERS
      ? `${e.brand} ${e.model}`
      : codes.length <= CODES_NAMED
        ? codes.join(', ')
        : e.model;
  return (
    <li>
      <h4 className="row-name">{name}</h4>
      <div className="row-text">
        <p>{e.note}</p>
        {revisions.length > 0 && (
          <details className="revisions">
            <summary>{t('guide.revisions', { n: revisions.length })}</summary>
            <div className="table-wrap">
              <table className="tbl small">
                <thead>
                  <tr>
                    <th>{t('guide.rev.name')}</th>
                    <th>{t('guide.rev.chip')}</th>
                    <th>{t('guide.rev.ids')}</th>
                    <th>{t('guide.rev.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {revisions.map((r) => (
                    <tr key={`${r.name}|${r.chip}`}>
                      <td>
                        {r.name}
                        {r.tell && <div className="muted">{r.tell}</div>}
                      </td>
                      <td>{r.chip}</td>
                      <td>
                        {r.ids.length ? (
                          r.ids.map((i) => (
                            <code key={i} className="id-chip">
                              {i}
                            </code>
                          ))
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className={`pill ${REV_CLASS[r.status]}`}>
                          {t(`guide.rev.st.${r.status}` as MessageKey)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted">{t('guide.rev.note')}</p>
          </details>
        )}
      </div>
      <span className={`pill row-state ${LEVEL_CLASS[e.level]}`}>
        {t(`guide.level.${e.level}` as MessageKey)}
      </span>
    </li>
  );
}

function GuideGroup({ group, list, q }: { group: string; list: GuideEntry[]; q: string }) {
  const t = useT();
  // Without a search the groups stay short; every match of a search is shown.
  const { shown, left, all } = useSteps(list, q ? list.length : PER_GROUP, q);
  return (
    <div>
      <h3 className="guide-group">{t(`guide.group.${group}` as MessageKey)}</h3>
      <ul className="rows">
        {shown.map((e) => (
          <GuideRow key={`${e.brand}-${e.model}`} e={e} q={q} />
        ))}
      </ul>
      <MoreButton left={left} onClick={all} />
    </div>
  );
}

/** "Is my keyboard supported?" by model name, grouped by market, for the page's search text. */
export function ModelGuide({ q }: { q: string }) {
  const t = useT();
  const { conn, connectDemo } = useKeyboard();
  const match = useMemo(() => searcher(q), [q]);
  const builtins = VIA_PROFILES.filter((p) => match(profileText(p)));
  // The VIA index (~80 KB) loads with this page only, not with the app.
  const [viaBoards, setViaBoards] = useState<readonly ViaBoard[] | null>(null);
  const [viaFailed, setViaFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void import('@openkey/devices/via-index').then(
      (m) => live && setViaBoards(m.VIA_BOARDS),
      () => live && setViaFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  const viaHits = useMemo(
    () => (viaBoards && q.length > 1 ? viaBoards.filter((b) => match(viaText(b))) : []),
    [q, match, viaBoards],
  );
  const hits = MODEL_GUIDE.filter((e) => match(guideText(e)));
  return (
    <section className="page-section model-guide" aria-labelledby="guide-h">
      <h2 id="guide-h" className="section-title">
        {t('guide.title')}
      </h2>
      <p className="section-lead">{t('guide.lead')}</p>
      {builtins.length > 0 && (
        <details className="revisions" key={String(!!q)} open={!!q}>
          <summary>{t('guide.builtins', { n: builtins.length })}</summary>
          <p className="small muted">{t('guide.builtinNote')}</p>
          <ul className="rows">
            {builtins.map((p) => (
              <li key={p.id}>
                <h3 className="row-name">{p.name}</h3>
                <div className="row-text">
                  <p>
                    <span className="mono">{p.id}</span>,{' '}
                    {t('guide.specs', { keys: p.keys, layers: p.layers.length })}
                    {p.encoderSlot !== null && ', ' + t('guide.knob')}
                    {p.magnetic && ', ' + t('nav.actuation') + ', ' + t('act.rt')}
                  </p>
                </div>
                {conn.status === 'DISCONNECTED' && (
                  <button
                    className="link-button row-state"
                    type="button"
                    onClick={async () => {
                      await connectDemo(`via:${p.id}`);
                      location.hash = href('keymap');
                    }}
                  >
                    {t('guide.simulate')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {GROUPS.map((g) => {
        const list = hits.filter((e) => e.group === g);
        if (!list.length) return null;
        return <GuideGroup key={g} group={g} list={list} q={q} />;
      })}
      {viaHits.length > 0 && (
        <div>
          <h3 className="guide-group">
            {t('guide.viaMatches', { n: viaHits.length, total: viaBoards?.length ?? 0 })}
          </h3>
          <ul className="rows">
            {viaHits.slice(0, VIA_SHOWN).map((b) => (
              <li key={b.id}>
                <h4 className="row-name">{b.name}</h4>
                <div className="row-text">
                  <p>
                    <span className="mono">{b.id}</span>, {b.vendor}. {t('guide.viaNote')}
                  </p>
                </div>
                <span className="pill row-state cs-experimental">{t('guide.level.via')}</span>
              </li>
            ))}
          </ul>
          {viaHits.length > VIA_SHOWN && (
            <p className="small muted">{t('guide.viaMore', { n: viaHits.length - VIA_SHOWN })}</p>
          )}
        </div>
      )}
      {hits.length === 0 && viaHits.length === 0 && builtins.length === 0 && (
        <p className="small" role="status">
          {t(viaBoards ? 'guide.none' : viaFailed ? 'guide.viaFailed' : 'guide.viaLoading')}
        </p>
      )}
      {viaBoards && (
        <p className="small muted">
          {t('guide.viaCount', { n: viaBoards.length.toLocaleString() })}
        </p>
      )}
    </section>
  );
}
