import type { AnimationFrame } from '@openkey/tft';

/** What is on the screen now, and where it comes from. */
export interface Choice {
  id: string;
  name: string;
  about?: string;
  credit?: { text: string; href: string };
  /** The visitor's own picture: may need cropping, and can be kept. */
  own?: boolean;
}
export type Pick = (choice: Choice, frames: AnimationFrame[]) => void;
export interface ScreenSize {
  width: number;
  height: number;
  maxFrames: number;
}

export function pictureRequests() {
  let generation = 0;
  return {
    start() {
      const id = ++generation;
      return () => id === generation;
    },
    cancel() {
      generation++;
    },
  };
}
