import { keyboardUsages } from '@openkey/core';
import { useT } from '../../i18n/i18n.js';

/** A key by name, for actions made of whole keys. */
export function KeySelect({
  label,
  value,
  onPick,
}: {
  label: string;
  value: number | undefined;
  onPick: (usage: number) => void;
}) {
  const t = useT();
  return (
    <label className="picker-key">
      <span className="small muted">{label}</span>
      <select value={value ?? ''} onChange={(e) => onPick(Number(e.target.value))}>
        <option value="" disabled>
          {t('keymap.chooseKey')}
        </option>
        {keyboardUsages().map((k) => (
          <option key={k.usage} value={k.usage}>
            {k.name}
          </option>
        ))}
      </select>
    </label>
  );
}
