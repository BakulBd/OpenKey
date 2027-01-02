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
import { currentOs, isMobileOs } from '../../lib/platform.js';
import { AccessHelp, PlatformGuide } from './PlatformSetup.js';
import { CableSteps } from './CableGuide.js';

const STEPS = ['REQUESTING_PERMISSION', 'CONNECTING', 'DETECTING', 'READING', 'READY'] as const;
/** Endings that are not failures: the list was closed, or the keyboard was unplugged. */
const QUIET = new Set(['no device selected', 'unplugged']);

/**
 * The connection journey in one place: one clear button (or, in a browser that cannot reach a
 * keyboard, what to do instead), keyboards already allowed, progress while one is identified, and
 * help right under the button when the browser's list did not have it.
 */
export function ConnectPanel() {
  const t = useT();
  const {
    support,
    authorized,
    openAuthorized,
    connect,
    connectDemo,
    inspect,
    conn,
    status,
    pickMiss,
    accessProblem,
    connectSerial,
    serialAvailable,
  } = useKeyboard();
  const busy = conn.status !== 'DISCONNECTED';
  const failed = !busy && conn.error && !QUIET.has(conn.error) ? conn.error : null;
  const stepIndex = STEPS.indexOf(
    (conn.status === 'INSPECTING' ? 'DETECTING' : conn.status) as (typeof STEPS)[number],
  );
  // A keyboard this browser already knows opens without the list.
  const [known, ...others] = authorized.filter((d) => !d.cable);
  const name = (d: { productName: string }) => d.productName || t('dev.unnamed');

  return (
    <div className="connect-panel">
      {accessProblem && !busy && <AccessHelp problem={accessProblem} />}
      {!support.available && <BrowserHelp />}
      <div className="hero-actions">
        {known && (
          <button
            type="button"
            className="btn primary large"
            disabled={busy}
            onClick={() => void openAuthorized(known.key)}
          >
            <Icon name="plug" />
            <span className="clip">{t('connect.openNamed', { name: name(known) })}</span>
          </button>
        )}
        {support.available && (
          <button
            type="button"
            className={`btn large ${known ? '' : 'primary'}`}
            disabled={busy}
            onClick={() => void connect({ inline: true })}
          >
            {!known && <Icon name="plug" />} {t(known ? 'connect.another' : 'action.connect')}
          </button>
        )}
        <button
          type="button"
          className={`btn large ${support.available ? '' : 'primary'}`}
          disabled={busy}
          onClick={() => void connectDemo()}
        >
          <Icon name="play" /> {t('action.demo')}
        </button>
      </div>

      {status.mode === 'connecting' && (
        <ol className="connect-steps" aria-label={t('connect.progress')}>
          {STEPS.slice(0, 4).map((s, i) => (
            <li
              key={s}
              aria-current={i === stepIndex ? 'step' : undefined}
              className={i < stepIndex ? 'done' : i === stepIndex ? 'now' : ''}
            >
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

      {!busy && others.length > 0 && (
        <ul className="authorized" aria-label={t('connect.authorized')}>
          {others.map((d) => (
            <li key={d.key}>
              <strong>{name(d)}</strong>
              <button
                type="button"
                className="btn small"
                aria-label={t('connect.openNamed', { name: name(d) })}
                onClick={() => void openAuthorized(d.key)}
              >
                {t('connect.open')}
              </button>
            </li>
          ))}
        </ul>
      )}

      {support.available && !busy && !accessProblem && !failed && (
        <>
          {!pickMiss && (
            <p className="connect-hint">
              {t('connect.hint')} <a href="/guides/bluetooth-or-cable/">{t('connect.hintMore')}</a>
            </p>
          )}
          <details className="plain-details">
            <summary>{t('connect.more')}</summary>
            <ul className="link-list">
              <li>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => void inspect({ inline: true })}
                >
                  {t('action.inspect')}
                </button>
                <span>{t('action.inspect.d')}</span>
              </li>
              {serialAvailable && (
                <li>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void connectSerial()}
                  >
                    {t('action.connectSerial')}
                  </button>
                  <span>{t('action.connectSerial.d')}</span>
                </li>
              )}
              <li>
                <a href={href('doctor')}>{t('connect.doctor')}</a>
                <span>{t('connect.doctor.d')}</span>
              </li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

/** Right after the browser's list was closed without a choice: why it may be missing, and what to do. */
export function PickHelp() {
  const t = useT();
  const { pickMiss, cableWait, session, conn, accessProblem, inspect } = useKeyboard();
  if (!pickMiss || cableWait || session || accessProblem || conn.status !== 'DISCONNECTED')
    return null;
  return (
    <section className="pick-help" aria-labelledby="pick-h">
      <h2 id="pick-h">{t('connect.troubleTitle')}</h2>
      <CableSteps action="cable.again" primary={false} />
      <p>
        {t('connect.stillMissing')}{' '}
        <button
          type="button"
          className="link-button"
          onClick={() => void inspect({ inline: true })}
        >
          {t('action.inspect')}
        </button>{' '}
        · <a href={href('doctor')}>{t('connect.doctor')}</a>
      </p>
      {currentOs() === 'linux' && <PlatformGuide defaultOpen={false} />}
    </section>
  );
}

/** For a phone, an http address or a browser without keyboard access: where to go instead. */
function BrowserHelp() {
  const t = useT();
  const { support } = useKeyboard();
  const [copied, setCopied] = useState(false);
  const kind = isMobileOs(currentOs()) ? 'phone' : support.secureContext ? 'browser' : 'insecure';
  const secure = `https://${location.host}${location.pathname}`;
  return (
    <div className="callout warn browser-help" role="note">
      <strong>{t(`browser.${kind}`)}</strong>
      <p>{t(`browser.${kind}.d`)}</p>
      {kind === 'insecure' ? (
        <a href={secure}>{secure}</a>
      ) : (
        <button
          type="button"
          className="btn small"
          onClick={() =>
            void navigator.clipboard?.writeText(location.origin + location.pathname).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          <Icon name={copied ? 'check' : 'copy'} size={15} />{' '}
          {t(copied ? 'lab.report.copied' : 'browser.copyLink')}
        </button>
      )}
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
  'ak980-v2-pro': ['AJAZZ', 'screen', 'perKey', 'knob'],
  'ak820-max-he': ['AJAZZ', 'he', 'rgb'],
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
  'drunkdeer-a75': ['DrunkDeer', 'he', 'perKey', 'layers'],
  'drunkdeer-g65': ['DrunkDeer', 'he', 'perKey', 'layers'],
  'nuphy-air60he': ['NuPhy', 'he', 'perKey', 'layers'],
  'nuphy-air75-v3': ['NuPhy', 'layers', 'rgb', 'knob'],
  'monsgeek-fun60': ['MonsGeek', 'he', 'perKey', 'layers'],
  'attack-shark-x68he': ['Attack Shark', 'he', 'perKey', 'layers'],
  'akko-5075b-plus': ['Akko', 'perKey', 'layers', 'knob'],
  'epomaker-rt100': ['Epomaker', 'perKey', 'layers', 'knob'],
  'aula-win60he': ['AULA', 'he', 'perKey'],
  'aula-win60-se': ['AULA', 'he', 'perKey', 'layers'],
  'gmmk-pro': ['Glorious', 'layers', 'knob'],
  'gmmk2-65': ['Glorious', 'layers'],
  'gmmk2-96': ['Glorious', 'layers'],
  'gmmk-numpad': ['Glorious', 'layers', 'knob'],
  'gmmk3-100': ['Glorious', 'layers', 'knob'],
  'gmmk3-75': ['Glorious', 'layers', 'knob'],
  'gmmk3-pro-65': ['Glorious', 'layers', 'knob'],
  'gmmk3-pro-wireless-75': ['Glorious', 'layers', 'knob'],
  'gmbk-75': ['Glorious', 'layers', 'knob'],
  'gmmk-eternal-96': ['Glorious', 'layers'],
  'sdcx-hcy-k006': ['SDINNOVATION', 'rgb', 'perKey', 'layers', 'knob'],
  'sdcx-k009': ['SDINNOVATION', 'rgb', 'perKey', 'layers', 'knob'],
  'sdcx-sd014-k007': ['SDINNOVATION', 'rgb', 'perKey', 'layers', 'knob'],
  'sdcx-sd-k4': ['SDINNOVATION', 'rgb', 'perKey', 'layers'],
  'glra-k6-n1': ['G-LRA', 'rgb', 'perKey', 'layers', 'knob'],
  'bequiet-light-mount': ['be quiet!', 'rgb', 'perKey', 'knob'],
  'aula-hero68': ['AULA', 'he', 'perKey', 'layers'],
  'lofree-flow-lite': ['Lofree', 'layers'],
  'arbiter-polar-65': ['Arbiter Studio', 'he', 'rgb', 'layers'],
  'niz-atom66': ['NiZ', 'perKey', 'layers'],
  'nzxt-function': ['NZXT', 'rgb'],
  'anne-pro-2': ['Obinslab', 'perKey'],
  'redragon-k552': ['Redragon', 'perKey', 'layers'],
  'ajazz-ak680-v3': ['AJAZZ', 'he', 'perKey', 'layers'],
  'chilkey-slice75': ['Chilkey', 'he', 'perKey', 'layers'],
  'razer-huntsman-v3': ['Razer', 'he', 'perKey'],
  'skyloong-gk61': ['Skyloong', 'perKey', 'layers'],
  'skyloong-gk64': ['Skyloong', 'perKey', 'layers'],
  'zuoya-he30': ['Zuoya', 'he', 'perKey', 'layers'],
  'mchose-jet75': ['MCHOSE', 'he', 'perKey'],
  'kreo-hive-75': ['Kreo', 'rgb', 'perKey'],
  'ajazz-ak992-rgb': ['AJAZZ', 'rgb', 'perKey', 'knob'],
  'everglide-ae64': ['Everglide', 'he', 'rgb', 'layers'],
  'steelseries-apex-pro-mini': ['SteelSeries', 'he', 'perKey'],
  'redragon-k686-receiver': ['Redragon', 'rgb', 'wireless'],
  'gcome-raven68': ['G-COME', 'he', 'perKey', 'layers'],
  'hhkb-hybrid-jis': ['HHKB', 'layers'],
  'redragon-k617': ['Redragon', 'rgb', 'perKey'],
  'machenike-k500': ['Machenike', 'perKey'],
  'hhkb-studio': ['HHKB', 'layers'],
  'mchose-ace68-air3': ['MCHOSE', 'he', 'perKey', 'layers'],
  'redragon-k721wrb': ['Redragon', 'he', 'rgb', 'knob'],
  'logitech-g810': ['Logitech', 'perKey'],
  'alienware-aw410k': ['Alienware', 'perKey'],
  'cherry-mx3s': ['Cherry', 'perKey'],
  'roccat-vulcan': ['Roccat', 'perKey'],
  'fnatic-streak': ['Fnatic', 'perKey'],
  'mountain-everest': ['Mountain', 'perKey'],
  'corsair-k100': ['Corsair', 'perKey', 'layers'],
  'cooler-master-mk750': ['Cooler Master', 'perKey'],
  'hyperx-origins-60': ['HyperX', 'perKey'],
  'corsair-k55-xt': ['Corsair', 'perKey'],
  'cougar-700k': ['Cougar', 'perKey'],
  'steelseries-apex3': ['SteelSeries', 'rgb'],
  'msi-gk30': ['MSI', 'rgb'],
  'cooler-master-mk721': ['Cooler Master', 'perKey'],
  'evga-z20': ['EVGA', 'perKey'],
  'lenovo-k500': ['Lenovo', 'perKey'],
  'skyloong-gk104': ['Skyloong', 'perKey'],
  'red-square-keyrox': ['Red Square', 'perKey'],
  'gaizhonggai-68': ['GaiZhongGai', 'perKey'],
  'hyte-keeb-tkl': ['HYTE', 'perKey'],
  'endorfy-omnis': ['ENDORFY', 'perKey'],
  'endorfy-thock-75-wireless': ['ENDORFY', 'perKey', 'knob'],
  'endorfy-thock-v2': ['ENDORFY', 'perKey', 'knob', 'layers'],
  'endorfy-celeris': ['ENDORFY', 'perKey', 'layers'],
  'asus-azoth': ['ASUS', 'perKey', 'layers'],
  lamparray: ['', 'perKey'],
  razer: ['Razer', 'perKey', 'layers'],
  aj139: ['AJAZZ', 'mouse'],
  aj179: ['AJAZZ', 'mouse', 'rgb'],
  'aula-f75': ['AULA', 'perKey', 'layers', 'knob'],
  'aula-f87-pro': ['AULA', 'perKey', 'layers'],
  'aula-f99-usb': ['AULA', 'perKey', 'layers'],
  'aula-f99-pro': ['AULA', 'perKey', 'layers', 'knob'],
  'aula-f99-max': ['AULA', 'screen', 'perKey'],
  'aula-mini60-he-pro': ['AULA', 'he', 'perKey'],
  'leobog-amg65': ['LEOBOG', 'screen', 'perKey', 'knob'],
  'aula-f108': ['AULA', 'perKey', 'layers'],
  'aula-f99-bt': ['AULA', 'wireless', 'perKey', 'layers'],
  'aula-f87s': ['AULA', 'perKey', 'layers'],
  'rk-r75': ['Royal Kludge', 'perKey', 'knob', 'layers'],
  rk61: ['Royal Kludge', 'perKey', 'layers'],
  ak650: ['AJAZZ', 'screen', 'perKey', 'layers'],
  aks075: ['AJAZZ', 'screen', 'perKey', 'layers'],
  'aula-f75-max': ['AULA', 'screen', 'perKey', 'knob'],
  'aula-ea75-max': ['AULA', 'screen', 'perKey', 'knob'],
  'epomaker-th99-iso': ['Epomaker', 'perKey', 'layers'],
  'epomaker-th108': ['Epomaker', 'perKey', 'layers'],
  'epomaker-g84-pro': ['Epomaker', 'screen', 'perKey', 'knob'],
  'feker-galaxy80': ['Feker', 'perKey', 'layers'],
  'mechlands-vibe99': ['Mechlands', 'screen', 'perKey', 'layers'],
  mk870: ['FL Esports', 'perKey', 'layers'],
};
/** Demos per step; the first ones cover every kind of editor. A phone shows two to a row. */
const STEP = matchMedia('(max-width: 600px)').matches ? 6 : 12;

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
