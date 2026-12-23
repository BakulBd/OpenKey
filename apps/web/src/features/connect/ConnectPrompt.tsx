import { LayoutTeacher, isLearnable } from '../rgb/LayoutTeacher.js';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { CableGuide } from './CableGuide.js';
import { ConnectPanel, DemoPicker, PickHelp } from './ConnectPanel.js';
import type { RouteDef } from '../../app/routes.js';

/**
 * Shown on device pages when nothing is connected. A keyboard that just left Bluetooth for the cable
 * finds the guide where it was, now at its last step.
 */
export function ConnectPrompt() {
  const t = useT();
  const { cableWait, conn } = useKeyboard();
  if (cableWait && conn.status === 'DISCONNECTED')
    return (
      <div className="page">
        <h1>{cableWait.name || t('dev.unnamed')}</h1>
        <CableGuide {...cableWait} waiting />
      </div>
    );
  return (
    <div className="page connect-page">
      <header>
        <h1>{t('connect.title')}</h1>
        <p className="lead">{t('connect.lead')}</p>
      </header>
      <ConnectPanel />
      <PickHelp />
      <DemoPicker />
    </div>
  );
}

/** An old link or a bookmark led to a page the connected keyboard has nothing for. */
export function NotOnThisKeyboard({ route, open }: { route: RouteDef; open: readonly RouteDef[] }) {
  const t = useT();
  const { device } = useKeyboard();
  return (
    <div className="page narrow">
      <h1>{t(route.label)}</h1>
      <p className="lead">
        {t('missing.body', { model: device?.info.model ?? t('dev.unnamed') })}{' '}
        {device?.driver.protocolId === 'qmk-via' && t('missing.layout')}
      </p>
      <h2 className="h3">{t('missing.open')}</h2>
      <nav className="chips wrap" aria-label={t('missing.open')}>
        {open.map((r) => (
          <a key={r.id} className="chip" href={`#/${r.id}`}>
            {t(r.label)}
          </a>
        ))}
      </nav>
    </div>
  );
}

/** A device page for hardware that exists but whose protocol is not reverse-engineered yet. */
export function ResearchNeeded({ route }: { route: RouteDef }) {
  const t = useT();
  const { device } = useKeyboard();
  const notes = (route.features ?? [])
    .map((f) => device?.caps[f])
    .filter((s) => s?.note)
    .map((s) => s!.note!);
  return (
    <div className="page narrow">
      <div className="card">
        <h1>{t(route.label)}</h1>
        <div className="callout info">
          <strong>{t('research.title')}</strong>
          <p>{t('research.body')}</p>
          {notes.map((n) => (
            <p key={n} className="small">
              {n}
            </p>
          ))}
        </div>
        <a className="btn small" href="#/lab">
          {t('research.lab')}
        </a>
      </div>
      {route.id === 'rgb' && isLearnable(device?.driver) && <LayoutTeacher />}
    </div>
  );
}
