import { useMemo, useState } from 'react';
import { MODIFIER_BITS, actionsEqual, keycodeCatalog, searchKeycodes } from '@openkey/core';
import type {
  KeyAction,
  KeyActionKind,
  KeycodeEntry,
  KeycodeGroup,
  MacroPlayMode,
} from '@openkey/core';
import { useT } from '../../i18n/i18n.js';
import { Icon } from '../../components/Icon.js';
import { DynamicKeystroke } from './DynamicKeystroke.js';
import { KeySelect } from './KeySelect.js';

const GROUPS: KeycodeGroup[] = [
  'letters',
  'digits',
  'function',
  'navigation',
  'editing',
  'modifiers',
  'punctuation',
  'numpad',
  'media',
  'system',
  'mouse',
  'shortcuts',
  'layers',
  'special',
];

/** What the web drivers start with: left Ctrl while held, after a fifth of a second. */
const HOLD_START = { kind: 'tap-hold', hold: 0xe0, ms: 200 } as const;

/**
 * Searchable action picker. Only action kinds the active adapter can encode are offered, so a choice
 * here can never fail at write time for being unsupported. Keycode names are HID legends; group names
 * and controls are translated.
 */
export function KeyPicker({
  value,
  onChange,
  kinds,
  canAssign,
  macroSlots,
  playModes,
  query,
  onQuery,
  specials = [],
  layerCount = 2,
  dynamicMm,
  ownUsage = 0,
}: {
  value: KeyAction;
  onChange: (a: KeyAction) => void;
  kinds: readonly KeyActionKind[];
  /** Whether the keyboard can store this one action; everything of `kinds` when left out. */
  canAssign?: (action: KeyAction) => boolean;
  macroSlots: number;
  /** How a key of this keyboard can play a macro. */
  playModes: readonly MacroPlayMode[];
  query: string;
  onQuery: (q: string) => void;
  /** Firmware functions the driver offers as `special` actions (QMK Transparent, lighting keys …). */
  specials?: readonly { code: number; label: string }[];
  /** Layer keys are offered for layers that exist. */
  layerCount?: number;
  /** Travel of the switches, where a key can be a dynamic keystroke. */
  dynamicMm?: number | undefined;
  /** HID usage of the key being edited. */
  ownUsage?: number;
}) {
  const t = useT();
  const [group, setGroup] = useState<KeycodeGroup | 'all'>('all');
  const entries = useMemo<KeycodeEntry[]>(
    () => [
      ...keycodeCatalog().filter((e) => e.action.kind !== 'layer' || e.action.layer < layerCount),
      ...specials.map((s) => ({
        id: `sp-${s.code}`,
        action: { kind: 'special' as const, code: s.code, label: s.label },
        name: s.label,
        group: 'special' as const,
        aliases: ['special', 'qmk'],
      })),
    ],
    [specials, layerCount],
  );
  const offered = useMemo(
    () => entries.filter((e) => kinds.includes(e.action.kind) && (canAssign?.(e.action) ?? true)),
    [entries, kinds, canAssign],
  );
  const supported = useMemo(() => searchKeycodes(query, offered), [query, offered]);
  const groups = useMemo(() => GROUPS.filter((g) => offered.some((e) => e.group === g)), [offered]);
  const results = group === 'all' ? supported : supported.filter((e) => e.group === group);
  const hidden = searchKeycodes(query, entries).length - supported.length;
  // A box stays off where the keyboard cannot store the key together with that modifier.
  const mods =
    value.kind === 'keyboard'
      ? Object.entries(MODIFIER_BITS).map(([name, bit]) => {
          const next = { ...value, modifiers: value.modifiers ^ bit };
          return {
            name,
            on: (value.modifiers & bit) !== 0,
            allowed: canAssign?.(next) ?? true,
            next,
          };
        })
      : [];

  return (
    <div className="picker">
      <label className="search">
        <Icon name="search" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={t('keymap.searchPlaceholder')}
          aria-label={t('keymap.searchPlaceholder')}
        />
      </label>
      <div className="chips" role="group" aria-label={t('keymap.groups')}>
        {(['all', ...groups] as const).map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={group === g}
            className={`chip ${group === g ? 'on' : ''}`}
            onClick={() => setGroup(g)}
          >
            {t(`keygroup.${g}`)}
          </button>
        ))}
      </div>
      <ul className="key-results" aria-label={t('keymap.results')}>
        {results.slice(0, 160).map((e) => {
          const on = actionsEqual(e.action, value);
          return (
            <li key={e.id}>
              <button
                type="button"
                className={`key-result ${on ? 'on' : ''}`}
                aria-pressed={on}
                onClick={() => onChange(e.action)}
              >
                <span>{e.name}</span>
                {e.qmk && <code className="muted">{e.qmk}</code>}
              </button>
            </li>
          );
        })}
        {results.length === 0 && <li className="muted small key-empty">{t('keymap.noResults')}</li>}
      </ul>
      {hidden > 0 && <p className="small muted">{t('keymap.hiddenUnsupported', { n: hidden })}</p>}

      {mods.some((m) => m.on || m.allowed) && value.kind === 'keyboard' && (
        <fieldset className="mods">
          <legend>{t('keymap.modifiers')}</legend>
          {mods.map(({ name, on, allowed, next }) => (
            <label key={name} className="check">
              <input
                type="checkbox"
                checked={on}
                disabled={!on && !allowed}
                onChange={() => onChange(next)}
              />
              {name}
            </label>
          ))}
        </fieldset>
      )}

      {kinds.includes('tap-hold') && (
        <fieldset className="macro-bind">
          <legend>{t('keymap.tapHold')}</legend>
          <div className="row wrap">
            <KeySelect
              label={t('keymap.tapKey')}
              value={value.kind === 'tap-hold' ? value.tap : undefined}
              onPick={(tap) =>
                onChange({ ...(value.kind === 'tap-hold' ? value : HOLD_START), tap })
              }
            />
            {value.kind === 'tap-hold' && (
              <>
                <KeySelect
                  label={t('keymap.holdKey')}
                  value={value.hold}
                  onPick={(hold) => onChange({ ...value, hold })}
                />
                <label className="picker-key">
                  <span className="small muted">{t('keymap.holdMs', { ms: value.ms })}</span>
                  <input
                    type="range"
                    min={10}
                    max={1000}
                    step={10}
                    value={value.ms}
                    onChange={(e) => onChange({ ...value, ms: Number(e.target.value) })}
                  />
                </label>
              </>
            )}
          </div>
          <p className="small muted">{t('keymap.tapHoldHint')}</p>
        </fieldset>
      )}

      {kinds.includes('key-toggle') && (
        <fieldset className="macro-bind">
          <legend>{t('keymap.onOff')}</legend>
          <KeySelect
            label={t('keymap.onOffKey')}
            value={value.kind === 'key-toggle' ? value.usage : undefined}
            onPick={(usage) => onChange({ kind: 'key-toggle', usage })}
          />
          <p className="small muted">{t('keymap.onOffHint')}</p>
        </fieldset>
      )}

      {dynamicMm !== undefined && kinds.includes('dynamic') && (
        <DynamicKeystroke value={value} onChange={onChange} maxMm={dynamicMm} own={ownUsage} />
      )}

      {macroSlots > 0 && kinds.includes('macro') && (
        <fieldset className="macro-bind">
          <legend>{t('keymap.macro')}</legend>
          <div className="row wrap">
            <select
              aria-label={t('keymap.macroSlot')}
              value={value.kind === 'macro' ? value.index : ''}
              onChange={(e) =>
                onChange({
                  kind: 'macro',
                  index: Number(e.target.value),
                  mode: value.kind === 'macro' ? value.mode : 'once',
                  repeat: value.kind === 'macro' ? value.repeat : 0,
                })
              }
            >
              <option value="" disabled>
                {t('keymap.macroPick')}
              </option>
              {Array.from({ length: macroSlots }, (_, i) => (
                <option key={i} value={i}>
                  {t('macros.slot', { n: i + 1 })}
                </option>
              ))}
            </select>
            {value.kind === 'macro' && (playModes.length > 1 || value.mode !== playModes[0]) && (
              <select
                aria-label={t('keymap.macroMode')}
                value={value.mode}
                onChange={(e) => {
                  const mode = e.target.value as MacroPlayMode;
                  // Playing a number of times starts at two; once has a mode of its own.
                  const repeat = mode === 'repeat' ? Math.max(2, value.repeat) : value.repeat;
                  onChange({ ...value, mode, repeat });
                }}
              >
                {[...new Set([...playModes, value.mode])].map((mode) => (
                  <option key={mode} value={mode}>
                    {t(`keymap.mode.${mode}`)}
                  </option>
                ))}
              </select>
            )}
            {value.kind === 'macro' && value.mode === 'repeat' && (
              <input
                type="number"
                min={1}
                max={255}
                aria-label={t('keymap.repeat')}
                value={value.repeat || 1}
                onChange={(e) => onChange({ ...value, repeat: Number(e.target.value) })}
              />
            )}
          </div>
          <p className="small muted">{t('keymap.macroLocal')}</p>
        </fieldset>
      )}
    </div>
  );
}
