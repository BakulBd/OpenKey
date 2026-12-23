/**
 * Physical keyboard layout. Positions are in key units (1u = one standard keycap) so the UI can
 * render any board without hard-coded geometry. `slot` is the firmware's key index; `light` is
 * the LED index. Both are protocol/model facts and live in profile JSON, never in UI code.
 */
export interface PhysicalKey {
  id: string;
  label: string;
  /** Firmware key-matrix slot used by keymap writes. */
  slot: number;
  /** LED index used by per-key lighting. */
  light: number | null;
  /** Default HID Keyboard usage the key produces. */
  usage: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Clockwise turn in degrees about the key's own centre (Alice and split boards). */
  angle?: number;
  /** True when the vendor disallows remapping this key on the Fn layer. */
  fnLocked?: boolean;
}

export interface KeyboardLayout {
  id: string;
  name: string;
  /** Overall size in key units. */
  width: number;
  height: number;
  keys: PhysicalKey[];
  /** Non-key controls (knob, screen) for rendering only. */
  extras?: { id: string; kind: 'knob' | 'screen'; x: number; y: number; w: number; h: number }[];
  source: string;
}

/** Wide Enter and long left Shift (ANSI), or tall Enter and a key beside left Shift (ISO). */
export interface KeyShape {
  id: string;
  shape: 'ansi' | 'iso';
}

type Box = Pick<PhysicalKey, 'x' | 'y' | 'w' | 'h' | 'angle'>;
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * Turns a key `angle` degrees clockwise about a point, the way KLE, QMK and ZMK describe angled keys.
 * The result keeps the key's size and moves its centre, so code that works from key centres (arrow-key
 * navigation, lighting effects) needs no knowledge of the turn.
 */
export function turnKey<K extends Box>(key: K, angle: number, originX: number, originY: number): K {
  if (!angle) return key;
  const rad = (angle * Math.PI) / 180;
  const dx = key.x + key.w / 2 - originX;
  const dy = key.y + key.h / 2 - originY;
  return {
    ...key,
    x: round(originX + dx * Math.cos(rad) - dy * Math.sin(rad) - key.w / 2),
    y: round(originY + dx * Math.sin(rad) + dy * Math.cos(rad) - key.h / 2),
    angle: round((key.angle ?? 0) + angle),
  };
}

/** The upright rectangle a key covers, including its turn. */
export function keyBounds(key: Box): { left: number; top: number; right: number; bottom: number } {
  if (!key.angle) return { left: key.x, top: key.y, right: key.x + key.w, bottom: key.y + key.h };
  const rad = (key.angle * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const halfW = (key.w * cos + key.h * sin) / 2;
  const halfH = (key.w * sin + key.h * cos) / 2;
  const cx = key.x + key.w / 2;
  const cy = key.y + key.h / 2;
  return { left: cx - halfW, top: cy - halfH, right: cx + halfW, bottom: cy + halfH };
}

/** Moves keys so the board starts at 0,0 and returns its overall size. */
export function fitKeys(keys: readonly PhysicalKey[]): {
  keys: PhysicalKey[];
  width: number;
  height: number;
} {
  if (!keys.length) return { keys: [], width: 1, height: 1 };
  const boxes = keys.map(keyBounds);
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  return {
    keys: keys.map((k) => ({ ...k, x: k.x - left, y: k.y - top })),
    width: Math.max(...boxes.map((b) => b.right)) - left,
    height: Math.max(...boxes.map((b) => b.bottom)) - top,
  };
}

export function keyBySlot(layout: KeyboardLayout, slot: number): PhysicalKey | undefined {
  return layout.keys.find((k) => k.slot === slot);
}
