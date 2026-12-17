import { VIA_PROFILES } from '@openkey/devices/catalog';
import { useState } from 'react';
import { DEMO_KINDS, useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { Icon } from '../../components/Icon.js';
import { Spinner } from '../../components/ui.js';
import { href } from '../../app/router.js';
import { AccessHelp, PlatformGuide } from './PlatformSetup.js';

type Check = { ok: boolean | null; label: MessageKey; help?: MessageKey };

/** Best-effort platform facts; used only to explain, never to decide what the browser can do. */
function platform(): { mobile: boolean; linux: boolean } {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean; platform?: string } };
  const ua = navigator.userAgent;
  const mobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/i.test(ua);
  const linux =
    /Linux/i.test(nav.userAgentData?.platform ?? navigator.platform ?? '') && !/Android/i.test(ua);
  return { mobile, linux };
}

const STEPS = ['REQUESTING_PERMISSION', 'CONNECTING', 'DETECTING', 'READING', 'READY'] as const;

/**
 * The connection journey in one place: what this browser can do, devices already allowed, progress
 * while a keyboard is identified, and what to do when it fails. Used by the landing page and by any
 * device page opened without a keyboard.
 */
export function ConnectPanel({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const {
    support,
    connect,
    connectDemo,
    inspect,
    conn,
    status,
    accessProblem,
    connectZmk,
    serialAvailable,
  } = useKeyboard();
  const busy = conn.status !== 'DISCONNECTED';
  const failed =
    conn.status === 'DISCONNECTED' && conn.error && conn.error !== 'no device selected'
      ? conn.error
      : null;
  const stepIndex = STEPS.indexOf(
    (conn.status === 'INSPECTING' ? 'DETECTING' : conn.status) as (typeof STEPS)[number],
  );

  return (
    <div className={`connect-panel ${compact ? 'compact' : ''}`}>
      {accessProblem && !busy && <AccessHelp problem={accessProblem} />}
      <div className="hero-actions">
        <button
          type="button"
          className="btn primary large"
          disabled={!support.available || busy}
          onClick={() => void connect()}
        >
          <Icon name="plug" /> {t('action.connect')}
        </button>
        <button
          type="button"
          className="btn large"
          disabled={busy}
          onClick={() => void connectDemo()}
        >
          <Icon name="play" /> {t('action.demo')}
        </button>
        <button
          type="button"
          className="btn ghost large"
          disabled={!support.available || busy}
          onClick={() => void inspect()}
        >
          <Icon name="lab" /> {t('action.inspect')}
        </button>
      </div>
      {serialAvailable && (
        <button
          type="button"
          className="btn ghost small zmk-connect"
          disabled={busy}
          onClick={() => void connectZmk()}
        >
          <Icon name="keymap" /> {t('action.connectZmk')}
        </button>
      )}
      {!compact && <DemoPicker />}

      {status.mode === 'connecting' && (
        <ol className="connect-steps" aria-label={t('connect.progress')}>
          {STEPS.slice(0, 4).map((s, i) => (
            <li key={s} className={i < stepIndex ? 'done' : i === stepIndex ? 'now' : ''}>
              {i === stepIndex ? (
                <Spinner />
              ) : i < stepIndex ? (
                <Icon name="check" size={14} />
              ) : (
                <span className="step-dot" aria-hidden="true" />
              )}
              {t(`connect.step.${s}` as MessageKey)}
            </li>
          ))}
        </ol>
      )}

      {failed && !accessProblem && (
        <div className="callout danger small" role="alert">
          <strong>{t('connect.failed', { error: failed })}</strong> {t('connect.failedHint')}{' '}
          <a href={href('doctor')}>{t('connect.doctor')}</a>
        </div>
      )}

      {!compact && <ConnectionHelp />}
    </div>
  );
}

export function ConnectionHelp({ compact = false }: { compact?: boolean }) {
  const { support, accessProblem, authorized, openAuthorized, conn } = useKeyboard();
  const t = useT();
  const busy = conn.status !== 'DISCONNECTED';
  const p = platform();
  const checks: Check[] = [
    {
      ok: support.available,
      label: support.available ? 'connect.check.webhid' : 'connect.check.noWebhid',
      help: support.available ? undefined : p.mobile ? 'connect.check.mobile' : 'browser.useDemo',
    },
    {
      ok: support.secureContext,
      label: support.secureContext ? 'connect.check.secure' : 'connect.check.insecure',
    },
  ];
  if (p.linux && support.available)
    checks.push({ ok: null, label: 'connect.check.linux', help: 'connect.check.linuxHelp' });
  return (
    <div className="connection-help">
      <ul className="env-checks" aria-label={t('connect.environment')}>
        {checks.map((c) => (
          <li key={c.label} className={c.ok === false ? 'bad' : c.ok ? 'good' : 'note'}>
            <Icon name={c.ok === false ? 'warn' : c.ok ? 'check' : 'info'} size={16} />
            <span>
              {t(c.label)}
              {c.help && <span className="muted"> {t(c.help)}</span>}
            </span>
          </li>
        ))}
      </ul>

      {support.available && !accessProblem && <PlatformGuide defaultOpen={!compact} />}

      {authorized.length > 0 && !busy && (
        <div className="authorized">
          <h2 className="h-sub">{t('connect.authorized')}</h2>
          <ul>
            {authorized.map((d) => (
              <li key={d.key}>
                <span>
                  <strong>{d.productName || t('dev.unnamed')}</strong>{' '}
                  <code className="muted">
                    {d.vendorId.toString(16).toUpperCase().padStart(4, '0')}:
                    {d.productId.toString(16).toUpperCase().padStart(4, '0')}
                  </code>
                </span>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => void openAuthorized(d.key)}
                >
                  {t('connect.open')}
                </button>
              </li>
            ))}
          </ul>
          <p className="small muted">{t('connect.authorizedNote')}</p>
        </div>
      )}

      {!compact && (
        <p className="small muted">
          {t('connect.noDevice')} <a href={href('lab')}>{t('connect.offlineLink')}</a>
        </p>
      )}

      <details className="small">
        <summary>{t('connect.troubleTitle')}</summary>
        <ul>
          <li>{t('connect.trouble.cable')}</li>
          <li>{t('connect.trouble.wired')}</li>
          <li>{t('connect.trouble.linux')}</li>
          <li>{t('connect.trouble.busy')}</li>
          <li>{t('connect.trouble.protected')}</li>
        </ul>
        <a className="btn small" href={href('doctor')}>
          <Icon name="doctor" /> {t('connect.doctor')}
        </a>
      </details>
    </div>
  );
}

