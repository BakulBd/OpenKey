import { useEditorRead } from '../shared/useEditorRead.js';
import { useEffect, useRef, useState } from 'react';
import {
  PER_KEY_PATTERNS,
  createHistory,
  canRedo,
  canUndo,
  deepEqual,
  generatePerKeyPattern,
  hexToRgb,
  isAvailable,
  pushHistory,
  redo,
  rgbToHex,
  undo,
} from '@openkey/core';
import type { History, PerKeyPatternId, PerKeyRgb, Transaction } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useNamedLayout } from '../../state/useNamedLayout.js';
import { useT } from '../../i18n/i18n.js';
import { Card, Field, SourceNote } from '../../components/ui.js';
import { KeyboardView } from '../../components/KeyboardView.js';
import { Icon } from '../../components/Icon.js';
import { ChangeBar, useChangeTracking } from '../../components/ChangeBar.js';
import { WriteGateNote } from '../shared/WriteGateNote.js';
import { afterRead, afterWrite } from './per-key-history.js';

/** Minimum time between per-key writes: each one rewrites a table in the keyboard's flash. */
const WRITE_COOLDOWN_MS = 3000;

const onBoard = (colors: PerKeyRgb, index: number) => colors[index] ?? { r: 0, g: 0, b: 0 };

export function PerKeyStudio() {
  const t = useT();
  const { device, read, apply, gate } = useKeyboard();
  const [h, setH] = useState<History<PerKeyRgb> | null>(null);
  const [brush, setBrush] = useState('#4f7cff');
  const [accent, setAccent] = useState('#ff3b81');
  const [cooling, setCooling] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const source = device?.caps.perKeyRgb.read;
  const readable = source !== 'none';
  const layout = useNamedLayout();
  const lights = layout
    ? layout.keys.map((k) => k.light).filter((n): n is number => n !== null)
    : [];
  // Compare only LEDs that exist on this layout: the firmware table has spare entries.
  const onLayout = (c: PerKeyRgb) => Object.fromEntries(lights.map((l) => [l, onBoard(c, l)]));
  const changed = h
    ? lights.filter((l) => !deepEqual(onBoard(h.present, l), onBoard(h.applied, l))).length
    : 0;
  const track = useChangeTracking('perkey', ['perKeyRgb'], changed);

  const pending = useEditorRead<PerKeyRgb>(
    t('perkey.read'),
    (d) => (readable ? d.getPerKeyRgb() : Promise.resolve({})),
    (colors) => setH(createHistory(colors)),
    changed > 0,
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!device || !layout) return null;
  if (!h) return pending;
  const caps = device.caps.perKeyRgb;
  const g = gate('perKeyRgb');

  // Some keyboards have key colours but no effects that OpenKey can set.
  const catalog = isAvailable(device.caps.rgb) ? device.driver.getRgbEffects() : null;
  const shared = !!catalog?.keysShareColor;

  const paint = (light: number | null, click = false) => {
    if (light === null) return;
    const color = hexToRgb(brush);
    const same = deepEqual(h.present[light], color);
    if (!shared) {
      if (!same) setH(pushHistory(h, { ...h.present, [light]: color }));
      return;
    }
    // Keys that are only on or off: a click on a lit key turns it off, a new colour goes to all.
    if (same && !click) return;
    const off = { r: 0, g: 0, b: 0 };
    const lit = lights.filter((l) => !deepEqual(onBoard(h.present, l), off));
    const next = Object.fromEntries([...lit, light].map((l) => [l, color]));
    setH(pushHistory(h, { ...h.present, ...next, ...(same ? { [light]: off } : {}) }));
  };

  const applyPattern = (pattern: PerKeyPatternId) => {
    const generated = generatePerKeyPattern(layout, pattern, hexToRgb(brush), hexToRgb(accent));
    setH(pushHistory(h, { ...h.present, ...generated }));
  };

  const doApply = async () => {
    const tx: Transaction<PerKeyRgb> = {
      label: t('perkey.apply'),
      acknowledged: caps.acknowledged ?? true,
      apply: (c) => device.driver.setPerKeyRgb(c),
      normalize: onLayout,
      ...(caps.read === 'device' ? { readbackFromDevice: () => device.driver.getPerKeyRgb() } : {}),
    };
    const r = await apply('perKeyRgb', tx, h.applied, h.present);
    track.record(r);
    if (r && (r.outcome === 'VERIFIED' || r.outcome === 'SENT_UNVERIFIED'))
      setH((current) => afterWrite(current, h));
    if (r && caps.safety !== 'SAFE_VOLATILE') {
      setCooling(true);
      timer.current = setTimeout(() => setCooling(false), WRITE_COOLDOWN_MS);
    }
  };

  return (
    <>
      <div className="row wrap between">
        <SourceNote
          source={
            device.caps.perKeyRgb.read === 'device'
              ? 'device'
              : device.caps.perKeyRgb.read === 'mirror'
                ? 'mirror'
                : 'local'
          }
        />
        <WriteGateNote gate={g} />
      </div>
      <Card>
        <div className="toolbar" role="toolbar" aria-label={t('perkey.tools')}>
          <Field label={t('perkey.brush')}>
            <input type="color" value={brush} onChange={(e) => setBrush(e.target.value)} />
          </Field>
          {!shared && (
            <Field label={t('perkey.accent')}>
              <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
            </Field>
          )}
          <button
            type="button"
            className="btn small"
            onClick={() =>
              setH(pushHistory(h, Object.fromEntries(lights.map((l) => [l, hexToRgb(brush)]))))
            }
          >
            {t('perkey.fill')}
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() =>
              setH(pushHistory(h, Object.fromEntries(lights.map((l) => [l, { r: 0, g: 0, b: 0 }]))))
            }
          >
            {t('perkey.clear')}
          </button>
          <span className="toolbar-sep" aria-hidden="true" />
          <button
            type="button"
            className="btn ghost icon-only"
            disabled={!canUndo(h)}
            onClick={() => setH(undo(h))}
            aria-label={t('common.undo')}
            title={t('common.undo')}
          >
            <Icon name="undo" />
          </button>
          <button
            type="button"
            className="btn ghost icon-only"
            disabled={!canRedo(h)}
            onClick={() => setH(redo(h))}
            aria-label={t('common.redo')}
            title={t('common.redo')}
          >
            <Icon name="redo" />
          </button>
          {source === 'device' && (
            <button
              type="button"
              className="btn ghost small"
              disabled={changed > 0}
              title={changed > 0 ? t('perkey.readDisabled') : undefined}
              onClick={() =>
                void read(t('perkey.read'), (d) => d.getPerKeyRgb()).then(
                  (c) => c && setH((current) => afterRead(current, h, c)),
                )
              }
            >
              {t('perkey.readNow')}
            </button>
          )}
        </div>
        {!shared && (
          <div className="toolbar" role="group" aria-label={t('perkey.patterns')}>
            <span className="small muted">{t('perkey.patterns')}</span>
            {PER_KEY_PATTERNS.filter(
              (p) => p !== 'gaming-wasd' || layout.keys.some((k) => k.usage),
            ).map((p) => (
              <button
                key={p}
                type="button"
                className="btn small ghost"
                onClick={() => applyPattern(p)}
              >
                <span
                  className={`pattern-sample sample-${p}`}
                  aria-hidden="true"
                  style={{ color: brush, backgroundColor: accent }}
                />
                {t(`perkey.pattern.${p}`)}
              </button>
            ))}
          </div>
        )}
        <p className="small muted">{t('perkey.help')}</p>
        {caps.note && <p className="small muted">{caps.note}</p>}
        {catalog?.capsLockTurnsWhite && <p className="small muted">{t('rgb.capsLock')}</p>}
        <KeyboardView
          scrollHint={t('kb.scrollHint')}
          layout={layout}
          label={t('perkey.boardLabel')}
          fill={(k) =>
            k.light !== null && h.present[k.light] ? rgbToHex(h.present[k.light]!) : undefined
          }
          locked={(k) => k.light === null}
          highlight={(k) =>
            k.light !== null && !deepEqual(onBoard(h.present, k.light), onBoard(h.applied, k.light))
          }
          saved={track.saved}
          onKey={(k) => paint(k.light, true)}
          onKeyDrag={(k) => paint(k.light)}
        />
      </Card>
      <ChangeBar
        status={track.status}
        count={changed}
        verifies={caps.read === 'device'}
        canApply={caps.write && g.decision.kind !== 'blocked' && !cooling}
        busy={track.busy}
        blockedReason={
          g.decision.kind === 'blocked'
            ? g.decision.reason
            : cooling
              ? t('perkey.cooldown')
              : undefined
        }
        onDiscard={() => {
          setH(pushHistory(h, { ...h.applied }));
          track.discarded();
        }}
        onApply={() => void doApply()}
        applyLabel={t('perkey.applyN', { n: changed })}
      />
    </>
  );
}
