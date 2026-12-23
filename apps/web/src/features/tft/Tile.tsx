import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/i18n.js';
import { useReducedMotion } from '../../state/useReducedMotion.js';
import type { Clip, LoadClip } from './thumbs.js';

/**
 * Plays a clip while it is on screen. Frames are asked for when the tile comes near and dropped when
 * it is far away, so a long gallery costs no more memory than the part in view.
 */
function ClipCanvas({ load, width, height }: { load: LoadClip; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [clip, setClip] = useState<Clip | null>(null);
  const still = useReducedMotion();
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), {
      rootMargin: '300px',
    });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    const cancel = load(setClip);
    return () => {
      cancel();
      setClip(null);
    };
  }, [near, load]);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx || !clip) return;
    let i = 0;
    const draw = () => ctx.putImageData(new ImageData(clip.frames[i]!, width, height), 0, 0);
    draw();
    if (still || clip.frames.length < 2) return;
    const timer = setInterval(
      () => {
        i = (i + 1) % clip.frames.length;
        draw();
      },
      Math.max(20, clip.delayMs),
    );
    return () => clearInterval(timer);
  }, [clip, still, width, height]);
  return <canvas ref={ref} width={width} height={height} data-ready={clip ? '' : undefined} />;
}

/** One picture of a gallery: the whole tile chooses it. */
export function Tile({
  name,
  note,
  title,
  on,
  picture,
  onPick,
  fav,
  onFav,
  onRemove,
  busy,
}: {
  name: string;
  /** A short second line: who made it, or that it is shortened. */
  note?: ReactNode;
  title?: string;
  on: boolean;
  picture: { src: string } | { load: LoadClip; width: number; height: number };
  onPick: () => void;
  fav?: boolean;
  onFav?: () => void;
  onRemove?: () => void;
  busy?: boolean;
}) {
  const t = useT();
  return (
    <li className={`tile ${on ? 'on' : ''}`}>
      <button
        type="button"
        className="tile-pick"
        aria-pressed={on}
        aria-busy={busy || undefined}
        title={title}
        onClick={onPick}
      >
        {'src' in picture ? (
          <img src={picture.src} alt="" loading="lazy" decoding="async" />
        ) : (
          <ClipCanvas {...picture} />
        )}
        <span className="tile-name">{name}</span>
        {note && <span className="tile-note">{note}</span>}
      </button>
      {onFav && (
        <button
          type="button"
          className={`tile-fav ${fav ? 'on' : ''}`}
          aria-pressed={!!fav}
          aria-label={t(fav ? 'gallery.unfav' : 'gallery.fav', { name })}
          title={t(fav ? 'gallery.unfav' : 'gallery.fav', { name })}
          onClick={onFav}
        >
          <Icon name="heart" size={17} />
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          className="tile-fav"
          aria-label={t('tft.kept.remove', { name })}
          title={t('tft.kept.remove', { name })}
          onClick={onRemove}
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </li>
  );
}
