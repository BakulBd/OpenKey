export const ANNEPRO2_PROTOCOL_ID = 'annepro2';
export const SOURCE = 'OpenRGB Anne Pro 2 USB detection, LED positions and direct lighting reports';
export const MODEL = 'Obinslab Anne Pro 2';
export const INTERFACE = 1;

// The 64-byte HIDAPI write includes the unnumbered report's leading zero.
export const PAYLOAD_BYTES = 63;
export const GAP_MS = 50;
export const CELLS = 5 * 14;
export const PART_BYTES = 51;
export const PARTS = Math.ceil((CELLS * 3) / PART_BYTES);

// Only the matrix colour command, including its destination and mode.
export const ALLOWED_PREFIX = Object.freeze([0x7b, 0x10, 0x41]);
export const ALLOWED_COMMAND = Object.freeze([0, 0, 0x7d, 0x20, 3, 0xff, 2]);
