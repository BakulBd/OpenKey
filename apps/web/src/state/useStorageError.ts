import { useCallback } from 'react';
import { useT } from '../i18n/i18n.js';
import { useKeyboard } from './keyboard.js';

/** Surface browser persistence failures with their original diagnostic detail. */
export function useStorageError() {
  const { notify } = useKeyboard();
  const t = useT();
  return useCallback(
    (err: unknown) =>
      notify({
        kind: 'error',
        title: t('settings.dataFailed'),
        detail: err instanceof Error ? err.message : String(err),
      }),
    [notify, t],
  );
}
