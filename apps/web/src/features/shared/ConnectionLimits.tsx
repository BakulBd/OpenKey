import { linkSummary } from '@openkey/core';
import type { LinkLimit } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { Icon } from '../../components/Icon.js';
import { href } from '../../app/router.js';
import { CableSteps } from '../connect/CableGuide.js';

/**
 * What this connection allows, said once and the same everywhere, each with the way out: the steps
 * to the cable for a wireless link, one button where changes wait for permission, and the doctor for
 * a keyboard without a known write path. `compact`: one line above an editor.
 */
export function ConnectionLimits({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const { device, experimental, setExperimental } = useKeyboard();
  const choice = device?.info.profileChoice;
  if (!device || device.demo || (choice && !choice.asks)) return null;
  const s = linkSummary(device.caps, device.info.transport, {
    simulated: false,
    experimentalEnabled: experimental,
  });
  const wireless = (l: LinkLimit) => l === 'wireless-partial' || l === 'wireless-read-only';
  return (
    <>
      {s.limits.map((l) => (
        <div
          key={l}
          className={`callout ${l === 'experimental-only' ? 'info' : 'warn'} limits`}
          role="note"
        >
          <p>
            <Icon name={l === 'experimental-only' ? 'info' : 'warn'} />{' '}
            <strong>{t(`limits.${l}.title`)}</strong>
            {!compact && <> {t(`limits.${l}.body` as MessageKey, { n: s.experimental })}</>}
          </p>
          {l === 'experimental-only' ? (
            <button type="button" className="btn small" onClick={() => setExperimental(true)}>
              {t('limits.allow')}
            </button>
          ) : wireless(l) && !compact ? (
            <details className="plain-details">
              <summary>{t('limits.showCable')}</summary>
              <CableSteps action="cable.connect" primary={false} />
            </details>
          ) : (
            <a href={href(wireless(l) ? 'overview' : 'doctor')}>
              {t(wireless(l) ? 'limits.showCable' : 'connect.doctor')}
            </a>
          )}
        </div>
      ))}
      {!compact && experimental && (
        <p className="small muted">
          {t('limits.allowed')}{' '}
          <button type="button" className="link-button" onClick={() => setExperimental(false)}>
            {t('limits.turnOff')}
          </button>
        </p>
      )}
    </>
  );
}
