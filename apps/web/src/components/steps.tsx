import { useState } from 'react';
import { useT } from '../i18n/i18n.js';

/**
 * Shows a long list in steps. Hundreds of cards at once made the compatibility page about
 * 190,000 px tall on a phone. A changed `resetKey` (search text, filter) starts from the top again.
 */
export function useSteps<T>(items: readonly T[], step: number, resetKey: string) {
  const [state, setState] = useState({ key: resetKey, count: step });
  const count = state.key === resetKey ? state.count : step;
  return {
    shown: items.slice(0, count),
    left: Math.max(0, items.length - count),
    more: () => setState({ key: resetKey, count: count + step }),
    all: () => setState({ key: resetKey, count: items.length }),
  };
}

export function MoreButton({ left, onClick }: { left: number; onClick: () => void }) {
  const t = useT();
  if (!left) return null;
  return (
    <button type="button" className="btn more-button" onClick={onClick}>
      {t('common.showMore', { n: left })}
    </button>
  );
}
