import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { TftFrame, TftInfo } from '@openkey/core';
import {
  GALLERY,
  applyLoop,
  encodeGif,
  fromRgb565le,
  prepareAnimation,
  renderGallery,
  retime,
  rotateImage,
} from '@openkey/tft';
import type { AnimationFrame, FitMode, LoopStyle } from '@openkey/tft';
import { Icon } from '../../components/Icon.js';
import { Tabs } from '../../components/Tabs.js';
import { KV } from '../../components/ui.js';
import { useI18n } from '../../i18n/i18n.js';
import { deleteRecord, listRecords, newId, saveRecord } from '../../state/db.js';
import type { StoredRecord } from '../../state/db.js';
import { useKeyboard } from '../../state/keyboard.js';
import { useReducedMotion } from '../../state/useReducedMotion.js';
import { useStorageError } from '../../state/useStorageError.js';
import type { Choice } from './choice.js';
import { Gallery } from './Gallery.js';
import { NameStudio } from './NameStudio.js';
import { toKept } from './own-pictures.js';
import type { KeptPicture } from './own-pictures.js';
import { OwnPictures } from './OwnPictures.js';

type Tab = 'gallery' | 'name' | 'own';
const SPEEDS = [0.5, 0.75, 1, 1.5, 2] as const;
/** On the screen when the page opens, so there is something to see before anything is chosen. */
const FIRST = GALLERY.find((a) => a.id === 'typing-cat')!;

