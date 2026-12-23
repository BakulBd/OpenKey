import type { ThumbDone, ThumbJob } from './gallery-worker.js';

/** Hands over the frames when they are ready; the returned function calls it off. */
export type LoadClip = (done: (c: Clip) => void) => () => void;
export interface Clip {
  frames: Uint8ClampedArray<ArrayBuffer>[];
  delayMs: number;
}

/** Longest side of a thumbnail in pixels; tiles are shown a little larger. */
const SIDE = 112;
/** Thumbnails have the shape of the keyboard's screen. */
export function thumbSize(width: number, height: number): { width: number; height: number } {
  const k = SIDE / Math.max(width, height);
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

interface Request {
  job: ThumbJob;
  done: (c: Clip) => void;
}
let worker: Worker | undefined;
/** Tiles in view that wait for their animation, oldest first. The worker gets one at a time. */
const waiting: Request[] = [];
let busy = false;

const same = (a: ThumbJob, b: ThumbJob) =>
  a.id === b.id && a.width === b.width && a.height === b.height;

function start(): Worker {
  const w = new Worker(new URL('./gallery-worker.ts', import.meta.url), { type: 'module' });
  w.addEventListener('message', (e: MessageEvent<ThumbDone>) => {
    const at = waiting.findIndex((r) => same(r.job, e.data));
    const drawn = e.data.frames.length > 0;
    if (e.data.still) return drawn ? waiting[at]?.done(e.data) : undefined;
    busy = false;
    const [entry] = at >= 0 ? waiting.splice(at, 1) : [];
    if (drawn) entry?.done(e.data);
    next();
  });
  return w;
}

function next(): void {
  // The newest request is what the visitor is looking at after scrolling.
  const last = waiting.at(-1);
  if (busy || !last) return;
  busy = true;
  worker!.postMessage(last.job);
}

/**
 * Draws one gallery animation at thumbnail size in the background: first a still picture, then all
 * frames. Returns how to call it off.
 */
export function requestClip(job: ThumbJob, done: (c: Clip) => void): () => void {
  worker ??= start();
  const entry = { job, done };
  waiting.push(entry);
  worker.postMessage({ ...job, still: true } satisfies ThumbJob);
  next();
  return () => {
    const at = waiting.indexOf(entry);
    if (at >= 0) waiting.splice(at, 1);
  };
}
