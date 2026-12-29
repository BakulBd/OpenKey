import { markApplied } from '@openkey/core';
import type { History, LayerId } from '@openkey/core';

export function afterWrite<T>(current: History<T>, sent: History<T>): History<T> {
  return markApplied(current, sent.present);
}

export function layerRevision(layer: LayerId, shape?: string): string {
  return JSON.stringify([layer, shape]);
}
