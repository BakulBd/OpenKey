import type { Finger } from './keys.js';

/** Both hands share a colour per finger, as on printed typing charts. Thumbs stay plain. */
export const fingerTint = (finger: Finger): string | undefined => {
  const name = finger.split('-')[1];
  return name === 'thumb' ? undefined : `var(--finger-${name})`;
};
