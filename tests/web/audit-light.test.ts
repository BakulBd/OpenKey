import { expect, it, vi } from 'vitest';
import { createHistory, pushHistory, undo } from '@openkey/core';
import type { PerKeyRgb } from '@openkey/core';
import { afterRead, afterWrite } from '../../apps/web/src/features/rgb/per-key-history.js';
import { pictureRequests } from '../../apps/web/src/features/tft/choice.js';
import * as tft from '@openkey/tft';
import { gallerySelection } from '../../apps/web/src/features/tft/gallery-selection.js';
import {
  MAX_FILE_BYTES,
  decodeFile,
  decodeSelection,
  ownSelection,
} from '../../apps/web/src/features/tft/own-pictures.js';
import { PUBLIC_GIFS } from '../../apps/web/src/features/tft/public-gifs.js';
import { canCancel, clockTransaction } from '../../apps/web/src/features/tft/transfer.js';

vi.mock('@openkey/tft', async (importOriginal) => {
  const actual = await importOriginal<typeof tft>();
  return {
    ...actual,
    decodeGif: vi.fn(actual.decodeGif),
    fitImage: vi.fn(actual.fitImage),
    slideshow: vi.fn(actual.slideshow),
  };
});

const initial = createHistory<PerKeyRgb>({});
const painted = pushHistory(initial, { 0: { r: 255, g: 0, b: 0 } });

it('keeps later paint and undo history when Apply finishes', () => {
  const later = pushHistory(painted, { ...painted.present, 1: { r: 0, g: 255, b: 0 } });
  const saved = afterWrite(later, painted)!;
  expect(saved.present).toBe(later.present);
  expect(saved.applied).toBe(painted.present);
  expect(undo(saved).present).toBe(saved.applied);
});

it('accepts a manual read only while its original draft is current', () => {
  expect(afterRead(painted, initial, {})).toBe(painted);
  expect(afterRead(initial, initial, painted.present)?.applied).toBe(painted.present);
});

it('ignores a slow picture after another load, a direct choice or leaving the tab', () => {
  const requests = pictureRequests();
  const first = requests.start();
  const second = requests.start();
  expect(first()).toBe(false);
  expect(second()).toBe(true);
  requests.cancel();
  expect(second()).toBe(false);
  const third = requests.start();
  requests.cancel();
  expect(third()).toBe(false);
});

const panel = { width: 2, height: 2, maxFrames: 12 };
const header = [71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255];
const frame = [44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0];
const gif = (bytes: number[]) =>
  decodeFile(new File([Uint8Array.from(bytes)], 'a.gif', { type: 'image/gif' }));

it('opens GIFs browsers open: transparent, cut short, or drawing past the edge', async () => {
  const transparent = [33, 249, 4, 1, 0, 0, 0, 0];
  const frames = await gif([...header, ...transparent, ...frame, 59]);
  expect(frames[0]!.image.data[3]).toBe(0);
  expect(await gif([...header, ...frame])).toHaveLength(1);
  const wide = [...frame];
  wide[5] = 2;
  expect((await gif([...header, ...wide, 59]))[0]!.image).toMatchObject({ width: 1, height: 1 });
  await expect(gif([...header, 59])).rejects.toThrow(/no picture/);
});

it('refuses a GIF that would fill the memory, before unpacking it', async () => {
  const large = [...header];
  large.splice(6, 4, 0, 32, 0, 32); // 8192 × 8192
  await expect(gif([...large, ...frame, ...frame, 59])).rejects.toThrow(tft.GifTooLargeError);
  const own = ownSelection(pictureRequests(), panel, vi.fn(), 'Slides', (r) => reasons.push(r));
  const reasons: string[] = [];
  const bytes = Uint8Array.from([...large, ...frame, ...frame, 59]);
  await own.open([new File([bytes], 'a.gif', { type: 'image/gif' })]);
  expect(reasons).toEqual(['gifLimit']);
});

it('stops opening slideshow files when a newer choice wins', async () => {
  const file = new File([Uint8Array.from([...header, ...frame, 59])], 'a.gif', {
    type: 'image/gif',
  });
  const read = vi.spyOn(file, 'arrayBuffer');
  const requests = pictureRequests();
  const pending = decodeSelection([file, file], { width: 1, height: 1 }, requests.start());
  requests.cancel();
  expect(await pending).toBeUndefined();
  expect(read).toHaveBeenCalledOnce();
});

function slowGif() {
  const file = new File([], 'slow.gif', { type: 'image/gif' });
  let finish!: (bytes: ArrayBuffer) => void;
  const pending = new Promise<ArrayBuffer>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(file, 'arrayBuffer').mockReturnValue(pending);
  return { file, finish: () => finish(Uint8Array.from([...header, ...frame, 59]).buffer) };
}

