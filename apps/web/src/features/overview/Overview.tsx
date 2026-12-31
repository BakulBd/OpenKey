import { useState } from 'react';
import { ConnectionLimits } from '../shared/ConnectionLimits.js';
import { FEATURES, isMouseDriver, writeDecision } from '@openkey/core';
import type { FeatureId } from '@openkey/core';
import { describeCollections } from '@openkey/hid';
import { useKeyboard } from '../../state/keyboard.js';
import { useNamedLayout } from '../../state/useNamedLayout.js';
import type { DeviceSession, UnknownSession } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import {
  EvidenceBadge,
  KV,
  StatusBadge,
  SupportSummary,
  download,
  hex4,
} from '../../components/ui.js';
import { sessionSupportBundle, supportIssueUrl } from '../../lib/support.js';
import { Icon } from '../../components/Icon.js';
import { KeyboardView } from '../../components/KeyboardView.js';
import { CollectionsTable } from '../shared/CollectionsTable.js';
import { CableGuide } from '../connect/CableGuide.js';
import { ProbeConsent, VerdictCard } from '../shared/VerdictCard.js';
import { ROUTES, routeVisibility } from '../../app/routes.js';
import { href } from '../../app/router.js';
import { linkKey } from '../../state/status.js';
import { bestUiState, isActionable } from '../../state/capability-ui.js';
import type { UiState } from '../../state/capability-ui.js';

export default function Overview() {
  const { session } = useKeyboard();
  if (!session) return null;
  return session.kind === 'device' ? <DeviceOverview s={session} /> : <UnknownDevice s={session} />;
}

function Battery({ s }: { s: DeviceSession }) {
  const t = useT();
  const { read, operation } = useKeyboard();
  const [battery, setBattery] = useState(s.info.battery);
  const [reading, setReading] = useState(false);
  const level = battery?.level;
  const valid = level !== undefined && Number.isInteger(level) && level >= 0 && level <= 100;
  const readable = s.caps.battery.read === 'device';
  if (!valid && !readable) return null;
  const refresh = async () => {
    setReading(true);
    setBattery(await read(t('mouse.battery'), (d) => d.getBattery()));
    setReading(false);
  };
  return (
    <div className="battery-meter">
      <span role="status" aria-live="polite">
        {t('feature.battery')} <strong>{valid ? level + '%' : '—'}</strong>
        {battery?.charging && ' · ' + t('overview.charging')}
      </span>
      {valid && (
        <meter
          min={0}
          max={100}
          low={20}
          optimum={100}
          value={level}
          aria-label={t('feature.battery')}
        />
      )}
      {readable && (
        <button
          type="button"
          className="btn small ghost icon-only"
          aria-label={t('mouse.battery')}
          title={t('mouse.battery')}
          disabled={reading || !!operation}
          onClick={() => void refresh()}
        >
          <Icon name="refresh" size={15} />
        </button>
      )}
    </div>
  );
}

/** Features behind each task; device settings has no route-level features because its page is always shown. */
const TASK_FEATURES: Record<string, FeatureId[]> = {
  'settings-device': [
    'sleep',
    'keyResponse',
    'winLock',
    'altLocks',
    'nKeyRollover',
    'arrowSwap',
    'gameMode',
    'pollingRate',
  ],
};

function UiBadge({ state }: { state: UiState }) {
  const t = useT();
  return <span className={`pill ui-${state}`}>{t(`ui.${state}` as MessageKey)}</span>;
}

/**
 * A keyboard that only reports a generic USB name can be any of several models. Naming it is the
 * owner's call: it is remembered in this browser and nothing is sent to the keyboard.
 */
function ModelChoice({ s }: { s: DeviceSession }) {
  const t = useT();
  const { chooseModel, operation } = useKeyboard();
  const chosen = s.info.chosenModel ?? '';
  return (
    <section className="card receiver-profile" aria-labelledby="model-choice-title">
      <Icon name="keymap" size={28} />
      <div>
        <h2 id="model-choice-title">{t('overview.modelChoice')}</h2>
        <p>{t('overview.modelChoiceHelp', { name: s.info.identity.productName })}</p>
      </div>
      <select
        aria-labelledby="model-choice-title"
        value={chosen}
        disabled={!!operation}
        onChange={(e) => void chooseModel(e.target.value || null)}
      >
        <option value="">{t('overview.modelNone')}</option>
        {s.info.modelChoices!.map((m) => (
          <option key={m.id} value={m.id}>
            {m.model}
          </option>
        ))}
      </select>
    </section>
  );
}

