import { useEffect, useMemo, useRef, useState } from 'react';
import type { EffectCatalog, RgbConfig } from '@openkey/core';
import { Icon } from '../../components/Icon.js';
import { KeyboardView } from '../../components/KeyboardView.js';
import { useT } from '../../i18n/i18n.js';
import { useNamedLayout } from '../../state/useNamedLayout.js';
import { useReducedMotion } from '../../state/useReducedMotion.js';
import { followsTyping, sceneOf } from './effect-look.js';
import { useLights } from './useLights.js';

/**
 * The connected keyboard playing the chosen effect with the settings on the page. It is a drawing
 * made from the effect's name, and says so: the firmware's own pattern and timing are not known.
 */
export function EffectPreview({ config, catalog }: { config: RgbConfig; catalog: EffectCatalog }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const layout = useNamedLayout();
  const still = useReducedMotion();
  const [playing, setPlaying] = useState(!still);
  useEffect(() => setPlaying(!still), [still]);
  const scene = useMemo(() => sceneOf(config, catalog), [config, catalog]);
  useLights(box, layout, scene, playing);
  const name = catalog.effects.find((e) => e.id === config.effect)?.name;
  if (!layout?.keys.length || !name) return null;
  const moves = scene && scene.look !== 'off' && scene.look !== 'static';
  return (
    <figure className="effect-preview">
      <div ref={box} className="lit">
        <KeyboardView layout={layout} label={t('rgb.preview.label', { name })} />
      </div>
      <figcaption>
        <span>
          {t(
            !scene
              ? 'rgb.preview.none'
              : followsTyping(scene.look)
                ? 'rgb.preview.typed'
                : 'rgb.preview.note',
          )}
        </span>
        {moves && (
          <button type="button" className="link-button" onClick={() => setPlaying(!playing)}>
            <Icon name={playing ? 'pause' : 'play'} size={14} />{' '}
            {t(playing ? 'motion.pause' : 'motion.play')}
          </button>
        )}
      </figcaption>
    </figure>
  );
}
