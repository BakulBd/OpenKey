import { useState } from 'react';
import { navigationMode } from '@openkey/core';
import { useKeyboard } from '../../state/keyboard.js';
import { useT } from '../../i18n/i18n.js';
import { PageHeader } from '../../components/ui.js';
import { readRoute } from '../../app/router.js';
import { RgbStudio } from './RgbStudio.js';
import { PerKeyStudio } from './PerKeyStudio.js';
import { ZonesStudio } from './ZonesStudio.js';

type Tab = 'effects' | 'perkey' | 'zones';

/**
 * Lighting workspace: hardware effects and per-key colour are two modes of the same lighting
 * system (applying per-key colours switches the effect), so they share one page. Only the tabs the
 * device's capabilities support are shown.
 */
export default function Lighting() {
  const t = useT();
  const { device } = useKeyboard();
  const tabs: Tab[] = device
    ? ([
        device.caps.rgb.write || device.caps.rgb.read !== 'none' ? 'effects' : null,
        navigationMode(device.caps.perKeyRgb) === 'show' ? 'perkey' : null,
        navigationMode(device.caps.lightZones) === 'show' ? 'zones' : null,
      ].filter(Boolean) as Tab[])
    : [];
  // Some keyboards light up in wide zones: then the drawing shows zones and no keys. Macro pads have
  // keys without a printed function, which can be changed.
  const zonesOnly =
    !device?.caps.keymap.write && device?.driver.getLayout()?.keys.every((k) => !k.usage);
  const [tab, setTab] = useState<Tab>(() =>
    readRoute() === 'perkey' && tabs.includes('perkey') ? 'perkey' : (tabs[0] ?? 'effects'),
  );
  const [visited, setVisited] = useState<Tab[]>([tab]);
  if (!device) return null;
  return (
    <div className="page">
      <PageHeader
        title={t('nav.rgb')}
        lead={t(tab === 'perkey' ? 'perkey.lead' : tab === 'zones' ? 'zones.lead' : 'rgb.lead')}
      />
      {tabs.length > 1 && (
        <div className="tabs" role="tablist" aria-label={t('nav.rgb')}>
          {tabs.map((x) => (
            <button
              key={x}
              type="button"
              role="tab"
              id={`tab-${x}`}
              aria-selected={tab === x}
              aria-controls={`panel-${x}`}
              className={`tab ${tab === x ? 'on' : ''}`}
              onClick={() => {
                setTab(x);
                if (!visited.includes(x)) setVisited([...visited, x]);
              }}
            >
              {t(
                x === 'perkey' && !zonesOnly
                  ? 'nav.perkey'
                  : x !== 'effects'
                    ? 'feature.lightZones'
                    : 'rgb.effects',
              )}
            </button>
          ))}
        </div>
      )}
      {/* Read each table on first use and retain its draft across tab changes. */}
      {tabs.map((x) => (
        <div
          key={x}
          id={`panel-${x}`}
          role={tabs.length > 1 ? 'tabpanel' : undefined}
          aria-labelledby={tabs.length > 1 ? `tab-${x}` : undefined}
          hidden={tab !== x}
          className="stack-page"
        >
          {visited.includes(x) &&
            (x === 'perkey' ? <PerKeyStudio /> : x === 'zones' ? <ZonesStudio /> : <RgbStudio />)}
        </div>
      ))}
    </div>
  );
}