export function DemoPicker() {
  const t = useT();
  const { conn, connectDemo } = useKeyboard();
  const [query, setQuery] = useState('');
  const [brand, setBrand] = useState('');
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const search = normalize(query.replace(/0x(?=[a-f0-9]{4})/gi, ''));
  const reset = () => {
    setQuery('');
    setBrand('');
  };
  const demos = DEMO_KINDS.map((kind) => ({
    kind,
    label: t(`demo.${kind}` as MessageKey),
    brand: kind.startsWith('aula-')
      ? 'AULA'
      : kind.startsWith('rk')
        ? 'RK'
        : kind.startsWith('ak') || kind.startsWith('aj')
          ? 'AJAZZ'
          : kind.startsWith('nuphy-')
            ? 'NuPhy'
            : kind === 'cool68' || kind === 'dareu-cool60'
              ? 'Dareu'
              : '',
    id: kind === 'ak820-crs' ? '1A2C:8FFF' : kind,
    detail:
      kind === 'ak820-crs'
        ? '1A2C:8FFF'
        : kind === 'aj139' || kind === 'aj179'
          ? t('demo.pointer')
          : t('demo.keyboard'),
  }));
  const profiles = VIA_PROFILES.map((p) => ({
    kind: `via:${p.id}` as const,
    label: p.name,
    brand: p.brand,
    id: p.id,
    detail: t('demo.layers', { count: p.layers.length }) + ' · ' + p.id,
  }));
  const matches = [...demos, ...profiles].filter(
    (p) =>
      normalize(p.label + p.id).includes(search) || normalize(p.brand + p.label).includes(search),
  );
  const options = matches.filter((p) => !brand || brand === p.brand);
  const brands = [...new Set(['', ...demos.map((d) => d.brand), ...profiles.map((p) => p.brand)])];

  return (
    <section className="demo-picker" aria-label={t('demo.pick')}>
      <div className="row wrap between">
        <div>
          <strong>{t('demo.pick')}</strong>
          <p className="small muted">{t('demo.local')}</p>
        </div>
        <div className="demo-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            aria-label={t('demo.search')}
            placeholder={t('demo.search')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setBrand('');
            }}
          />
        </div>
      </div>
      <div className="tabs small demo-brands" role="group" aria-label={t('demo.filter')}>
        {brands.map((b) => {
          const count = b ? matches.filter((p) => p.brand === b).length : matches.length;
          return (
            <button
              type="button"
              key={b}
              className={brand === b ? 'tab on' : 'tab'}
              hidden={!!b && !count}
              aria-pressed={brand === b}
              onClick={() => setBrand(b)}
            >
              {b || t('demo.all')} <span className="muted">{count}</span>
            </button>
          );
        })}
      </div>
      <span role="status" className="visually-hidden">
        {t('demo.count', { count: options.length })}
      </span>
      <div className="demo-options" key={brand + ':' + query}>
        {options.map(({ kind: k, label, id, brand: maker, detail }) => (
          <button
            key={k}
            title={maker && k.startsWith('via:') ? id + ' · USB · ANSI RGB' : undefined}
            type="button"
            className="chip"
            aria-label={label}
            disabled={conn.status !== 'DISCONNECTED'}
            onClick={() => void connectDemo(k)}
          >
            <span className="demo-icon">
              <Icon
                name={
                  k === 'aj139' || k === 'aj179'
                    ? 'mouse'
                    : k === 'ak820' || k === 'gmk87'
                      ? 'screen'
                      : 'keymap'
                }
                size={19}
              />
            </span>
            <span>
              <strong>{label}</strong>
              <small>{detail}</small>
            </span>
            <Icon name="play" size={14} />
          </button>
        ))}
        {!options.length && (
          <div className="demo-empty">
            <p role="status">{t('demo.noMatches')}</p>
            <button className="btn small" type="button" onClick={reset}>
              {t('demo.reset')}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
