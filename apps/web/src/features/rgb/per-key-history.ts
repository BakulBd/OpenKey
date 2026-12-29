import { markApplied, pushHistory } from '@openkey/core';
import type { History, PerKeyRgb } from '@openkey/core';

type Draft = History<PerKeyRgb>;

export function afterWrite(current: Draft | null, sent: Draft) {
  return current && markApplied(current, sent.present);
}

export function afterRead(current: Draft | null, requested: Draft, colors: PerKeyRgb) {
  return current === requested ? markApplied(pushHistory(current, colors), colors) : current;
}
