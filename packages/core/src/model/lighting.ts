import type { KeyboardLayout } from './layout.js';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** The four flat directions every lighting protocol with a direction knows. */
export type PlaneDirection = 'left' | 'right' | 'up' | 'down';
/** Plus the rotating and radial directions some firmwares offer (Winbond MK870 and siblings). */
export type Direction = PlaneDirection | 'clockwise' | 'anticlockwise' | 'inwards' | 'outwards';

export const PLANE_DIRECTIONS: readonly PlaneDirection[] = ['left', 'right', 'up', 'down'];

/** The direction as one of the four flat ones; others fall back to `fallback`. */
export function planeDirection(d: Direction, fallback: PlaneDirection = 'left'): PlaneDirection {
  return (PLANE_DIRECTIONS as readonly string[]).includes(d) ? (d as PlaneDirection) : fallback;
}

/** Global lighting effect configuration. Field ranges come from the active effect catalog. */
export interface RgbConfig {
  effect: number;
  color: Rgb;
  /** "Colourful"/rainbow flag – the effect cycles colours instead of using `color`. */
  colorful: boolean;
  /** Second colour, for effects that blend two (see `controls.color2`). */
  color2?: Rgb;
  brightness: number;
  speed: number;
  direction: Direction;
}

/** Which controls an effect honours. Lets the UI show only meaningful sliders. */
export interface EffectDescriptor {
  id: number;
  name: string;
  controls: {
    color: boolean;
    /** The effect also uses a second colour. */
    color2?: boolean;
    colorful: boolean;
    brightness: boolean;
    speed: boolean;
    direction: Direction[];
  };
  /** The only colours of this effect, where the others take any. */
  palette?: readonly Rgb[];
  /** Way an effect without a direction setting runs, where an owner has seen it. For drawings. */
  runs?: Direction;
  /** The preview spreads light only along the row of the pressed key. */
  rowOnly?: boolean;
}

export interface EffectCatalog {
  effects: EffectDescriptor[];
  /** Hardware with indexed colours can offer its exact palette instead of a free-form picker. */
  palette?: readonly Rgb[];
  /** A colour as the keyboard keeps it, where that is not exactly the one chosen. For comparing. */
  storedColor?: (color: Rgb) => Rgb;
  brightness: { min: number; max: number };
  speed: { min: number; max: number };
  /** Effect id that turns the backlight off, if any. */
  offEffect?: number;
  /** Effect id that shows the per-key (custom) colour table. */
  customEffect?: number;
  /** Per-key mode chooses which keys are lit; all of them show the same colour. */
  keysShareColor?: boolean;
  /** The firmware lights the Caps Lock key white while Caps Lock is on, whatever the effect. */
  capsLockTurnsWhite?: boolean;
}

/**
 * The part of a configuration its effect actually uses. Written and read-back values are compared
 * on this: a keyboard need not keep, say, the direction for an effect that has none.
 */
export function usedRgbFields(c: RgbConfig, catalog: EffectCatalog): Partial<RgbConfig> {
  const use = catalog.effects.find((e) => e.id === c.effect)?.controls;
  if (!use) return c;
  const stored = catalog.storedColor ?? ((color: Rgb) => color);
  return {
    effect: c.effect,
    // While an effect runs through all colours, the one chosen before is not in use.
    ...(use.color && !(use.colorful && c.colorful) ? { color: stored(c.color) } : {}),
    ...(use.colorful ? { colorful: c.colorful } : {}),
    ...(use.color2 && c.color2 ? { color2: stored(c.color2) } : {}),
    ...(use.brightness ? { brightness: c.brightness } : {}),
    ...(use.speed ? { speed: c.speed } : {}),
    ...(use.direction.length ? { direction: c.direction } : {}),
  };
}

/** Per-key colours keyed by LED index. */
export type PerKeyRgb = Record<number, Rgb>;

/**
 * A lighting zone that is not a key and takes one colour for the whole zone (a knob ring, side
 * light bars …). Most keyboards expose only the colour. Optional fields describe any additional
 * controls the zone supports.
 */
export interface LightZone {
  id: string;
  name: string;
  color: Rgb;
  /** The zone runs through all colours instead of showing `color`. */
  colorful?: boolean;
  on?: boolean;
  /** Number of the zone's own effect, from 0 to `modes` - 1. */
  mode?: number;
  modes?: number;
  /** In percent. */
  brightness?: number;
  /** In percent. */
  speed?: number;
}

