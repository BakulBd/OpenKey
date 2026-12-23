import type { DetectionVerdict, ProbeOperation } from '@openkey/protocols';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { EvidenceBadge } from '../../components/ui.js';
import { Icon } from '../../components/Icon.js';
import { linkKey } from '../../state/status.js';
import { CONTRIBUTE_KEYBOARD_URL } from '../../config.js';

/**
 * What OpenKey concluded about a device and the one safe thing to do next. Reasons, conflicts and
 * unknowns come from the detection layer verbatim, so the card never says more than the evidence.
 * Closed by default: the page around it already says in plain words what can be done.
 */
export function VerdictCard({
  verdict,
  onIdentify,
  busy = false,
  readOnly = false,
  open = false,
  evidence,
}: {
  verdict: DetectionVerdict;
  /** Detection evidence lines ("Detected because…"), shown collapsed. */
  evidence?: string[];
  /** Offered only for a live device; offline analysis cannot run a handshake. */
  onIdentify?: (adapterId: string) => void;
  busy?: boolean;
  readOnly?: boolean;
  open?: boolean;
}) {
  const t = useT();
  const k = verdict.kind;
  const next = verdict.next;
  return (
    <details className="card disclosure" open={open}>
      <summary>
        <h2 id="verdict-h">{t('verdict.title')}</h2>
      </summary>
      <div className="verdict-head">
        <span className={`pill vd-${k.toLowerCase()}`}>{t(`verdict.${k}` as MessageKey)}</span>
        {/* A simulator answers like firmware, so its detection confidence would read as hardware evidence. */}
        {k !== 'SIMULATED' && (
          <span className={`pill dc-${verdict.confidence.toLowerCase()}`}>
            {t(`detect.${verdict.confidence}` as MessageKey)}
          </span>
        )}
        <span
          className={`pill ${verdict.writeEligible && !readOnly ? 'wd-experimental' : 'wd-blocked'}`}
        >
          {readOnly
            ? t('status.READ_ONLY')
            : verdict.writeEligible
              ? t('verdict.configurable')
              : t('verdict.notConfigurable')}
        </span>
      </div>
      <p>{t(`verdict.${k}.lead` as MessageKey)}</p>
      {/* For a simulator the lead already says everything the reason would. */}
      {k !== 'SIMULATED' && (
        <ul className="verdict-list">
          {verdict.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {verdict.conflicts.length > 0 && (
        <>
          <h3 className="h-sub">{t('verdict.conflicts')}</h3>
          <ul className="verdict-list conflicts">
            {verdict.conflicts.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}
      {evidence && evidence.length > 0 && (
        <details className="small">
          <summary>{t('verdict.evidence')}</summary>
          <ul className="explain">
            {evidence.map((line, i) => (
              <li key={i} className={line.startsWith('•') ? 'sub' : ''}>
                {line.replace(/^•\s*/, '')}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details className="small">
        <summary>{t('verdict.unknowns', { n: verdict.unknowns.length })}</summary>
        <ul className="verdict-list">
          {verdict.unknowns.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      </details>
      <h3 className="h-sub">{t('verdict.next')}</h3>
      {next.kind === 'consent-probe' ? (
        <ProbeConsent
          adapterId={next.adapterId}
          operations={next.operations}
          onIdentify={onIdentify}
          busy={busy}
        />
      ) : next.kind === 'connect-device' ? (
        <p>{t('verdict.next.connect', { adapter: next.adapterId })}</p>
      ) : next.kind === 'switch-transport' ? (
        <p>
          {t('verdict.next.transport', {
            links: next.transports.map((l) => t(linkKey(l))).join(', '),
          })}
        </p>
      ) : next.kind === 'configure' ? (
        <p>{t(readOnly ? 'verdict.next.readOnly' : 'verdict.next.configure')}</p>
      ) : (
        <p>
          {t('verdict.next.contribute')}{' '}
          <a href={CONTRIBUTE_KEYBOARD_URL} target="_blank" rel="noopener noreferrer">
            {t('verdict.next.guide')}
          </a>
        </p>
      )}
    </details>
  );
}

/**
 * One question in plain words and one button. Exactly what the identification handshake sends stays
 * one click away, because agreeing should not need a table, but checking should be possible.
 */
export function ProbeConsent({
  adapterId,
  operations,
  onIdentify,
  busy,
  next = false,
}: {
  adapterId: string;
  operations: ProbeOperation[];
  /** An earlier question had no known answer; this one is for another kind of keyboard. */
  next?: boolean;
  onIdentify?: (adapterId: string) => void;
  busy: boolean;
}) {
  const t = useT();
  return (
    <div className="consent">
      <p>{t(next ? 'consent.bodyNext' : 'consent.body')}</p>
      {onIdentify && (
        <button
          type="button"
          className="btn primary large"
          disabled={busy}
          onClick={() => onIdentify(adapterId)}
        >
          <Icon name="search" /> {t(next ? 'consent.allowNext' : 'consent.allow')}
        </button>
      )}
      <details className="plain-details">
        <summary>{t('consent.details', { n: operations.length })}</summary>
        <div className="table-wrap">
          <table className="tbl small caps-table">
            <caption className="small muted">
              {t('consent.adapter', { adapter: adapterId })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('consent.col.op')}</th>
                <th scope="col">{t('consent.col.collection')}</th>
                <th scope="col">ID</th>
                <th scope="col">{t('consent.col.bytes')}</th>
                <th scope="col">{t('consent.col.effect')}</th>
                <th scope="col">{t('overview.col.evidence')}</th>
                <th scope="col">{t('consent.col.purpose')}</th>
              </tr>
            </thead>
            <tbody>
              {operations.map((o, i) => (
                <tr key={i}>
                  <td>
                    {o.op === 'feature-set' || o.op === 'output'
                      ? t('consent.sends', { op: o.op })
                      : t('consent.reads', { op: o.op })}
                  </td>
                  <td data-label={t('consent.col.collection')}>{o.collection}</td>
                  <td data-label="ID">{o.reportId}</td>
                  <td className="hex" data-label={t('consent.col.bytes')}>
                    {o.payloadPrefix ? `${o.payloadPrefix} …` : '—'}
                  </td>
                  <td data-label={t('consent.col.effect')}>
                    {t(`consent.effect.${o.effect}` as MessageKey)}
                  </td>
                  <td data-label={t('overview.col.evidence')}>
                    <EvidenceBadge value={o.evidence} />
                  </td>
                  <td className="small" data-label={t('consent.col.purpose')}>
                    {o.purpose}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="small muted">{t('consent.never')}</p>
    </div>
  );
}
