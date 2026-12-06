/**
 * Logitech G-Series wired RGB keyboard protocol (clean-room MIT from public g810-led facts).
 *
 * Covers 12 iconic wired Logitech G keyboards on VID 0x046D (`C32B..C342`) that use
 * 20-byte (report ID 0x11) and 64-byte (report ID 0x12) vendor HID LED frames.
 * Wireless HID++ keyboards (G915, G815) remain on the separate `logitech-hidpp` adapter.
 */
export const LOGITECH_GLED_PROTOCOL_ID = 'logitech-gled';
export const LOGITECH_VID = 0x046d;
export const LOGITECH_GLED_REPORT_SHORT = 0x11; // 19B payload (20B incl. report ID)
export const LOGITECH_GLED_REPORT_LONG = 0x12; // 63B payload (64B incl. report ID)

export interface LogitechGledModel {
  productId: number;
  model: string;
  size: 'tkl' | 'full';
  /** Command prefix bytes [cmd0, cmd1] for native effects (report 0x11). */
  fxPrefix: [number, number];
  /** Per-key RGB supported (G410/G512/G513/G610/G810/G910/G Pro). */
  perKey: boolean;
  /** Per-key report 0x12 key-group prefix (after report ID 0x12). */
  keyGroupPrefix: readonly number[];
  /** Commit frame payload (after report ID 0x11), or null for non-transactional boards (G213/G413). */
  commitPayload: readonly number[] | null;
}

const G810_COMMIT = [0xff, 0x0c, 0x5a];
const G910_COMMIT = [0xff, 0x0f, 0x5d];
const G810_KEY_PREFIX = [0xff, 0x0c, 0x3a, 0x00, 0x01, 0x00, 0x0e];
const G910_KEY_PREFIX = [0xff, 0x0f, 0x3d, 0x00, 0x01, 0x00, 0x0e];

export const LOGITECH_GLED_MODELS: readonly LogitechGledModel[] = [
  {
    productId: 0xc331,
    model: 'G810 Orion Spectrum',
    size: 'full',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc337,
    model: 'G810 Orion Spectrum (Rev 2)',
    size: 'full',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc339,
    model: 'G Pro Mechanical Gaming Keyboard',
    size: 'tkl',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc33c,
    model: 'G513 Carbon / Silver RGB',
    size: 'full',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc342,
    model: 'G512 Carbon / SE RGB',
    size: 'full',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc330,
    model: 'G410 Atlas Spectrum',
    size: 'tkl',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc333,
    model: 'G610 Orion Brown / Red',
    size: 'full',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc338,
    model: 'G610 Orion (Rev 2)',
    size: 'full',
    fxPrefix: [0x0d, 0x3c],
    perKey: true,
    keyGroupPrefix: G810_KEY_PREFIX,
    commitPayload: G810_COMMIT,
  },
  {
    productId: 0xc32b,
    model: 'G910 Orion Spark',
    size: 'full',
    fxPrefix: [0x10, 0x3c],
    perKey: true,
    keyGroupPrefix: G910_KEY_PREFIX,
    commitPayload: G910_COMMIT,
  },
  {
    productId: 0xc335,
    model: 'G910 Orion Spectrum',
    size: 'full',
    fxPrefix: [0x10, 0x3c],
    perKey: true,
    keyGroupPrefix: G910_KEY_PREFIX,
    commitPayload: G910_COMMIT,
  },
  {
    productId: 0xc336,
    model: 'G213 Prodigy',
    size: 'full',
    fxPrefix: [0x0c, 0x3c],
    perKey: false,
    keyGroupPrefix: [],
    commitPayload: null,
  },
  {
    productId: 0xc33a,
    model: 'G413 Carbon / Silver',
    size: 'full',
    fxPrefix: [0x0c, 0x3c],
    perKey: false,
    keyGroupPrefix: [],
    commitPayload: null,
  },
];

export function logitechGledModel(
  vendorId: number,
  productId: number,
): LogitechGledModel | undefined {
  if (vendorId !== LOGITECH_VID) return undefined;
  return LOGITECH_GLED_MODELS.find((m) => m.productId === productId);
}
