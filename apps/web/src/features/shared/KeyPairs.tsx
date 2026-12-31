import { useEffect, useState } from 'react';
import { usageName } from '@openkey/core';
import type { FeatureId, KeyboardDriver } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { Card, Field } from '../../components/ui.js';

const MODES = ['last-input', 'neutral', 'key-a', 'key-b'] as const;
type PairMode = (typeof MODES)[number];
const MODE_LABEL = {
  'last-input': 'act.socd.last',
  neutral: 'act.socd.neutral',
  'key-a': 'act.socd.first',
  'key-b': 'act.socd.second',
} as const;

interface PairSetting {
  a: number;
  b: number;
  mode: PairMode;
}
interface PairHost {
  /** False on boards of a family that has pairs in general. */
  readonly socdPairs?: boolean;
  /** Where the keyboard has fewer than all four. */
  readonly socdModes?: readonly PairMode[];
  /** Absent when the keyboard cannot report its pairs. */
  getSocdPairs?: () => Promise<PairSetting[]>;
  setSocdPair?: (a: number, b: number, mode: PairMode | 'off') => Promise<void>;
}

export const hasKeyPairs = (d: KeyboardDriver): boolean => {
  const host = d as unknown as PairHost;
  return !!host.setSocdPair && host.socdPairs !== false;
};

/** HID usages of the two pairs most games use. */
const A_D = [0x04, 0x07] as const;
const W_S = [0x1a, 0x16] as const;

/** Two opposite keys and what counts while both are down (SOCD, "Snap Tap"). */
export function KeyPairs({
  feature,
  onChanged,
}: {
  feature: FeatureId;
  /** A pair changes the key map and the second key's switch settings: the open editor reads again. */
  onChanged?: () => void;
}) {
  const t = useT();
  const { device, apply, gate } = useKeyboard();
  const host = device?.driver as unknown as PairHost;
  const [pairs, setPairs] = useState<PairSetting[] | null>(null);
  const [keys, setKeys] = useState<readonly [number, number]>(A_D);
  const [mode, setMode] = useState<PairMode>('last-input');

  useEffect(() => {
    let active = true;
    void host.getSocdPairs?.().then(
      (p) => active && setPairs(p),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [host]);

  if (!device) return null;
  const usages = [
    ...new Set(
      device.driver
        .getLayout()
        .keys.filter((k) => k.slot >= 0 && k.usage >= 0x04 && k.usage < 0xe8)
        .map((k) => k.usage),
    ),
  ].sort((a, b) => a - b);
  const name = (usage: number) => usageName(0x07, usage);
  const blocked = gate(feature).decision.kind === 'blocked';

  // Pairs the keyboard cannot report are only what OpenKey sent: showing them is not a check.
  const remembered = device.caps.socd.read === 'mirror';

  const write = async (a: number, b: number, next: PairMode | 'off') => {
    const r = await apply(
      feature,
      {
        label: t(next === 'off' ? 'act.socd.remove' : 'act.socd.apply'),
        acknowledged: true,
        apply: () => host.setSocdPair!(a, b, next),
        ...(host.getSocdPairs && !remembered
          ? {
              readbackFromDevice: async () => {
                const now = await host.getSocdPairs!();
                setPairs(now);
                const found = now.find((p) => [p.a, p.b].includes(a) && [p.a, p.b].includes(b));
                return { a, b, mode: found?.mode ?? ('off' as const) };
              },
            }
          : {}),
      },
      undefined,
      { a, b, mode: next },
    );
    if (r && (r.outcome === 'VERIFIED' || r.outcome === 'SENT_UNVERIFIED')) {
      if (remembered) setPairs((await host.getSocdPairs?.()) ?? null);
      onChanged?.();
    }
  };

  return (
    <Card title={t('act.socd')}>
      <p className="small muted">{t('act.socd.text')}</p>
      {pairs && pairs.length > 0 && (
        <ul className="pair-list">
          {pairs.map((p) => (
            <li key={`${p.a}-${p.b}`} className="row wrap between">
              <span>
                <strong>
                  {name(p.a)} + {name(p.b)}
                </strong>{' '}
                <span className="small muted">{t(MODE_LABEL[p.mode])}</span>
              </span>
              <button
                type="button"
                className="btn ghost small"
                disabled={blocked}
                onClick={() => void write(p.a, p.b, 'off')}
              >
                {t('act.socd.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="chips wrap pair-chips" role="group" aria-label={t('act.socd.pair')}>
        <button type="button" className="chip" onClick={() => setKeys(A_D)}>
          {t('act.socd.ad')}
        </button>
        <button type="button" className="chip" onClick={() => setKeys(W_S)}>
          {t('act.socd.ws')}
        </button>
      </div>
      <div className="form-grid">
        {([0, 1] as const).map((i) => (
          <Field key={i} label={t(i ? 'act.socd.key2' : 'act.socd.key1')}>
            <select
              value={keys[i]}
              onChange={(e) => {
                const usage = Number(e.target.value);
                setKeys(i ? [keys[0], usage] : [usage, keys[1]]);
              }}
            >
              {usages.map((u) => (
                <option key={u} value={u}>
                  {name(u)}
                </option>
              ))}
            </select>
          </Field>
        ))}
        <Field label={t('act.socd.mode')}>
          <select value={mode} onChange={(e) => setMode(e.target.value as PairMode)}>
            {(host.socdModes ?? MODES).map((m) => (
              <option key={m} value={m}>
                {t(MODE_LABEL[m])}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <button
        type="button"
        className="btn small"
        disabled={blocked || keys[0] === keys[1]}
        onClick={() => void write(keys[0], keys[1], mode)}
      >
        {t('act.socd.apply')}
      </button>
    </Card>
  );
}
