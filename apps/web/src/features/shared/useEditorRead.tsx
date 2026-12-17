import { useEffect, useEffectEvent, useState } from 'react';
import type { KeyboardDriver } from '@openkey/core';
import { Loading } from '../../components/ui.js';
import { useT } from '../../i18n/i18n.js';
import { useKeyboard } from '../../state/keyboard.js';

/** Keep an unreadable table out of the editor. Never replace local edits with a late reply. */
export function useEditorRead<T>(
  label: string,
  load: (driver: KeyboardDriver) => Promise<T>,
  accept: (value: T) => void,
  blocked = false,
  revision: string | number = 0,
) {
  const { read } = useKeyboard();
  const t = useT();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const receive = useEffectEvent((value: T | undefined) => {
    if (blocked) return;
    if (value === undefined) setFailed(true);
    else {
      setFailed(false);
      accept(value);
    }
  });
  useEffect(() => {
    if (blocked) return;
    setFailed(false);
    let active = true;
    // StrictMode can discard a mount before it needs to send any HID requests.
    queueMicrotask(() => {
      if (active)
        void read(label, load).then((value) => {
          if (active) receive(value);
        });
    });
    return () => {
      active = false;
    };
  }, [read, label, revision, attempt]);

  if (!failed) return <Loading />;
  return (
    <div className="callout warn" role="alert">
      {t('editor.readFailed', { section: label })}{' '}
      <button
        className="btn small"
        type="button"
        onClick={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      >
        {t('pageError.retry')}
      </button>
    </div>
  );
}
