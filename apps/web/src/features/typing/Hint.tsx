import { href } from '../../app/router.js';
import { useT } from '../../i18n/i18n.js';
import { layoutName } from './keys.js';
import type { LayoutId } from './keys.js';
import type { TypingHint } from './useTypist.js';

/** Why right keys come out wrong, with the way out next to it. Keeps its line free, so nothing jumps. */
export function Hint({
  hint,
  onLayout,
}: {
  hint: TypingHint | null;
  onLayout: (id: LayoutId) => void;
}) {
  const t = useT();
  return (
    <p className="type-hint small" role="status">
      {hint?.kind === 'caps' && t('typing.hint.caps')}
      {hint?.kind === 'alphabet' && t('typing.hint.alphabet')}
      {hint?.kind === 'layout' && (
        <>
          {t('typing.hint.layout', { layout: layoutName(hint.layout) })}{' '}
          <button type="button" className="link-button" onClick={() => onLayout(hint.layout)}>
            {t('typing.hint.layout.use')}
          </button>
        </>
      )}
      {hint?.kind === 'bounce' && (
        <>
          {t('typing.hint.bounce', { key: hint.key })}{' '}
          <a href={href('tester')}>{t('typing.hint.bounce.test')}</a>
        </>
      )}
    </p>
  );
}
