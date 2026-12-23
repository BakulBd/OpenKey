import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { useT } from '../../i18n/i18n.js';
import type { Pick, ScreenSize } from './choice.js';
import { DEFAULT_NAME, NAME_STYLES, renderNameArt } from './nameArt.js';
import type { NameStyle } from './nameArt.js';
import { thumbSize } from './thumbs.js';
import type { LoadClip } from './thumbs.js';
import { Tile } from './Tile.js';

function StyleTile({
  style,
  text,
  size,
  on,
  onPick,
  order,
}: {
  style: NameStyle;
  order: number;
  text: string;
  size: ScreenSize;
  on: boolean;
  onPick: () => void;
}) {
  const { width, height } = thumbSize(size.width, size.height);
  const load = useCallback<LoadClip>(
    (done) => {
      // Text needs the page's fonts, so this is drawn here: one style per idle moment.
      const timer = setTimeout(() => {
        const n = Math.min(style.frames, 24);
        done({
          frames: renderNameArt(style.id, text, width, height, n).map(
            (f) => new Uint8ClampedArray(f.image.data),
          ),
          delayMs: (style.delayMs * style.frames) / n,
        });
      }, order * 25);
      return () => clearTimeout(timer);
    },
    [style, text, width, height, order],
  );
  return (
    <Tile
      name={style.name}
      title={style.description}
      on={on}
      onPick={onPick}
      picture={{ load, width, height }}
    />
  );
}

/** Animated name cards: type a name, and every style shows it at once. */
export function NameStudio({
  size,
  selected,
  onPick,
}: {
  size: ScreenSize;
  selected: string | undefined;
  onPick: Pick;
}) {
  const t = useT();
  const [text, setText] = useState(DEFAULT_NAME);
  const [shown, setShown] = useState(DEFAULT_NAME);
  const pick = (s: NameStyle, name: string) =>
    onPick(
      { id: `name:${s.id}`, name: `${name} · ${s.name}`, about: s.description },
      renderNameArt(s.id, name, size.width, size.height),
    );
  // The pictures follow shortly after typing stops, and so does the one on the screen.
  const follow = useEffectEvent((name: string) => {
    if (name === shown) return;
    setShown(name);
    const style = NAME_STYLES.find((s) => selected === `name:${s.id}`);
    if (style) pick(style, name);
  });
  useEffect(() => {
    const timer = setTimeout(() => follow(text.trim() || DEFAULT_NAME), 250);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <>
      <label className="name-input">
        <span>{t('name.label')}</span>
        <input
          type="text"
          value={text}
          maxLength={24}
          onChange={(e) => setText(e.target.value)}
          placeholder={DEFAULT_NAME}
        />
      </label>
      <ul className="tiles">
        {NAME_STYLES.map((s, i) => (
          <StyleTile
            key={s.id}
            order={i}
            style={s}
            text={shown}
            size={size}
            on={selected === `name:${s.id}`}
            onPick={() => pick(s, shown)}
          />
        ))}
      </ul>
    </>
  );
}
