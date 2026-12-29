import type { KeyboardDriver, Transaction, UploadProgress } from '@openkey/core';

export function canCancel(progress: UploadProgress) {
  return (
    progress.phase === 'prepare' ||
    (progress.phase === 'transfer' && progress.sent < progress.total)
  );
}

export function clockTransaction(
  label: string,
  driver: Pick<KeyboardDriver, 'syncClock'>,
): Transaction<Date> {
  return {
    label,
    acknowledged: true,
    apply: () => driver.syncClock(new Date()),
  };
}
