import { useT } from '../../i18n/i18n.js';

export function Missed({ keys }: { keys: readonly string[] }) {
  const t = useT();
  return (
    keys.length > 0 && (
      <p className="type-missed">
        {t('typing.missed')}
        {keys.map((k) => (
          <kbd key={k}>{k}</kbd>
        ))}
      </p>
    )
  );
}
