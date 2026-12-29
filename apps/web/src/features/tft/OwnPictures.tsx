import { useEffect, useState } from 'react';
import { pattern, redBlueAnimation } from '@openkey/tft';
import type { PatternName } from '@openkey/tft';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/i18n.js';
import type { MessageKey } from '../../i18n/i18n.js';
import { useKeyboard } from '../../state/keyboard.js';
import type { StoredRecord } from '../../state/db.js';
import { pictureRequests } from './choice.js';
import type { Pick, ScreenSize } from './choice.js';
import { IMAGE_TYPES, MAX_FILE_BYTES, MAX_PHOTOS, fromKept, ownSelection } from './own-pictures.js';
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
  const [requests] = useState(pictureRequests);
  const { open, pick, cancel } = ownSelection(
    requests,
    size,
    onPick,
    t('tft.slideshow'),
    (reason) => {
      if (reason === 'tooLarge')
        return notify({
          kind: 'error',
          title: t('tft.tooLarge', { mb: MAX_FILE_BYTES / 1024 / 1024 }),
        });
      if (reason === 'gifLimit') return notify({ kind: 'error', title: t('tft.gifLimit') });
      notify({ kind: 'error', title: t(`tft.${reason}`), hint: t('tft.typesHint') });
    },
  );
  useEffect(() => cancel, [cancel]);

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
                onPick={pick}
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
                pick(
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
