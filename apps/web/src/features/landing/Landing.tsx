import type { ReactNode } from 'react';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Icon } from '../../components/Icon.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { HeroBoard } from './HeroBoard.js';
import { CableGuide } from '../connect/CableGuide.js';
import { ConnectPanel, DemoPicker, PickHelp } from '../connect/ConnectPanel.js';
import { PlatformGuide } from '../connect/PlatformSetup.js';
import { KeyboardFinder } from '../compat/KeyboardFinder.js';
import { StatusBar } from '../../app/StatusBar.js';
import { Logo } from '../../app/App.js';
import { href } from '../../app/router.js';
import { CONTRIBUTE_KEYBOARD_URL, REPO_URL } from '../../config.js';

const DIRECTORIES: [string, MessageKey][] = [
  ['/brands/', 'landing.dir.brands'],
  ['/keyboards/', 'landing.dir.keyboards'],
  ['/protocols/', 'landing.dir.protocols'],
  ['/guides/bluetooth-or-cable/', 'landing.dir.cable'],
  ['/guides/hall-effect-keyboards/', 'landing.dir.he'],
  ['/guides/linux-keyboard-configurator/', 'landing.dir.linux'],
  ['/guides/via-vial-qmk-zmk/', 'landing.dir.via'],
  ['/guides/typing-practice/', 'landing.dir.typing'],
  ['/guides/keyboard-tester-latency/', 'landing.dir.tester'],
  ['/guides/rgb-macros-tft-screen/', 'landing.dir.rgb'],
];
const FEATURES = ['keymap', 'lighting', 'macros', 'screen', 'switches', 'backup'] as const;

/** A short loop from the gallery; people who asked for less motion get its first picture. */
function Loop({ name }: { name: string }) {
  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={`./anim/${name}-still.gif`} />
      <img src={`./anim/${name}.gif`} width={96} height={96} alt="" loading="lazy" />
    </picture>
  );
}

/** Tools that need no connection: something useful for every visitor, whatever they own. */
function AnyKeyboard() {
  const t = useT();
  return (
    <section aria-labelledby="any-h" className="split">
      <div>
        <h2 id="any-h">{t('landing.any.title')}</h2>
        <p>{t('landing.any.lead')}</p>
      </div>
      <ul className="any-list">
        <li>
          <Loop name="typing-cat" />
          <div>
            <a href={href('typing')}>{t('landing.any.typing')}</a>
            <p>{t('landing.any.typing.d')}</p>
          </div>
        </li>
        <li>
          <Loop name="river-boat" />
          <div>
            <a href={href('gallery')}>{t('landing.any.gallery')}</a>
            <p>{t('landing.any.gallery.d')}</p>
          </div>
        </li>
        <li>
          <span className="any-keys" aria-hidden="true">
            {'QWEASD'.split('').map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>
          <div>
            <a href={href('tester')}>{t('landing.any.tester')}</a>
            <p>{t('landing.any.tester.d')}</p>
          </div>
        </li>
      </ul>
    </section>
  );
}

function Question({ q, children }: { q: MessageKey; children: ReactNode }) {
  const t = useT();
  return (
    <details>
      <summary>
        <h3>{t(q)}</h3>
      </summary>
      <div className="answer">{children}</div>
    </details>
  );
}

/** What people ask before they connect, in their words. */
function Questions() {
  const t = useT();
  const { support, inspect, conn } = useKeyboard();
  return (
    <section aria-labelledby="faq-h" className="split">
      <h2 id="faq-h">{t('faq.title')}</h2>
      <div className="faq">
        <Question q="faq.wireless">
          <p>{t('faq.wireless.a')}</p>
          <a href="/guides/bluetooth-or-cable/">{t('connect.hintMore')}</a>
        </Question>
        <Question q="faq.list">
          <ul>
            <li>{t('connect.trouble.cable')}</li>
            <li>{t('connect.trouble.wired')}</li>
            <li>{t('connect.trouble.busy')}</li>
            <li>{t('connect.trouble.linux')}</li>
          </ul>
          <PlatformGuide defaultOpen={false} />
          <a href={href('doctor')}>{t('connect.doctor')}</a>
        </Question>
        <Question q="faq.browser">
          <p>{t('faq.browser.a')}</p>
        </Question>
        <Question q="faq.safe">
          <p>{t('faq.safe.a')}</p>
        </Question>
        <Question q="faq.private">
          <ul>
            <li>{t('landing.privacy.noAccount')}</li>
            <li>{t('landing.privacy.local')}</li>
            <li>{t('landing.privacy.typing')}</li>
            <li>{t('landing.privacy.permission')}</li>
          </ul>
          <a href={`${REPO_URL}/blob/main/PRIVACY.md`} target="_blank" rel="noopener noreferrer">
            {t('landing.privacyLink')}
          </a>
        </Question>
        <Question q="faq.unsupported">
          <p>{t('faq.unsupported.a')}</p>
          <div className="row wrap">
            <button
              type="button"
              className="btn"
              disabled={!support.available || conn.status !== 'DISCONNECTED'}
              onClick={() => void inspect()}
            >
              <Icon name="search" /> {t('action.inspect')}
            </button>
            <a href={CONTRIBUTE_KEYBOARD_URL} target="_blank" rel="noopener noreferrer">
              {t('footer.contribute')}
            </a>
          </div>
        </Question>
      </div>
    </section>
  );
}

/**
 * The start page works from top to bottom like the visit does: connect (or see why not yet), see
 * what the app edits, check that your keyboard is known, try one without hardware, then answers to
 * what people ask.
 */
export function Landing() {
  const t = useT();
  const { conn, session, cableWait, disconnect, operation } = useKeyboard();

  return (
    <main id="main" className="landing" tabIndex={-1}>
      <header className="landing-top">
        <a className="brand" href={href('home')}>
          <Logo /> OpenKey
        </a>
        <nav aria-label={t('nav.label')} className="landing-nav">
          <a href={href('compat')}>{t('nav.compat')}</a>
          <a href={href('typing')}>{t('nav.typing')}</a>
          <a className="nav-wide" href={href('tester')}>
            {t('nav.tester')}
          </a>
          <a href={href('doctor')}>{t('landing.help')}</a>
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
            <div className="connect-panel">
              <StatusBar />
              <div className="hero-actions">
                <a className="btn primary large" href={href('overview')}>
                  {t('landing.continue')}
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
            <ConnectPanel />
          )}
        </div>
        {cableWait && conn.status === 'DISCONNECTED' && (
          <div className="hero-wide">
            <CableGuide {...cableWait} waiting />
          </div>
        )}
        <PickHelp />
        <HeroBoard />
      </section>

      <KeyboardFinder />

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

      <AnyKeyboard />

      {!session && <DemoPicker />}

      <Questions />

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
