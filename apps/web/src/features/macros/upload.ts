import type { Macro } from '@openkey/core';

/** Adopt stored timing only for slots untouched since the upload started. */
export function afterUpload(draft: Macro[], sent: Macro[], stored: Macro[]): Macro[] {
  if (draft === sent) return stored;
  return draft.flatMap((m) => {
    if (sent.find((s) => s.index === m.index) !== m) return [m];
    return stored.filter((s) => s.index === m.index);
  });
}
