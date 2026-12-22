import { CATALOG } from '@openkey/devices/catalog';
import type { CatalogStatus } from '@openkey/devices/catalog';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Icon } from '../../components/Icon.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { HeroBoard } from './HeroBoard.js';
import { ConnectPanel, ConnectionHelp, DemoPicker } from '../connect/ConnectPanel.js';
import { KeyboardFinder } from '../compat/KeyboardFinder.js';
import { StatusBar } from '../../app/StatusBar.js';
import { Logo } from '../../app/App.js';
import { href } from '../../app/router.js';
import { CONTRIBUTE_KEYBOARD_URL, REPO_URL } from '../../config.js';

const PIPELINE = ['transport', 'discovery', 'detection', 'adapter', 'capabilities', 'ui'] as const;
const DIRECTORIES: [string, MessageKey][] = [
  ['/brands/', 'landing.dir.brands'],
  ['/keyboards/', 'landing.dir.keyboards'],
  ['/protocols/', 'landing.dir.protocols'],
  ['/guides/hall-effect-keyboards/', 'landing.dir.he'],
  ['/guides/linux-keyboard-configurator/', 'landing.dir.linux'],
  ['/guides/via-vial-qmk-zmk/', 'landing.dir.via'],
  ['/guides/keyboard-tester-latency/', 'landing.dir.tester'],
  ['/guides/rgb-macros-tft-screen/', 'landing.dir.rgb'],
];
const FEATURES = ['keymap', 'lighting', 'macros', 'screen', 'backup', 'tester'] as const;
const STATUS_ORDER: CatalogStatus[] = [
  'verified',
  'experimental',
  'community',
  'research',
  'unsupported',
];

/**
 * The start page works from top to bottom like the visit does: see what the app edits, check that
 * your keyboard is known, connect it or open a simulated one, then the details for those who read on.
 */
export function Landing() {
  const t = useT();
  const { support, inspect, conn, session, disconnect, operation } = useKeyboard();
  const busy = conn.status !== 'DISCONNECTED';

  return (
    <main id="main" className="landing" tabIndex={-1}>
      <header className="landing-top">
        <a className="brand" href={href('home')}>
          <Logo /> OpenKey
        </a>
        <nav aria-label={t('nav.label')} className="landing-nav">
          <a href={href('compat')}>{t('nav.compat')}</a>
          <a href={href('tester')}>{t('nav.tester')}</a>
          <a href={href('lab')}>{t('nav.lab')}</a>
          <a className="landing-repo" href={REPO_URL} target="_blank" rel="noopener noreferrer">
            <Icon name="github" size={17} /> GitHub
          </a>
        </nav>
      </header>

      <section className="hero">
        <h1>{t('landing.title')}</h1>
        <div className="hero-start">
          <p className="lead">{t('landing.lead')}</p>
          {session ? (
            <div className="connect-panel compact">
              <StatusBar />
              <div className="hero-actions">
                <a className="btn primary large" href={href('overview')}>
                  {t('nav.overview')}
                </a>
                <button
                  type="button"
                  disabled={!!operation}
                  className="btn large"
                  onClick={() => void disconnect()}
                >
                  {t('action.disconnect')}
                </button>
              </div>
            </div>
          ) : (
            <ConnectPanel compact />
          )}
        </div>
        <HeroBoard />
      </section>

      <KeyboardFinder />

      {!session && (
        <>
          <DemoPicker />
          <ConnectionHelp compact />
        </>
      )}

      <section aria-labelledby="feat-h" className="split">
        <h2 id="feat-h">{t('landing.featuresTitle')}</h2>
        <dl className="feature-list">
          {FEATURES.map((key) => (
            <div key={key}>
              <dt>{t(`landing.feat.${key}`)}</dt>
              <dd>{t(`landing.feat.${key}.d`)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="pipe-h" className="split">
        <div>
          <h2 id="pipe-h">{t('landing.pipelineTitle')}</h2>
          <p>{t('landing.flagship')}</p>
          <table className="status-counts">
            <caption className="small muted">{t('landing.countsNote')}</caption>
            <tbody>
              {STATUS_ORDER.map((s) => (
                <tr key={s}>
                  <th scope="row">
                    <span className={`pill cs-${s}`}>{t(`compat.status.${s}`)}</span>
                  </th>
                  <td className="num">{CATALOG.filter((e) => e.status === s).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <a href={href('compat')} className="btn">
            {t('landing.devices')}
          </a>
        </div>
        <ol className="pipeline">
          {PIPELINE.map((p) => (
            <li key={p}>
              <strong>{t(`landing.pipe.${p}`)}</strong>
              <span>{t(`landing.pipe.${p}.d`)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="own-h" className="split">
        <div>
          <h2 id="own-h">{t('landing.unknownTitle')}</h2>
          <p>{t('landing.unknownBody')}</p>
          <div className="row wrap">
            <button
              type="button"
              className="btn"
              disabled={!support.available || busy}
              onClick={() => void inspect()}
            >
              <Icon name="lab" /> {t('action.inspect')}
            </button>
            <a
              className="btn ghost"
              href={CONTRIBUTE_KEYBOARD_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('footer.contribute')}
            </a>
          </div>
        </div>
        <ol className="pipeline" aria-label={t('landing.contributeTitle')}>
          {([1, 2, 3, 4] as const).map((n) => (
            <li key={n}>
              <span>{t(`landing.contribute.${n}`)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="priv-h" className="split">
        <div>
          <h2 id="priv-h">{t('landing.privacyTitle')}</h2>
          <a href={`${REPO_URL}/blob/main/PRIVACY.md`} target="_blank" rel="noopener noreferrer">
            {t('landing.privacyLink')}
          </a>
        </div>
        <ul className="plain-list">
          <li>{t('landing.privacy.noAccount')}</li>
          <li>{t('landing.privacy.local')}</li>
          <li>{t('landing.privacy.typing')}</li>
          <li>{t('landing.privacy.permission')}</li>
        </ul>
      </section>

      <nav aria-labelledby="dir-h" className="split directories">
        <h2 id="dir-h">{t('landing.dir.title')}</h2>
        <ul>
          {DIRECTORIES.map(([to, label]) => (
            <li key={to}>
              <a href={to}>{t(label)}</a>
            </li>
          ))}
        </ul>
      </nav>
    </main>
  );
}
