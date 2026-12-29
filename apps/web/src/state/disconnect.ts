import type { HidDeviceGroup, WebHidBackend } from '@openkey/hid';
import type { webSerial } from '../lib/serial.js';

type SerialEvents = Pick<
  NonNullable<ReturnType<typeof webSerial>>,
  'addEventListener' | 'removeEventListener'
>;

export function watchDisconnect<S extends { group: HidDeviceGroup; serialPort?: object }>(
  hid: Pick<WebHidBackend, 'onDisconnect'> | null,
  serial: SerialEvents | null,
  current: { current: S | null },
  refresh: () => void,
  unplug: (session: S) => void,
) {
  const offHid = hid?.onDisconnect((device) => {
    refresh();
    const s = current.current;
    if (s && !s.serialPort && s.group.hasDevice?.(device)) unplug(s);
  });
  const onSerial = (event: Event) => {
    const s = current.current;
    if (s?.serialPort && event.target === s.serialPort) unplug(s);
  };
  serial?.addEventListener('disconnect', onSerial);
  return () => {
    offHid?.();
    serial?.removeEventListener('disconnect', onSerial);
  };
}