/**
 * Device home: what this keyboard is, what can be done with it (derived from its capabilities, never
 * from a fixed feature list), how sure OpenKey is, then the technical detail for those who want it.
 */
function DeviceOverview({ s }: { s: DeviceSession }) {
  const t = useT();
  const { experimental, status, confirmProfile, operation } = useKeyboard();
  const id = s.info.identity;
  const m = s.manifest;
  const choice = s.info.profileChoice;
  const readOnly = !FEATURES.some((f) => s.caps[f].write);
  // Always the real-hardware policy: the demo simulator allows everything, which says nothing about
  // what a physical keyboard would be allowed to do.
  const ctx = { simulated: false, experimentalEnabled: experimental };
  const tasks = ROUTES.filter(
    (r) =>
      r.section === 'device' &&
      !r.hidden &&
      routeVisibility(r, s.caps, true, true, s.driver) !== 'hide' &&
      !(r.id === 'settings-device' && isMouseDriver(s.driver)) &&
      (r.features ?? TASK_FEATURES[r.id]),
  ).map((r) => ({ r, state: bestUiState(s.caps, (r.features ?? TASK_FEATURES[r.id])!, ctx) }));
  const doable = tasks.filter((x) => isActionable(x.state));
  const notHere = tasks.filter(
    (x) => !isActionable(x.state) && x.state !== 'unknown' && x.state !== 'unsupported',
  );
  const shown = FEATURES.filter((f) => s.caps[f].status !== 'UNKNOWN');
  const board = useNamedLayout() ?? s.driver.getLayout();

  return (
    <div className="page">
      <header className="device-hero">
        <div className="device-title">
          <div>
            <h1>{s.info.model}</h1>
            <p className="lead">{t(status.headline)}</p>
          </div>
          <div className="hero-facts">
            <span>{t(s.demo ? 'mode.simulated' : linkKey(s.info.transport))}</span>
            <Battery s={s} />
          </div>
        </div>
        {board.keys.length > 0 && !isMouseDriver(s.driver) && (
          <div className="device-board">
            <KeyboardView layout={board} label={s.info.model} />
          </div>
        )}
      </header>
      {s.demo && <div className="callout info">{t('overview.demoNote')}</div>}
      {choice && (
        <section className="card receiver-profile" aria-labelledby="receiver-profile-title">
          <Icon name="keymap" size={28} />
          <div>
            <h2 id="receiver-profile-title">
              {t(choice.asks ? 'overview.keyShapes' : 'overview.sharedReceiver')}
            </h2>
            <p>
              {choice.asks
                ? t('overview.keyShapesHelp', { model: choice.model })
                : t('overview.confirmHelp', { model: choice.model })}
            </p>
          </div>
          <button
            type="button"
            className="btn primary"
            disabled={!!operation}
            onClick={() => void confirmProfile()}
          >
            {t(choice.asks ? 'overview.confirmShapes' : 'overview.confirmProfile', {
              model: choice.model,
            })}
          </button>
        </section>
      )}
      {s.info.modelChoices && <ModelChoice s={s} />}
      <ConnectionLimits />

      {(!choice || choice.asks) && (
        <section aria-labelledby="tasks-h" className="tasks-section">
          <h2 id="tasks-h">{t('overview.canDo')}</h2>
          <ul className="tasks">
            {doable.map(({ r, state }) => (
              <li key={r.id}>
                <a className="task" href={href(r.id)}>
                  <Icon name={r.icon} size={22} />
                  <span className="task-body">
                    <strong>{t(r.label)}</strong>
                    <span className="small muted">
                      {t(
                        r.id === 'rgb' && !s.caps.perKeyRgb.write
                          ? 'task.rgbEffects'
                          : (`task.${r.id}` as MessageKey),
                      )}
                    </span>
                  </span>
                  <UiBadge state={state} />
                </a>
              </li>
            ))}
            <li>
              <a className="task" href={href('backup')}>
                <Icon name="backup" size={22} />
                <span className="task-body">
                  <strong>{t('nav.backup')}</strong>
                  <span className="small muted">{t('task.backup')}</span>
                </span>
              </a>
            </li>
          </ul>
          {doable.some((x) => x.state === 'experimental') && (
            <p className="small muted">{t('overview.experimentalExplain')}</p>
          )}
          {notHere.length > 0 && (
            <div className="not-here">
              <h3 className="h-sub">{t('overview.notHere')}</h3>
              <ul className="small">
                {notHere.map(({ r, state }) => (
                  <li key={r.id}>
                    <strong>{t(r.label)}</strong> <UiBadge state={state} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <VerdictCard
        readOnly={readOnly}
        verdict={s.verdict}
        evidence={[...s.fingerprint.explanation, ...s.detection.notes]}
      />

      <details className="card disclosure">
        <summary>
          <h2>{t('overview.capabilities')}</h2>
          <span className="muted small">{t('overview.capCount', { n: shown.length })}</span>
        </summary>
        <div className="table-wrap">
          <table className="tbl caps-table">
            <thead>
              <tr>
                <th scope="col">{t('overview.col.feature')}</th>
                <th scope="col">{t('overview.col.status')}</th>
                <th scope="col">{t('overview.col.access')}</th>
                <th scope="col">{t('overview.col.evidence')}</th>
                <th scope="col">{t('overview.col.writeReal')}</th>
                <th scope="col">{t('overview.col.note')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((f) => {
                const c = s.caps[f];
                const d = writeDecision(c, ctx);
                return (
                  <tr key={f}>
                    <th scope="row">{t(`feature.${f}`)}</th>
                    <td data-label={t('overview.col.status')}>
                      <StatusBadge status={c.status} />
                    </td>
                    <td data-label={t('overview.col.access')}>
                      <SupportSummary s={c} />
                    </td>
                    <td data-label={t('overview.col.evidence')}>
                      <EvidenceBadge value={c.confidence} />
                    </td>
                    <td data-label={t('overview.col.writeReal')}>
                      {c.write ? (
                        <span className={`pill wd-${d.kind}`}>{t(`write.${d.kind}`)}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="small muted" data-label={t('overview.col.note')}>
                      {c.value ?? c.note ?? ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="small muted">
          {t('overview.unknownHidden', { n: FEATURES.length - shown.length })}
        </p>
      </details>

      <details className="card disclosure">
        <summary>
          <h2>{t('overview.technical')}</h2>
        </summary>
        <div className="grid2">
          <KV
            rows={[
              [
                t('overview.vidpid'),
                <code key="v">{`${hex4(id.vendorId)}:${hex4(id.productId)}`}</code>,
              ],
              [t('overview.product'), id.productName],
              [t('overview.manufacturer'), id.manufacturer ?? t('common.unknown')],
              [
                t('overview.firmware'),
                `${s.info.firmware.version ?? t('common.unknown')} (${s.info.firmware.source})`,
              ],
              [t('overview.transport'), t(linkKey(s.info.transport))],
              [t('overview.protocol'), s.info.protocol.name],
            ]}
          />
          <div>
            <KV
              rows={[
                [
                  t('overview.adapterStatus'),
                  <span key="s" className={`pill cs-${m.status}`}>
                    {t(`compat.status.${m.status}`)}
                  </span>,
                ],
                [t('overview.adapterVersion'), m.version],
                [t('overview.inputLinks'), m.transports.input.map((l) => t(linkKey(l))).join(', ')],
                [
                  t('overview.configLinks'),
                  m.transports.configuration.map((l) => t(linkKey(l))).join(', ') ||
                    t('common.none'),
                ],
              ]}
            />
            <p className="small">{m.verification}</p>
            <p className="small muted">{m.safety}</p>
          </div>
        </div>
      </details>
    </div>
  );
}

/**
 * A keyboard nothing can be changed on, for now. The page leads with the one thing that helps: let
 * OpenKey ask the keyboard what it is, plug in the cable, or ask for support. Everything technical is
 * below, closed.
 */
function UnknownDevice({ s }: { s: UnknownSession }) {
  const t = useT();
  const { conn, recentErrors, identify, status } = useKeyboard();
  const id = s.group.identity;
  const next = s.verdict.next;
  const asks = next.kind === 'consent-probe' ? next : null;
  const link = s.group.transportHint;
  const name = id.productName || t('dev.unnamed');
  const bundle = () => sessionSupportBundle(s, conn, recentErrors);
  const helpAdd = (
    <ol className="steps-list">
      <li>
        <button
          type="button"
          className={`btn ${asks || s.cable || s.asked.length ? '' : 'primary'}`}
          onClick={() =>
            download(
              `openkey-diagnostics-${hex4(id.vendorId)}-${hex4(id.productId)}.json`,
              bundle(),
            )
          }
        >
          <Icon name="backup" /> {t('unknown.export')}
        </button>
        <span className="small muted">{t('unknown.exportNote')}</span>
      </li>
      <li>
        <a
          className="btn"
          href={supportIssueUrl(bundle(), 'device-support')}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="github" /> {t('unknown.request')}
        </a>
        <span className="small muted">{t('unknown.requestNote')}</span>
      </li>
    </ol>
  );
  return (
    <div className="page">
      <header className="device-title">
        <div>
          <h1>{name}</h1>
          {!asks && !s.cable && !s.asked.length && <p className="lead">{t(status.headline)}</p>}
        </div>
        <span className="muted">{t(linkKey(link, s.cable))}</span>
      </header>

      {!asks && s.asked.length > 0 ? (
        <>
          <section aria-labelledby="identify-h" className="identify" role="alert">
            <h2 id="identify-h">{t('identify.noAnswer')}</h2>
            <p>{t('identify.noAnswer.d')}</p>
            <button
              type="button"
              className={`btn large ${s.cable ? '' : 'primary'}`}
              disabled={status.mode === 'connecting'}
              onClick={() => void identify()}
            >
              <Icon name="refresh" /> {t('identify.again')}
            </button>
          </section>
          {s.cable ? (
            <CableGuide name={id.productName} link={link} reason={s.cable} />
          ) : (
            <section aria-labelledby="unknown-h" className="split">
              <div>
                <h2 id="unknown-h">{t('identify.report')}</h2>
                <p>{t('identify.report.d')}</p>
              </div>
              {helpAdd}
            </section>
          )}
        </>
      ) : asks ? (
        <section aria-labelledby="identify-h" className="identify">
          <h2 id="identify-h">{t(s.asked.length ? 'consent.titleNext' : 'consent.title')}</h2>
          <ProbeConsent
            next={s.asked.length > 0}
            adapterId={asks.adapterId}
            operations={asks.operations}
            onIdentify={(a) => void identify(a)}
            busy={status.mode === 'connecting'}
          />
          {s.cable && (
            <details className="plain-details">
              <summary>{t('limits.showCable')}</summary>
              <CableGuide name={id.productName} link={link} reason={s.cable} />
            </details>
          )}
        </section>
      ) : s.cable ? (
        <CableGuide name={id.productName} link={link} reason={s.cable} />
      ) : (
        <section aria-labelledby="unknown-h" className="split">
          <div>
            <h2 id="unknown-h">{t('unknown.title')}</h2>
            <p>{t('unknown.body')}</p>
            <p>
              <a href={href('tester')}>{t('cable.now.tester')}</a>
            </p>
          </div>
          {helpAdd}
        </section>
      )}

      <VerdictCard
        verdict={s.verdict}
        evidence={[...s.fingerprint.explanation, ...s.detection.notes]}
      />
      <details className="card disclosure">
        <summary>
          <h2>{t('overview.technical')}</h2>
        </summary>
        <p className="small">
          <strong>{t('unknown.noWrite')}</strong>{' '}
          {s.sentReports > 0
            ? t('unknown.sentSome', { n: s.sentReports })
            : t('unknown.noWriteBody')}
        </p>
        <KV
          rows={[
            [
              t('overview.vidpid'),
              <code key="v">{`${hex4(id.vendorId)}:${hex4(id.productId)}`}</code>,
            ],
            [t('overview.product'), id.productName || '—'],
            [t('overview.manufacturer'), id.manufacturer ?? t('unknown.notExposed')],
            [
              t('overview.firmware'),
              id.release !== undefined ? hex4(id.release) : t('unknown.notExposed'),
            ],
            [t('unknown.interfaces'), String(s.group.interfaces.length)],
          ]}
        />
        {s.reason && (
          <p className="small">
            <strong>{s.reason.title}.</strong> {s.reason.reason}
          </p>
        )}
        {(asks || s.cable) && helpAdd}
        <p>
          <a href={href('lab')}>{t('unknown.lab')}</a> ·{' '}
          <a href={href('doctor')}>{t('connect.doctor')}</a>
        </p>
        <h3>{t('unknown.collections')}</h3>
        <CollectionsTable interfaces={s.group.interfaces} />
        <details className="small">
          <summary>{t('unknown.raw')}</summary>
          <pre className="mono scroll">
            {s.group.interfaces
              .map((i) => describeCollections(i.collections).join('\n'))
              .join('\n\n')}
          </pre>
        </details>
      </details>
    </div>
  );
}