function save(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileName = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'openkey-screen';

function Choices<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="screen-option" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      <div className="chips wrap">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            className={`chip ${v === value ? 'on' : ''}`}
            aria-pressed={v === value}
            onClick={() => onChange(v)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Pick a picture on one side, see it on the screen on the other. The screen stays in view while the
 * gallery scrolls. `send` is what to do with the finished frames: a keyboard, or only a file.
 */
export function ScreenStudio({
  info,
  send,
}: {
  info: TftInfo;
  send?: (frames: TftFrame[]) => ReactNode;
}) {
  const { t, formatNumber } = useI18n();
  const { notify } = useKeyboard();
  const storageError = useStorageError();
  const [tab, setTab] = useState<Tab>('gallery');
  const [choice, setChoice] = useState<Choice>({
    id: FIRST.id,
    name: FIRST.name,
    about: FIRST.description,
  });
  const [source, setSource] = useState<AnimationFrame[]>(() =>
    renderGallery(FIRST.id, info.width, info.height),
  );
  const [fit, setFit] = useState<FitMode>('cover');
  const [dither, setDither] = useState(true);
  const [rotation, setRotation] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [loop, setLoop] = useState<LoopStyle>('normal');
  const [frames, setFrames] = useState<TftFrame[]>([]);
  const [changed, setChanged] = useState({ dropped: 0, clamped: 0 });
  const [current, setCurrent] = useState(0);
  const still = useReducedMotion();
  const [playing, setPlaying] = useState(!still);
  const [kept, setKept] = useState<StoredRecord<KeptPicture>[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  // On a narrow page the gallery comes right after the screen, so the controls start closed.
  const [roomy] = useState(() => matchMedia('(min-width: 1081px)').matches);

  useEffect(() => {
    void listRecords<KeptPicture>('tft-project')
      .then(setKept)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    const adjusted = applyLoop(retime(source, speed), loop).map((f) => ({
      ...f,
      image: rotateImage(f.image, rotation),
    }));
    const r = prepareAnimation(adjusted, info, { fit, dither });
    setFrames(r.frames);
    setChanged({ dropped: r.dropped, clamped: r.clampedDelays });
    setCurrent(0);
  }, [source, info, fit, dither, rotation, speed, loop]);
  useEffect(() => {
    if (frames.length < 2 || !playing) return;
    const id = setTimeout(
      () => setCurrent((c) => (c + 1) % frames.length),
      Math.max(30, frames[current]?.delayMs ?? 100),
    );
    return () => clearTimeout(id);
  }, [frames, current, playing]);
  const frame = frames[current];
  useEffect(() => {
    if (!frame) return;
    const { data } = fromRgb565le(frame.pixels, info.width, info.height);
    canvas.current
      ?.getContext('2d')
      ?.putImageData(new ImageData(new Uint8ClampedArray(data), info.width, info.height), 0, 0);
  }, [frame, info]);

  const pick = (c: Choice, f: AnimationFrame[]) => {
    // A new file starts from scratch; trying one gallery picture after another keeps the settings.
    if (c.own) {
      setRotation(0);
      setLoop('normal');
      setSpeed(1);
    }
    setChoice(c);
    setSource(f);
  };
  const animated = frames.length > 1;
  const totalMs = frames.reduce((a, f) => a + f.delayMs, 0);
  const step = (by: number) => {
    setPlaying(false);
    setCurrent((c) => (c + by + frames.length) % frames.length);
  };
  const sameShape = source[0]
    ? source[0].image.width * info.height === source[0].image.height * info.width
    : true;

  return (
    <div className="screen-studio">
      <div className="screen-now">
        <section className="card screen-head" aria-label={t('tft.preview')}>
          <canvas
            ref={canvas}
            width={info.width}
            height={info.height}
            className="tft-canvas"
            role="img"
            aria-label={t('gallery.preview', { name: choice.name })}
          />
          <div className="screen-info">
            <h2>{choice.name}</h2>
            <p className="small muted" data-frames={frames.length}>
              {animated
                ? t('tft.length', {
                    n: frames.length,
                    s: formatNumber(totalMs / 1000, { maximumFractionDigits: 1 }),
                  })
                : t('tft.stillPicture')}
              {choice.credit && (
                <>
                  {' · '}
                  <a href={choice.credit.href} target="_blank" rel="noopener noreferrer">
                    {choice.credit.text}
                  </a>
                </>
              )}
            </p>
            {changed.dropped > 0 && (
              <p className="small">
                {t('tft.shortened', { n: changed.dropped, max: info.maxFrames })}
              </p>
            )}
            {send?.(frames)}
          </div>
        </section>
        <details className="card screen-adjust" open={roomy}>
          <summary>{t('tft.adjust')}</summary>
          {animated && (
            <div className="screen-playback">
              <button
                type="button"
                className="btn small"
                aria-label={t('tft.prevFrame')}
                title={t('tft.prevFrame')}
                onClick={() => step(-1)}
              >
                <Icon name="back" size={14} />
              </button>
              <button
                type="button"
                className="btn small"
                aria-label={t(playing ? 'tft.pause' : 'tft.play')}
                title={t(playing ? 'tft.pause' : 'tft.play')}
                onClick={() => setPlaying((p) => !p)}
              >
                <Icon name={playing ? 'pause' : 'play'} size={14} />
              </button>
              <button
                type="button"
                className="btn small"
                aria-label={t('tft.nextFrame')}
                title={t('tft.nextFrame')}
                onClick={() => step(1)}
              >
                <Icon name="forward" size={14} />
              </button>
              <input
                type="range"
                min={0}
                max={frames.length - 1}
                value={Math.min(current, frames.length - 1)}
                aria-label={t('tft.position')}
                onChange={(e) => {
                  setPlaying(false);
                  setCurrent(Number(e.target.value));
                }}
              />
            </div>
          )}
          {!sameShape && (
            <Choices
              label={t('tft.fit')}
              value={fit}
              onChange={setFit}
              options={[
                ['cover', t('tft.fit.cover')],
                ['contain', t('tft.fit.contain')],
                ['stretch', t('tft.fit.stretch')],
              ]}
            />
          )}
          {animated && (
            <>
              <Choices
                label={t('tft.speed')}
                value={speed}
                onChange={setSpeed}
                options={SPEEDS.map((x) => [x, `${formatNumber(x)}×`] as const)}
              />
              <Choices
                label={t('tft.loop')}
                value={loop}
                onChange={setLoop}
                options={[
                  ['normal', t('tft.loop.normal')],
                  ['reverse', t('tft.loop.reverse')],
                  ['boomerang', t('tft.loop.boomerang')],
                ]}
              />
            </>
          )}
          <Choices
            label={t('tft.rotate')}
            value={rotation}
            onChange={setRotation}
            options={[0, 1, 2, 3].map((q) => [q, `${q * 90}°`] as const)}
          />
          <div className="row wrap screen-save">
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const images = frames.map((f) => ({
                  delayMs: f.delayMs,
                  image: fromRgb565le(f.pixels, info.width, info.height),
                }));
                save(
                  `${fileName(choice.name)}.gif`,
                  new Blob([encodeGif(images) as Uint8Array<ArrayBuffer>], { type: 'image/gif' }),
                );
              }}
            >
              {t('tft.saveGif')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() =>
                canvas.current?.toBlob((b) => b && save(`${fileName(choice.name)}.png`, b))
              }
            >
              {t('tft.exportPng')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() =>
                void saveRecord<KeptPicture>({
                  id: newId(),
                  kind: 'tft-project',
                  name: choice.name,
                  data: toKept(frames, info.width, info.height),
                })
                  .then((r) => {
                    setKept((k) => [r, ...k]);
                    notify({ kind: 'ok', title: t('tft.projectSaved') });
                  })
                  .catch(storageError)
              }
            >
              {t('tft.saveProject')}
            </button>
          </div>
          <details className="plain-details">
            <summary>{t('tft.details')}</summary>
            <label className="check small">
              <input
                type="checkbox"
                checked={dither}
                onChange={(e) => setDither(e.target.checked)}
              />
              {t('tft.dither')}
            </label>
            {animated && (
              <label className="field inline small">
                <span className="field-label">{t('tft.allFrames')}</span>
                <input
                  key={`${choice.id} ${speed}`}
                  type="number"
                  min={info.minDelayMs}
                  max={info.maxDelayMs}
                  step={info.delayUnitMs}
                  defaultValue={frames[0]!.delayMs}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v >= info.minDelayMs && v <= info.maxDelayMs)
                      setFrames(frames.map((x) => ({ ...x, delayMs: v })));
                  }}
                />
                ms
              </label>
            )}
            <KV
              rows={[
                [t('tft.panel'), `${info.width} × ${info.height}`],
                [t('tft.frames'), t('tft.framesValue', { n: frames.length, max: info.maxFrames })],
                [
                  t('tft.size'),
                  `${((frames.length * info.width * info.height * 2) / 1024).toFixed(0)} KiB`,
                ],
                [
                  t('tft.delay'),
                  t('tft.delayValue', {
                    min: info.minDelayMs,
                    max: info.maxDelayMs,
                    unit: info.delayUnitMs,
                  }),
                ],
              ]}
            />
            {changed.clamped > 0 && (
              <p className="small">{t('tft.clamped', { n: changed.clamped })}</p>
            )}
          </details>
        </details>
      </div>
      <section className="screen-pick" aria-label={t('gallery.title')}>
        <Tabs
          label={t('gallery.title')}
          value={tab}
          onChange={setTab}
          tabs={[
            ['gallery', t('gallery.title')],
            ['name', t('gallery.tab.name')],
            ['own', t('gallery.tab.own')],
          ]}
        />
        <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === 'gallery' ? (
            <Gallery size={info} selected={choice.id} onPick={pick} />
          ) : tab === 'name' ? (
            <NameStudio size={info} selected={choice.id} onPick={pick} />
          ) : (
            <OwnPictures
              size={info}
              selected={choice.id}
              onPick={pick}
              kept={kept}
              onRemove={(id) =>
                void deleteRecord(id)
                  .then(() => setKept((k) => k.filter((r) => r.id !== id)))
                  .catch(storageError)
              }
            />
          )}
        </div>
      </section>
    </div>
  );
}
