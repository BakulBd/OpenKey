import { useState } from 'react';
import { pattern, redBlueAnimation, slideshow } from '@openkey/tft';
import type { PatternName } from '@openkey/tft';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { useKeyboard } from '../../state/keyboard.js';
import type { StoredRecord } from '../../state/db.js';
import type { Pick, ScreenSize } from './choice.js';
import { IMAGE_TYPES, MAX_FILE_BYTES, MAX_PHOTOS, decodeFile, fromKept } from './own-pictures.js';
import type { KeptPicture } from './own-pictures.js';
import type { Clip, LoadClip } from './thumbs.js';
import { Tile } from './Tile.js';

const PATTERNS = [
  'red',
  'green',
  'blue',
  'white',
  'black',
  'checkerboard',
  'gradient',
  'quadrants',
  'red-blue',
] as const satisfies (PatternName | 'red-blue')[];

function KeptTile({
  r,
  on,
  onPick,
  onRemove,
}: {
  r: StoredRecord<KeptPicture>;
  on: boolean;
  onPick: Pick;
  onRemove: () => void;
}) {
  const [frames] = useState(() => fromKept(r));
  const [load] = useState<LoadClip>(() => (done: (c: Clip) => void) => {
    done({
      frames: (frames ?? []).map((f) => new Uint8ClampedArray(f.image.data)),
      delayMs: frames?.[0]?.delayMs ?? 0,
    });
    return () => undefined;
  });
  if (!frames) return null;
  const { width, height } = frames[0]!.image;
  return (
    <Tile
      name={r.name}
      on={on}
      picture={{ load, width, height }}
      onPick={() => onPick({ id: r.id, name: r.name }, frames)}
      onRemove={onRemove}
    />
  );
}

/** The visitor's own files: one picture or GIF, several photos as a slideshow, and what was kept. */
export function OwnPictures({
  size,
  selected,
  onPick,
  kept,
  onRemove,
}: {
  size: ScreenSize;
  selected: string | undefined;
  onPick: Pick;
  kept: StoredRecord<KeptPicture>[];
  onRemove: (id: string) => void;
}) {
  const t = useT();
  const { notify } = useKeyboard();
  const [dragging, setDragging] = useState(false);

  const open = async (list: File[]) => {
    const files = list.slice(0, MAX_PHOTOS);
    if (!files.length) return;
    if (files.some((f) => !IMAGE_TYPES.includes(f.type)))
      return notify({ kind: 'error', title: t('tft.badType'), hint: t('tft.typesHint') });
    if (files.some((f) => f.size > MAX_FILE_BYTES))
      return notify({
        kind: 'error',
        title: t('tft.tooLarge', { mb: MAX_FILE_BYTES / 1024 / 1024 }),
      });
    try {
      const all = await Promise.all(files.map(decodeFile));
      const name = files[0]!.name.replace(/\.[^.]+$/, '');
      if (all.length === 1) onPick({ id: `file:${name}`, name, own: true }, all[0]!);
      else
        onPick(
          { id: `file:${name}`, name: t('tft.slideshow'), own: true },
          slideshow(
            all.map((f) => f[0]!.image),
            size.width,
            size.height,
          ),
        );
    } catch {
      notify({ kind: 'error', title: t('tft.decodeFailed'), hint: t('tft.typesHint') });
    }
  };

  return (
    <>
      <label
        className={`dropzone ${dragging ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void open([...e.dataTransfer.files]);
        }}
      >
        <input
          type="file"
          multiple
          accept={IMAGE_TYPES.join(',')}
          className="visually-hidden"
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            void open(files);
          }}
        />
        <Icon name="screen" size={26} />
        <span className="btn">{t('tft.chooseFile')}</span>
        <span className="small muted">{t('tft.dropHint', { n: MAX_PHOTOS })}</span>
      </label>
      {kept.length > 0 && (
        <>
          <h3>{t('tft.kept')}</h3>
          <ul className="tiles">
            {kept.map((r) => (
              <KeptTile
                key={r.id}
                r={r}
                on={selected === r.id}
                onPick={onPick}
                onRemove={() => onRemove(r.id)}
              />
            ))}
          </ul>
        </>
      )}
      <details className="plain-details">
        <summary>{t('tft.pattern')}</summary>
        <p className="small muted">{t('tft.patternHint')}</p>
        <div className="chips wrap">
          {PATTERNS.map((p) => (
            <button
              key={p}
              type="button"
              className={`chip ${selected === `pattern:${p}` ? 'on' : ''}`}
              aria-pressed={selected === `pattern:${p}`}
              onClick={() =>
                onPick(
                  { id: `pattern:${p}`, name: t(`tft.pattern.${p}` as MessageKey) },
                  p === 'red-blue'
                    ? redBlueAnimation(size.width, size.height)
                    : [{ image: pattern(p, size.width, size.height), delayMs: 0 }],
                )
              }
            >
              {t(`tft.pattern.${p}` as MessageKey)}
            </button>
          ))}
        </div>
      </details>
    </>
  );
}
