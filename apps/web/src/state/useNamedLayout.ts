import { useEffect, useEffectEvent, useState } from 'react';
import { hasPrintedLegends, isOpenKeyError, nameKeys } from '@openkey/core';
import type { KeyboardDriver, KeyboardLayout } from '@openkey/core';
import { useT } from '../i18n/i18n.js';
import { useKeyboard } from './keyboard.js';

/**
 * The connected keyboard's layout. Keys without a printed legend (ZMK, libhmk, Keyboardio, Dygma)
 * are named by the keyboard's own first layer, so every page can say which key is which.
 */
export function useNamedLayout(): KeyboardLayout | undefined {
  const t = useT();
  const { device, read, operation } = useKeyboard();
  const driver = device?.driver;
  const layout = driver?.getLayout();
  const [named, setNamed] = useState<{ driver: KeyboardDriver; layout: KeyboardLayout }>();
  // While a change is being written the read waits, so the two cannot mix on the wire.
  const wanted =
    !!driver &&
    !!layout?.keys.length &&
    !hasPrintedLegends(layout) &&
    named?.driver !== driver &&
    !operation;

  // The label is only for error messages: changing the language must not read the keyboard again.
  const load = useEffectEvent((d: KeyboardDriver) =>
    read(t('keymap.read'), () =>
      // The names are a convenience: a locked or unreadable key map leaves them out silently.
      d.getKeymap(d.initialLayer).catch((e: unknown) => {
        if (isOpenKeyError(e) && e.code === 'TRANSPORT') throw e;
        return null;
      }),
    ),
  );
  useEffect(() => {
    if (!driver || !wanted) return;
    let active = true;
    // StrictMode can discard a mount before it needs to send any HID requests.
    queueMicrotask(() => {
      if (!active) return;
      void load(driver).then((state) => {
        if (!active || state === undefined) return;
        const own = driver.getLayout();
        setNamed({ driver, layout: state ? nameKeys(own, state) : own });
      });
    });
    return () => {
      active = false;
    };
  }, [driver, wanted]);

  return named?.driver === driver ? named?.layout : layout;
}
