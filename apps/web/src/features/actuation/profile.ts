import type { Transaction } from '@openkey/core';

export interface GlobalDeadzoneConfig {
  globalTouchTravelMm: number;
  pressDeadMm: number;
  releaseDeadMm: number;
}

export function profileTarget(info: { profileId: string; model: string }, analogProfile?: number) {
  return {
    schema: 'openkey-actuation-v1',
    model: info.profileId,
    keyboard: info.model,
    analogProfile,
  };
}

/** Refuses a file from another keyboard. Older files do not name theirs. */
export function checkProfile(
  file: Partial<ReturnType<typeof profileTarget>> & {
    globalDeadzone?: GlobalDeadzoneConfig | null;
  },
  target: ReturnType<typeof profileTarget>,
  range: { min: number; max: number },
) {
  const named = file.model !== undefined || target.analogProfile !== undefined;
  if (
    file.schema !== target.schema ||
    file.analogProfile !== target.analogProfile ||
    (named && file.model !== target.model) ||
    (file.keyboard !== undefined && file.keyboard !== target.keyboard)
  )
    throw new Error('Profile mismatch');
  const db = file.globalDeadzone;
  if (
    db != null &&
    ![db.pressDeadMm, db.releaseDeadMm].every(
      (v) => Number.isFinite(v) && v >= range.min && v <= range.max,
    )
  )
    throw new Error('Invalid deadzones');
}

export function deadzonesChanged(a: GlobalDeadzoneConfig, b: GlobalDeadzoneConfig) {
  return a.pressDeadMm !== b.pressDeadMm || a.releaseDeadMm !== b.releaseDeadMm;
}

export function deadzoneTransaction(
  label: string,
  read: () => Promise<GlobalDeadzoneConfig>,
  write: (db: GlobalDeadzoneConfig) => Promise<void>,
): Transaction<GlobalDeadzoneConfig> {
  return {
    label,
    acknowledged: true,
    async apply(next) {
      // A bulk key edit may have changed travel. Refresh the transaction's private copy
      // under the write lock so read-back checks the full payload we actually sent.
      next.globalTouchTravelMm = (await read()).globalTouchTravelMm;
      await write(next);
    },
    readbackFromDevice: read,
  };
}

export async function readLatest(
  file: Pick<File, 'text'>,
  sequence: { current: number },
  accept: (text: string) => void,
  fail: () => void,
) {
  const id = ++sequence.current;
  try {
    const text = await file.text();
    if (id === sequence.current) accept(text);
  } catch {
    if (id === sequence.current) fail();
  }
}