/** Colour is required for every zone. Other controls are available only where advertised. */
export type LightZoneChange = Omit<LightZone, 'name' | 'modes'>;

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => (v & 0xff).toString(16).padStart(2, '0')).join('')}`;
}

export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Invalid colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return { r: (n >> 16) & 0xff, g: (n >> 8) & 0xff, b: n & 0xff };
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

/** Preset spatial generators for the per-key RGB studio. */
export type PerKeyPatternId =
  'rainbow-wave' | 'rainbow-spiral' | 'gradient' | 'radial' | 'gaming-wasd';

export const PER_KEY_PATTERNS: readonly PerKeyPatternId[] = [
  'rainbow-wave',
  'rainbow-spiral',
  'gradient',
  'radial',
  'gaming-wasd',
];

/** Convert HSV (hue 0–360, saturation 0–1, value 0–1) into 8-bit RGB. */
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const val = Math.max(0, Math.min(1, v));
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  const [r1, g1, b1] =
    hue < 60
      ? [c, x, 0]
      : hue < 120
        ? [x, c, 0]
        : hue < 180
          ? [0, c, x]
          : hue < 240
            ? [0, x, c]
            : hue < 300
              ? [x, 0, c]
              : [c, 0, x];
  return {
    r: clamp((r1 + m) * 255, 0, 255),
    g: clamp((g1 + m) * 255, 0, 255),
    b: clamp((b1 + m) * 255, 0, 255),
  };
}

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: clamp(a.r + (b.r - a.r) * k, 0, 255),
    g: clamp(a.g + (b.g - a.g) * k, 0, 255),
    b: clamp(a.b + (b.b - a.b) * k, 0, 255),
  };
}

/** HID keyboard usages highlighted by the Gaming WASD preset (W, A, S, D, arrows, Esc, Space). */
const GAMING_HIGHLIGHT_USAGES = new Set<number>([
  0x1a,
  0x04,
  0x16,
  0x07, // W A S D
  0x4f,
  0x50,
  0x51,
  0x52, // Right Left Down Up
  0x29,
  0x2c, // Esc, Space
]);

/**
 * Generate a spatial per-key colour map for any physical keyboard layout.
 * Produces pure LED-indexed colours ready to stage in the per-key editor; nothing is written to hardware.
 */
export function generatePerKeyPattern(
  layout: KeyboardLayout,
  pattern: PerKeyPatternId,
  primary: Rgb,
  secondary: Rgb = { r: 255, g: 59, b: 129 },
): PerKeyRgb {
  const lit = layout.keys.filter((k) => k.light !== null);
  if (!lit.length) return {};

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const centers = lit.map((k) => {
    const cx = k.x + k.w / 2;
    const cy = k.y + k.h / 2;
    if (cx < minX) minX = cx;
    if (cx > maxX) maxX = cx;
    if (cy < minY) minY = cy;
    if (cy > maxY) maxY = cy;
    return { key: k, cx, cy };
  });

  const spanX = Math.max(maxX - minX, 1e-6);
  const spanY = Math.max(maxY - minY, 1e-6);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const maxRadius = Math.max(Math.hypot(spanX / 2, spanY / 2), 1e-6);

  const out: PerKeyRgb = {};
  for (const { key, cx, cy } of centers) {
    const light = key.light!;
    const nx = (cx - minX) / spanX;
    const ny = (cy - minY) / spanY;
    switch (pattern) {
      case 'rainbow-wave':
        out[light] = hsvToRgb(nx * 360, 1, 1);
        break;
      case 'rainbow-spiral': {
        const angleDeg = (Math.atan2(cy - midY, cx - midX) * 180) / Math.PI;
        const rNorm = Math.hypot(cx - midX, cy - midY) / maxRadius;
        out[light] = hsvToRgb(angleDeg + rNorm * 90 + 180, 1, 1);
        break;
      }
      case 'gradient':
        out[light] = lerpRgb(primary, secondary, (nx + ny) / 2);
        break;
      case 'radial': {
        const rNorm = Math.min(1, Math.hypot(cx - midX, cy - midY) / maxRadius);
        out[light] = lerpRgb(primary, secondary, rNorm);
        break;
      }
      case 'gaming-wasd':
        out[light] = GAMING_HIGHLIGHT_USAGES.has(key.usage) ? { ...primary } : { ...secondary };
        break;
    }
  }
  return out;
}
