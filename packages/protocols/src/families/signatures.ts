import type { HidDeviceGroup } from '@openkey/hid';
import type { PlannedAdapter } from '../registry.js';
import { boards } from './kaleidoscope/boards.js';
import { kaleidoscopeProtocol } from './kaleidoscope/protocol.js';

/**
 * Families that a HID connection can only name, never configure. Kaleidoscope keyboards also show up
 * in the browser's HID chooser, but their settings are reached over USB serial, so this signature
 * tells the owner where to connect them instead of leaving them with an unknown device.
 */
export const kaleidoscopeSignature: PlannedAdapter = {
  id: kaleidoscopeProtocol.id,
  name: kaleidoscopeProtocol.name,
  family: kaleidoscopeProtocol.family,
  manifest: {
    ...kaleidoscopeProtocol.manifest,
    // Nothing is configured over the HID link this signature describes.
    transports: { input: ['usb'], configuration: [] },
  },
  blockers: ['Configured over USB serial, not HID.'],
  signature(g: HidDeviceGroup) {
    const { vendorId, productId } = g.identity;
    const board = boards.find(([v, p]) => v === vendorId && p === productId);
    return board
      ? {
          applicable: true,
          score: 20,
          reasons: [
            `${board[2]} is configured over USB serial: disconnect, then use “Connect a serial keyboard” on the start page`,
          ],
          rejections: [],
        }
      : { applicable: false, score: 0, reasons: [], rejections: ['not a Kaleidoscope USB ID'] };
  },
};

export const SIGNATURE_ADAPTERS: readonly PlannedAdapter[] = [kaleidoscopeSignature];
