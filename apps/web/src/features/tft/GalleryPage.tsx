import { useState } from 'react';
import type { TftInfo } from '@openkey/core';
import { CATALOG } from '@openkey/devices';
import { PageHeader } from '../../components/ui.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { ScreenStudio } from './ScreenStudio.js';

/** Screen sizes of the keyboards OpenKey can send pictures to. */
const SIZES = ['128 × 128', '240 × 135'] as const;
const info = (size: string): TftInfo => {
  const [width, height] = size.split(' × ').map(Number) as [number, number];
  return {
    width,
    height,
    pixelFormat: 'rgb565le',
    maxFrames: 255,
    slots: 1,
    delayUnitMs: 10,
    minDelayMs: 20,
    maxDelayMs: 60_000,
    chunkBytes: 0,
  };
};

const STATUS_KEY: Record<string, MessageKey> = {
  verified: 'name.screen.verified',
  experimental: 'name.screen.experimental',
  community: 'name.screen.community',
  research: 'name.screen.research',
  unsupported: 'name.screen.unsupported',
};

/** Which catalogued keyboards have a screen, and how far uploading to it is established. */
function ScreenSupport() {
  const t = useT();
  return (
    <details className="plain-details screen-support">
      <summary>{t('name.screens')}</summary>
      <ul className="small">
        {CATALOG.filter((e) => e.hardware.tft).map((e) => (
          <li key={`${e.vendorId}:${e.productId}:${e.productName ?? ''}:${e.link}`}>
            <strong>
              {e.brand} {e.model}
            </strong>{' '}
            — {t(STATUS_KEY[e.status] ?? 'name.screen.research')}
            {e.link !== 'usb' ? ` (${e.link})` : ''}
          </li>
        ))}
      </ul>
      <p className="small muted">{t('name.screensNote')}</p>
    </details>
  );
}

/** The gallery without a keyboard: look around, make a name card, save it as a GIF. */
export default function GalleryPage() {
  const t = useT();
  const [size, setSize] = useState<string>(SIZES[0]);
  const [screen, setScreen] = useState(() => info(SIZES[0]));
  return (
    <div className="page">
      <PageHeader
        title={t('gallery.title')}
        lead={t('gallery.lead')}
        actions={
          <label className="inline-select">
            {t('tft.geometry')}
            <select
              value={size}
              onChange={(e) => {
                setSize(e.target.value);
                setScreen(info(e.target.value));
              }}
            >
              {SIZES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        }
      />
      <ScreenStudio
        key={size}
        info={screen}
        send={() => <p className="small muted">{t('gallery.connect')}</p>}
      />
      <ScreenSupport />
    </div>
  );
}
