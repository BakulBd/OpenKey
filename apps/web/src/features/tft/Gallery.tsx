import { useCallback, useMemo, useState } from 'react';
import { GALLERY, GALLERY_CATEGORIES, decodeGif, renderGallery } from '@openkey/tft';
import type { GalleryAnimation, GalleryCategory } from '@openkey/tft';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { readPref, writePref } from '../../state/prefs.js';
import { useReducedMotion } from '../../state/useReducedMotion.js';
import type { Pick, ScreenSize } from './choice.js';
import { PUBLIC_GIFS, gifUrl } from './public-gifs.js';
import type { PublicGif } from './public-gifs.js';
import { requestClip, thumbSize } from './thumbs.js';
import type { LoadClip } from './thumbs.js';
import { Tile } from './Tile.js';

type Filter = 'all' | 'favourites' | GalleryCategory;

/** Favourites are a per-viewer convenience: kept in this browser only, empty when storage is off. */
function useFavourites(): [Set<string>, (id: string) => void] {
  const [favs, setFavs] = useState<Set<string>>(() => {
    try {
      const v: unknown = JSON.parse(readPref('gallery.favourites') ?? '[]');
      return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) =>
    setFavs((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      writePref('gallery.favourites', JSON.stringify([...next]));
      return next;
    });
  return [favs, toggle];
}

async function loadGif(g: PublicGif) {
  const r = await fetch(gifUrl(g));
  if (!r.ok) throw new Error(String(r.status));
  return decodeGif(new Uint8Array(await r.arrayBuffer()));
}
const ownChoice = (a: GalleryAnimation) => ({ id: a.id, name: a.name, about: a.description });

function MadeTile({
  a,
  size,
  ...rest
}: {
  a: GalleryAnimation;
  size: ScreenSize;
  on: boolean;
  fav: boolean;
  onFav: () => void;
  onPick: () => void;
}) {
  const t = useT();
  const { width, height } = thumbSize(size.width, size.height);
  const load = useCallback<LoadClip>(
    (done) => requestClip({ id: a.id, width, height }, done),
    [a.id, width, height],
  );
  return (
    <Tile
      {...rest}
      name={a.name}
      title={a.description}
      note={a.frames > size.maxFrames && t('gallery.trimmed', { n: size.maxFrames })}
      picture={{ load, width, height }}
    />
  );
}

function GifTile({
  g,
  size,
  failed,
  ...rest
}: {
  g: PublicGif;
  size: ScreenSize;
  failed: boolean;
  on: boolean;
  busy: boolean;
  fav: boolean;
  onFav: () => void;
  onPick: () => void;
}) {
  const t = useT();
  const still = useReducedMotion();
  // The browser plays the file itself; for reduced motion only its first frame is drawn.
  const load = useCallback<LoadClip>(
    (done) => {
      let active = true;
      void loadGif(g)
        .then((f) => {
          if (active) done({ frames: [new Uint8ClampedArray(f[0]!.image.data)], delayMs: 0 });
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    },
    [g],
  );
  return (
    <Tile
      {...rest}
      name={g.name}
      title={`${g.author} · ${g.license}`}
      note={
        failed
          ? t('gallery.loadFailed')
          : g.frames > size.maxFrames
            ? t('gallery.trimmed', { n: size.maxFrames })
            : g.author
      }
      picture={still ? { load, width: 128, height: 128 } : { src: gifUrl(g) }}
    />
  );
}

/**
 * Every ready-made picture in one place: animations drawn by OpenKey's own code and public-domain
 * GIFs. Choosing one only loads it into the preview; nothing reaches the keyboard until it is sent.
 */
export function Gallery({
  size,
  selected,
  onPick,
}: {
  size: ScreenSize;
  selected: string | undefined;
  onPick: Pick;
}) {
  const t = useT();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [favs, toggleFav] = useFavourites();
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [made, gifs] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const keep = (id: string, text: string, category: GalleryCategory) =>
      (filter !== 'favourites' || favs.has(id)) &&
      (filter === 'all' || filter === 'favourites' || category === filter) &&
      (!q || `${text} ${category}`.toLowerCase().includes(q));
    return [
      GALLERY.filter((a) => keep(a.id, `${a.name} ${a.description}`, a.category)),
      PUBLIC_GIFS.filter((g) => keep(`gif:${g.id}`, `${g.name} ${g.author}`, g.category)),
    ] as const;
  }, [filter, query, favs]);

  const pickMade = (a: GalleryAnimation) =>
    onPick(ownChoice(a), renderGallery(a.id, size.width, size.height));
  const pickGif = async (g: PublicGif) => {
    setLoading(g.id);
    setFailed(null);
    try {
      const frames = await loadGif(g);
      onPick(
        {
          id: `gif:${g.id}`,
          name: g.name,
          credit: { text: `${g.author} · ${g.license}`, href: g.source },
        },
        frames,
      );
    } catch {
      setFailed(g.id);
    } finally {
      setLoading(null);
    }
  };
  const surprise = () => {
    const pool = (made.length ? made : GALLERY).filter((a) => a.id !== selected);
    const a = pool[Math.floor(Math.random() * pool.length)];
    if (a) pickMade(a);
  };

  return (
    <>
      <div className="gallery-find">
        <label className="search">
          <Icon name="search" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('gallery.search')}
            aria-label={t('gallery.search')}
          />
        </label>
        <button type="button" className="btn" onClick={surprise}>
          {t('gallery.surprise')}
        </button>
      </div>
      <div className="chips wrap" role="group" aria-label={t('gallery.categories')}>
        {(['all', 'favourites', ...GALLERY_CATEGORIES] as Filter[]).map((c) => (
          <button
            key={c}
            type="button"
            className={`chip ${filter === c ? 'on' : ''}`}
            aria-pressed={filter === c}
            onClick={() => setFilter(c)}
          >
            {t(`gallery.cat.${c}` as MessageKey)}
          </button>
        ))}
      </div>
      {made.length + gifs.length === 0 ? (
        <p className="muted">
          {t(filter === 'favourites' && !favs.size ? 'gallery.noFavourites' : 'gallery.empty')}
        </p>
      ) : (
        <ul className="tiles">
          {made.map((a) => (
            <MadeTile
              key={a.id}
              a={a}
              size={size}
              on={selected === a.id}
              fav={favs.has(a.id)}
              onFav={() => toggleFav(a.id)}
              onPick={() => pickMade(a)}
            />
          ))}
          {gifs.map((g) => (
            <GifTile
              key={g.id}
              g={g}
              size={size}
              on={selected === `gif:${g.id}`}
              busy={loading === g.id}
              failed={failed === g.id}
              fav={favs.has(`gif:${g.id}`)}
              onFav={() => toggleFav(`gif:${g.id}`)}
              onPick={() => void pickGif(g)}
            />
          ))}
        </ul>
      )}
      <p className="small muted">{t('gallery.licence')}</p>
    </>
  );
}
