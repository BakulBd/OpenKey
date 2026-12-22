import { VIA_PROFILES } from '@openkey/devices/catalog';
import { useState } from 'react';
import { DEMO_KINDS } from '../../state/demo-kinds.js';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { Icon } from '../../components/Icon.js';
import { BoardOutline } from './BoardOutline.js';
import { MoreButton, useSteps } from '../../components/steps.js';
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
    connectSerial,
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
      </div>
      <div className="more-ways">
        <button
          type="button"
          className="link-button"
          disabled={!support.available || busy}
          onClick={() => void inspect()}
        >
          {t('action.inspect')}
        </button>
        {serialAvailable && (
          <button
            type="button"
            className="link-button"
            disabled={busy}
            onClick={() => void connectSerial()}
          >
            {t('action.connectSerial')}
          </button>
        )}
      </div>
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

type Tag = 'screen' | 'he' | 'perKey' | 'rgb' | 'knob' | 'layers' | 'mouse' | 'split' | 'wireless';
const TAG_KEY: Record<Tag, MessageKey> = {
  screen: 'compat.hw.tft',
  he: 'compat.hw.he',
  perKey: 'compat.hw.perKey',
  rgb: 'compat.hw.rgb',
  knob: 'compat.hw.encoder',
  layers: 'landing.feat.keymap',
  mouse: 'demo.pointer',
  split: 'demo.split',
  wireless: 'demo.wireless',
};
/** Brand filter and what each demo is worth opening for. */
const DEMO_INFO: Record<(typeof DEMO_KINDS)[number], [brand: string, ...tags: Tag[]]> = {
  ak820: ['AJAZZ', 'screen', 'perKey', 'knob'],
  'ak820-crs': ['AJAZZ', 'wireless'],
  'ajazz-generic': ['AJAZZ', 'perKey', 'layers'],
  'ak680-max': ['AJAZZ', 'he', 'perKey', 'layers'],
  'rk-c87he': ['Royal Kludge', 'he', 'perKey', 'layers'],
  'mad68-he': ['MADLIONS', 'he', 'perKey', 'layers'],
  gmk87: ['Zuoya', 'screen', 'rgb'],
  cool68: ['Dareu', 'he', 'perKey', 'layers'],
  via: ['', 'layers', 'rgb'],
  vial: ['', 'layers', 'rgb'],
  zmk: ['', 'split', 'layers'],
  'keyboardio-model-100': ['Keyboardio', 'split', 'layers'],
  'dygma-defy': ['Dygma', 'split', 'layers'],
  hmk: ['', 'he', 'layers'],
  'dareu-cool60': ['Dareu', 'rgb'],
  'drunkdeer-a75': ['DrunkDeer', 'he', 'perKey'],
  'nuphy-air60he': ['NuPhy', 'he', 'perKey'],
  'monsgeek-fun60': ['MonsGeek', 'he', 'rgb', 'layers'],
  'aula-win60he': ['AULA', 'he', 'perKey', 'layers'],
  'logitech-g810': ['Logitech', 'perKey'],
  'alienware-aw410k': ['Alienware', 'perKey'],
  'cherry-mx3s': ['Cherry', 'perKey'],
  'roccat-vulcan': ['Roccat', 'perKey'],
  'fnatic-streak': ['Fnatic', 'perKey'],
  'mountain-everest': ['Mountain', 'perKey'],
  'corsair-k100': ['Corsair', 'perKey', 'layers'],
  'cooler-master-mk750': ['Cooler Master', 'perKey'],
  'hyperx-origins-60': ['HyperX', 'perKey'],
  'hyte-keeb-tkl': ['HYTE', 'perKey'],
  'endorfy-omnis': ['Endorfy', 'perKey'],
  'asus-azoth': ['ASUS', 'perKey', 'layers'],
  lamparray: ['', 'perKey'],
  razer: ['Razer', 'perKey', 'layers'],
  aj139: ['AJAZZ', 'mouse'],
  aj179: ['AJAZZ', 'mouse', 'rgb'],
  'aula-f75': ['AULA', 'rgb', 'layers'],
  'aula-f99-usb': ['AULA', 'rgb', 'layers'],
  'aula-f99-bt': ['AULA', 'wireless', 'perKey', 'layers'],
  'aula-f87s': ['AULA', 'perKey', 'layers'],
  'rk-r75': ['Royal Kludge', 'perKey', 'knob', 'layers'],
  rk61: ['Royal Kludge', 'perKey', 'layers'],
  mk870: ['FL Esports', 'perKey', 'layers'],
};
/** Demos per step; the first ones cover every kind of editor. */
const STEP = 12;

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
  const demos = DEMO_KINDS.map((kind) => {
    const [maker, ...tags] = DEMO_INFO[kind];
    return {
      kind,
      label: t(`demo.${kind}`),
      brand: maker,
      id: kind === 'ak820-crs' ? '1A2C:8FFF' : kind,
      tags,
      usb: '',
    };
  });
  const profiles = VIA_PROFILES.map((p) => ({
    kind: `via:${p.id}` as const,
    label: p.name,
    brand: p.brand,
    id: p.id,
    tags: [
      ...(p.hallEffect ? (['he'] as const) : (['layers'] as const)),
      ...(p.encoderSlot !== null ? (['knob'] as const) : []),
    ] as Tag[],
    usb: p.id,
  }));
  const matches = [...demos, ...profiles].filter(
    (p) =>
      normalize(p.label + p.id).includes(search) || normalize(p.brand + p.label).includes(search),
  );
  const options = matches.filter((p) => !brand || brand === p.brand);
  const { shown, left, all } = useSteps(options, STEP, `${brand}:${query}`);
  const counts = new Map<string, number>();
  for (const p of [...demos, ...profiles]) counts.set(p.brand, (counts.get(p.brand) ?? 0) + 1);
  // A brand with one demo is found by search; a filter for it would only add noise.
  const brands = [
    '',
    ...[...counts]
      .filter(([b, n]) => b && n > 1)
      .sort((a, b) => b[1] - a[1])
      .map(([b]) => b),
  ];

  return (
    <section className="demo-picker" aria-label={t('demo.pick')}>
      <div className="section-head">
        <div>
          <h2>{t('demo.pick')}</h2>
          <p className="muted">{t('demo.local')}</p>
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
        {shown.map(({ kind: k, label, tags, usb }) => (
          <button
            key={k}
            title={usb ? `${usb} · USB` : undefined}
            type="button"
            className="demo"
            aria-label={label}
            disabled={conn.status !== 'DISCONNECTED'}
            onClick={() => void connectDemo(k)}
          >
            <BoardOutline kind={k} mouse={tags.includes('mouse')} />
            <strong>{label}</strong>
            <small>
              {[...tags.slice(0, 2).map((tag) => t(TAG_KEY[tag])), usb].filter(Boolean).join(' · ')}
            </small>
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
      <MoreButton left={left} onClick={all} />
    </section>
  );
}