it.each(['badType', 'tooLarge'] as const)('supersedes a pending file on %s', async (reason) => {
  const onPick = vi.fn();
  const report = vi.fn();
  const selection = ownSelection(pictureRequests(), panel, onPick, 'Slides', report);
  const slow = slowGif();
  const pending = selection.open([slow.file]);
  const invalid = new File([], 'bad', { type: reason === 'badType' ? 'text/plain' : 'image/png' });
  if (reason === 'tooLarge') Object.defineProperty(invalid, 'size', { value: MAX_FILE_BYTES + 1 });
  await selection.open([invalid]);
  expect(report).toHaveBeenCalledWith(reason);
  slow.finish();
  await pending;
  expect(onPick).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledOnce();
});

it('keeps a direct picture choice and ignores file loads after cleanup', async () => {
  const onPick = vi.fn();
  const selection = ownSelection(pictureRequests(), panel, onPick, 'Slides', vi.fn());
  const slow = slowGif();
  const pending = selection.open([slow.file]);
  selection.pick({ id: 'pattern:red', name: 'Red' }, []);
  const unpack = vi.mocked(tft.decodeGif).mockClear();
  slow.finish();
  await pending;
  expect(unpack).not.toHaveBeenCalled();
  expect(onPick).toHaveBeenCalledWith({ id: 'pattern:red', name: 'Red' }, []);
  const leaving = slowGif();
  const last = selection.open([leaving.file]);
  selection.cancel();
  leaving.finish();
  await last;
  expect(onPick).toHaveBeenCalledOnce();
});

it('keeps the latest gallery choice across slow GIFs, direct picks and cleanup', async () => {
  const onPick = vi.fn();
  const loading = vi.fn();
  const failed = vi.fn();
  const first = slowGif();
  const direct = slowGif();
  const leaving = slowGif();
  const load = vi
    .fn()
    .mockImplementationOnce(() => decodeFile(first.file))
    .mockResolvedValueOnce([])
    .mockImplementationOnce(() => decodeFile(direct.file))
    .mockImplementationOnce(() => decodeFile(leaving.file));
  const gallery = gallerySelection(pictureRequests(), panel, onPick, load, loading, failed);
  const [a, b] = PUBLIC_GIFS;
  const pending = gallery.pickGif(a!);
  await gallery.pickGif(b!);
  first.finish();
  await pending;
  expect(onPick).toHaveBeenCalledOnce();
  expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: `gif:${b!.id}` }), []);

  const next = gallery.pickGif(a!);
  gallery.pickMade(tft.GALLERY[0]!);
  expect(loading).toHaveBeenLastCalledWith(null);
  direct.finish();
  await next;
  expect(onPick).toHaveBeenCalledTimes(2);
  expect(onPick.mock.calls[1]![0].id).toBe(tft.GALLERY[0]!.id);

  const last = gallery.pickGif(a!);
  gallery.cancel();
  loading.mockClear();
  leaving.finish();
  await last;
  expect(onPick).toHaveBeenCalledTimes(2);
  expect(loading).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalledWith(expect.any(String));
});

it('fits each photo before opening the next and passes only panel images to slideshow', async () => {
  const large = [...header];
  large.splice(6, 4, 16, 0, 12, 0);
  const photo = () =>
    new File([Uint8Array.from([...large, ...frame, 59])], 'a.gif', {
      type: 'image/gif',
    });
  const second = photo();
  const read = vi.spyOn(second, 'arrayBuffer');
  const fit = vi.mocked(tft.fitImage).mockClear();
  const slides = vi.mocked(tft.slideshow).mockClear();
  const result = await decodeSelection([photo(), second], panel, () => true);
  expect(result?.length).toBeGreaterThan(1);
  expect(fit).toHaveBeenCalledTimes(2);
  expect(fit.mock.invocationCallOrder[0]!).toBeLessThan(read.mock.invocationCallOrder[0]!);
  expect(slides).toHaveBeenCalledOnce();
  const images = slides.mock.calls[0]![0];
  expect(images).toHaveLength(2);
  images.forEach((image, i) => {
    expect(image).toBe(fit.mock.results[i]!.value);
    expect(image).toMatchObject({ width: 2, height: 2 });
    expect(image.data).toHaveLength(16);
  });
});

it('stops offering cancellation once the driver commits', () => {
  const counts = { sent: 1, total: 2 };
  expect(canCancel({ ...counts, phase: 'transfer' })).toBe(true);
  expect(canCancel({ ...counts, phase: 'prepare' })).toBe(true);
  expect(canCancel({ phase: 'transfer', sent: 2, total: 2 })).toBe(false);
  expect(canCancel({ ...counts, phase: 'commit' })).toBe(false);
  expect(canCancel({ ...counts, phase: 'done' })).toBe(false);
});

it('sets the time at confirmation instead of when the dialog opened', async () => {
  const syncClock = vi.fn(async (_date?: Date) => undefined);
  const tx = clockTransaction('Clock', { syncClock });
  const opened = new Date(0);
  const before = Date.now();
  await tx.apply(opened);
  expect(syncClock.mock.calls[0]![0]!.getTime()).toBeGreaterThanOrEqual(before);
});
