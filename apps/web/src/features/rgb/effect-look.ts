import { hexToRgb } from '@openkey/core';
import type { Direction, EffectCatalog, PhysicalKey, Rgb, RgbConfig } from '@openkey/core';

/**
 * Drawings of the lighting effects keyboards have built in. A keyboard only gives an effect a name or
 * a number, so the drawing follows what the name says ("Wave", "Ripple") and not the firmware's exact
 * pattern or timing. A name that does not say what happens gets no drawing.
 */
export type Look =
  | 'off'
  | 'static'
  | 'gradient'
  | 'breathe'
  | 'heartbeat'
  | 'cycle'
  | 'wave'
  | 'radial'
  | 'spin'
  | 'spiral'
  | 'beacon'
  | 'snake'
  | 'scan'
  | 'sine'
  | 'twinkle'
  | 'rain'
  | 'burst'
  | 'fire'
  | 'press'
  | 'press-off'
  | 'ripple'
  | 'cross';

/** Looks that follow the keys that are pressed. */
const TYPED: ReadonlySet<Look> = new Set(['press', 'press-off', 'ripple', 'cross']);
export const followsTyping = (look: Look): boolean => TYPED.has(look);

/** The first rule that fits decides; null means the words do not describe a picture. */
const RULES: readonly (readonly [Look | null, RegExp])[] = [
  ['off', /^(all off|off|none|led off)$/],
  [
    null,
    /built-in|underglow|^custom|\bper-key|music|\bown (light|colou?r)|no controls|^default|(game|position) mode|^gaming|^current$|^identify|pulse grid|^mix /,
  ],
  ['radial', /out.?in\b|cent(er|re)|\bmid\b|to the middle|outward|radia|^fountain|^spring$/],
  ['cross', /cross(?!ing)|nexus|reactive row|laser|^shoot$|^launch$|traverse/],
  ['press-off', /^single off$/],
  ['ripple', /ripple|splash|explode/],
  [
    'press',
    /reacti|single (key|on)|key press|type key|typing|shadow|press and|flash away|fading trace/,
  ],
  ['spiral', /spiral/],
  ['beacon', /beacon/],
  ['spin', /pinwheel|windmill|rotat|tornado|vortex|spin|roulette|wheel|radar|storm|circle|^loop$/],
  ['snake', /snake|serpentine|marquee|running light|^train$|^traffic$/],
  ['fire', /^(running )?fire$/],
  ['twinkle', /star|twinkl|glitter|galaxy|shimmer|flashing|cells|jellybean|pixel/],
  ['burst', /firework|bloom|flower|blossom|petal/],
  ['sine', /\bsine\b|^curve$|wave (bar|motion)/],
  ['scan', /scan|visor|sweep/],
  ['heartbeat', /heart ?(beat|rate)/],
  ['breathe', /breath|dimming|^fade$|^(colou?r )?pulse$|pulsating/],
  ['gradient', /gradient (up|left)|static gradient/],
  [
    'wave',
    /wave|waterfall|band|left.?right|up.?down|flow|roll|surf|tide|stream|drift|cloud|chevron|diagonal|tilt|aurora|^rainbow$|^river$/,
  ],
  ['rain', /rain(?!bow)|falling|snow|matrix|meteor|comet|quicksand/],
  ['cycle', /spectrum|cycle|shift|neon|colou?rful|water colou?r|^gradient$|pendulum/],
  ['static', /static|solid|steady|constant|^const$|always on|fixed on/],
];

/** Drivers number some effects ("5 · Breathing", "05. CYCLE LEFT RIGHT"); the number is no word. */
const plain = (name: string) => name.toLowerCase().replace(/^(\d+\s*[·.]\s*)+/, '');

export function lookOf(name: string): Look | null {
  const words = plain(name);
  return RULES.find(([, rule]) => rule.test(words))?.[0] ?? null;
}

/** Everything a drawing depends on; levels run from 0 to 1. */
export interface Scene {
  look: Look;
  color: Rgb;
  color2?: Rgb | undefined;
  rainbow: boolean;
  brightness: number;
  speed: number;
  direction: Direction | 'diagonal' | 'chevron';
  rowOnly?: boolean | undefined;
}

const WHITE: Rgb = { r: 235, g: 240, b: 255 };
const share = (v: number, { min, max }: { min: number; max: number }) =>
  max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0.5;

/** The drawing for the settings on the page, or null when there is none for this effect. */
export function sceneOf(config: RgbConfig, catalog: EffectCatalog): Scene | null {
  const effect = catalog.effects.find((e) => e.id === config.effect);
  const look = effect && lookOf(effect.name);
  if (!effect || !look) return null;
  const { controls } = effect;
  const words = plain(effect.name);
  // A keyboard on which no effect has a colour, by control or by name, has lights of one colour.
  const oneColour = !catalog.effects.some(
    (e) => e.controls.color || e.controls.colorful || /rainbow|spectrum|colou?r|neon/i.test(e.name),
  );
  const own = controls.color && !(controls.colorful && config.colorful);
  return {
    look,
    color: oneColour ? WHITE : config.color,
    color2: controls.color2 && own ? (config.color2 ?? config.color) : undefined,
    rainbow: !oneColour && (!own || (look !== 'static' && /rainbow|jellybean/.test(words))),
    brightness: controls.brightness ? share(config.brightness, catalog.brightness) : 1,
    speed: controls.speed ? share(config.speed, catalog.speed) : 0.5,
    direction: controls.direction.includes(config.direction)
      ? config.direction
      : (effect.runs ?? directionOf(words, look)),
    rowOnly: effect.rowOnly,
  };
}

/** Way an effect without a direction setting most likely runs, by its name. */
function directionOf(words: string, look: Look): Scene['direction'] {
  if (words.includes('chevron')) return 'chevron';
  if (/diagonal|tilt/.test(words)) return 'diagonal';
  if (/vertical|up.?(and )?down|waterfall/.test(words) || look === 'rain') return 'down';
  return /inwards|to the middle/.test(words) ? 'inwards' : 'right';
}

/** Key centres in key units, and the order in which a light runs along the rows. */
export interface Board {
  keys: readonly { x: number; y: number }[];
  width: number;
  height: number;
  /** Place of every key on the way of a snake, 0 to 1. */
  path: readonly number[];
  /** Keys a person types on; the drawing presses these by itself. */
  letters: readonly number[];
}

/** Use the key centre to put the tall ISO Enter on the home row. */
const rowOf = ({ y }: { y: number }) => Math.round(y - 0.5);

export function boardOf(all: readonly PhysicalKey[]): Board {
  const left = Math.min(...all.map((k) => k.x));
  const top = Math.min(...all.map((k) => k.y));
  const keys = all.map((k) => ({ x: k.x + k.w / 2 - left, y: k.y + k.h / 2 - top }));
  const row = (i: number) => rowOf(keys[i]!);
  const order = keys
    .map((_, i) => i)
    .sort((a, b) => row(a) - row(b) || (keys[a]!.x - keys[b]!.x) * (row(a) % 2 ? -1 : 1));
  const path = new Array<number>(keys.length);
  order.forEach((key, place) => (path[key] = place / keys.length));
  const letters = 'openkey'
    .split('')
    .flatMap((c) => all.findIndex((k) => k.label.toLowerCase() === c))
    .filter((i) => i >= 0);
  return {
    keys,
    width: Math.max(1, ...all.map((k) => k.x + k.w - left)),
    height: Math.max(1, ...all.map((k) => k.y + k.h - top)),
    path,
    letters: letters.length ? letters : order.filter((_, i) => i % 5 === 2),
  };
}

export interface Press {
  key: number;
  /** Second of the drawing in which the key went down. */
  at: number;
}

const BEAT = 0.55;
const REMEMBERED = 4;
/** The presses the drawing makes by itself: it types "openkey" over and over. */
export function ownPresses(board: Board, t: number): Press[] {
  const last = Math.floor(t / BEAT);
  const out: Press[] = [];
  for (let n = Math.max(0, last - REMEMBERED); n <= last; n++)
    out.push({ key: board.letters[n % board.letters.length]!, at: n * BEAT });
  return out;
}

/** A fixed "random" number from 0 to 1, so that the same second always looks the same. */
function chance(a: number, b = 0, c = 0): number {
  const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return v - Math.floor(v);
}
const fract = (v: number) => v - Math.floor(v);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const hump = (phase: number) => (0.5 + 0.5 * Math.cos(2 * Math.PI * phase)) ** 2;

/** Colour of a key without light. */
export const UNLIT = '#2a302d';
const DARK = hexToRgb(UNLIT);

function rainbowColour(hue: number): Rgb {
  const channel = (n: number) => {
    const k = (n + fract(hue) * 6) % 6;
    return Math.round(255 * (1 - 0.92 * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return { r: channel(5), g: channel(3), b: channel(1) };
}
const hex = ({ r, g, b }: Rgb) =>
  `#${((1 << 24) | (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)).toString(16).slice(1)}`;
const mix = (a: Rgb, b: Rgb, part: number): Rgb => ({
  r: a.r + (b.r - a.r) * part,
  g: a.g + (b.g - a.g) * part,
  b: a.b + (b.b - a.b) * part,
});

/** Light of one key: how strong, and its place in the rainbow. */
type Light = readonly [level: number, hue: number];
/** Key units from one crest of a wave to the next. */
const CREST = 11;

function painter(s: Scene, b: Board, t: number, presses: readonly Press[]): (i: number) => Light {
  /** Rounds a second. */
  const rate = 0.12 + s.speed * 0.6;
  const middle = { x: b.width / 2, y: b.height / 2 };
  /** Distance along the direction of the effect. */
  const along = ({ x, y }: { x: number; y: number }) =>
    ({
      left: b.width - x,
      right: x,
      up: b.height - y,
      down: y,
      diagonal: (x + y * 2) * 0.8,
      chevron: x - Math.abs(y - middle.y) * 1.2,
      clockwise: x,
      anticlockwise: b.width - x,
      inwards: x,
      outwards: x,
    })[s.direction];
  const vertical = s.direction === 'up' || s.direction === 'down';
  const length = vertical ? b.height : b.width;
  const crest = vertical ? b.height * 1.4 : CREST;
  const radius = ({ x, y }: { x: number; y: number }) =>
    Math.hypot(x - middle.x, (y - middle.y) * 1.3);
  const turn = ({ x, y }: { x: number; y: number }) =>
    Math.atan2(y - middle.y, x - middle.x) / (2 * Math.PI);
  const sense = s.direction === 'anticlockwise' || s.direction === 'left' ? -1 : 1;
  const inward = s.direction === 'inwards' ? -1 : 1;
  const moving = (phase: number): Light => [s.rainbow ? 1 : 0.06 + 0.94 * hump(phase), phase];

  /** The strongest light any press throws on a key. */
  const pressed = (i: number, reach: (from: Press, age: number) => number): Light => {
    let best: Light = [0, 0];
    for (const p of presses) {
      const age = t - p.at;
      if (age < 0) continue;
      const level = clamp(reach(p, age));
      if (level > best[0]) best = [level, chance(p.key, Math.round(p.at * 10))];
    }
    return best;
  };
  const away = (i: number, p: Press) => ({
    dx: Math.abs(b.keys[i]!.x - b.keys[p.key]!.x),
    dy: Math.abs(b.keys[i]!.y - b.keys[p.key]!.y),
  });
  const fade = 0.7 + (1 - s.speed) * 0.7;

  switch (s.look) {
    case 'off':
      return () => [0, 0];
    case 'static':
      return (i) => [1, b.keys[i]!.x / b.width];
    case 'gradient':
      return (i) => {
        const at = along(b.keys[i]!) / length;
        return [s.rainbow ? 1 : 0.15 + 0.85 * at, at * 0.85];
      };
    case 'breathe': {
      const round = t * rate;
      return () => [0.5 - 0.5 * Math.cos(2 * Math.PI * round), Math.floor(round) * 0.17];
    }
    case 'heartbeat': {
      const at = fract(t * (0.5 + s.speed));
      const beat = (from: number, strength: number) =>
        at < from ? 0 : strength * Math.exp(-(at - from) * 11);
      const level = clamp(Math.max(beat(0, 1), beat(0.22, 0.75)));
      return () => [level, 0.97];
    }
    case 'cycle':
      return () => [1, t * rate * 0.5];
    case 'wave':
      return (i) => moving(along(b.keys[i]!) / crest - t * rate);
    case 'radial':
      return (i) => moving((radius(b.keys[i]!) / CREST) * inward - t * rate);
    case 'spin':
      return (i) => {
        const at = turn(b.keys[i]!) * sense - t * rate * 0.6;
        return [s.rainbow ? 1 : 0.06 + 0.94 * hump(at * 2), at];
      };
    case 'spiral':
      return (i) => moving(turn(b.keys[i]!) * sense + radius(b.keys[i]!) / CREST - t * rate);
    case 'beacon': {
      const angle = 2 * Math.PI * t * rate * 0.5 * sense;
      return (i) => {
        const { x, y } = b.keys[i]!;
        return moving(((x - middle.x) * Math.cos(angle) + (y - middle.y) * Math.sin(angle)) / 14);
      };
    }
    case 'snake': {
      const head = fract(t * rate * 0.35);
      return (i) => {
        const at = sense < 0 ? 1 - b.path[i]! : b.path[i]!;
        const behind = fract(head - at) * b.keys.length;
        return [clamp(1 - behind / 9), at];
      };
    }
    case 'scan': {
      const at = fract(t * rate * 0.7);
      const place = (at < 0.5 ? at * 2 : 2 - at * 2) * length;
      return (i) => [clamp(1.25 - Math.abs(along(b.keys[i]!) - place) / 1.7), place / length];
    }
    case 'sine':
      return (i) => {
        const { x, y } = b.keys[i]!;
        const line =
          middle.y + b.height * 0.36 * Math.sin(2 * Math.PI * (x / 9 - t * rate * sense));
        return [clamp(1.3 - Math.abs(y - line) / 1.05), x / b.width];
      };
    case 'twinkle':
      return (i) => {
        const at = t * (0.3 + s.speed * 0.7) + chance(i);
        const round = Math.floor(at);
        if (chance(i, round) > 0.42) return [0, 0];
        return [Math.sin(Math.PI * fract(at)) ** 2, chance(i, round, 1)];
      };
    case 'rain':
      return (i) => {
        const key = b.keys[i]!;
        const lane = Math.round((vertical ? key.x : key.y) - 0.5);
        const tail = vertical ? 2.6 : 5;
        const way = length + tail + 1;
        const at = (t * (4 + s.speed * 12) * (vertical ? 0.6 : 1)) / way + chance(lane, 5);
        const round = Math.floor(at);
        if (chance(lane, round) < 0.2) return [0, 0];
        const behind = fract(at) * way - along(key);
        return [behind < 0 ? 0 : clamp(1.1 - behind / tail), chance(lane, round, 1)];
      };
    case 'burst': {
      const every = 1.1 - s.speed * 0.6;
      const now = Math.floor(t / every);
      return (i) => {
        let best: Light = [0, 0];
        for (let n = now - 2; n <= now; n++) {
          const from = b.keys[Math.floor(chance(n, 3) * b.keys.length)]!;
          const age = (t - n * every) / (every * 2.4);
          const d = Math.hypot(b.keys[i]!.x - from.x, b.keys[i]!.y - from.y);
          const level = clamp(1.2 - Math.abs(d - age * 5) / 1.3) * (1 - age);
          if (level > best[0]) best = [level, chance(n, 9)];
        }
        return best;
      };
    }
    case 'fire':
      return (i) => {
        const { x, y } = b.keys[i]!;
        const height = 1 - y / b.height;
        const flicker =
          Math.sin(x * 1.9 + t * (3 + s.speed * 5)) * 0.5 +
          Math.sin(x * 0.7 - t * (2 + s.speed * 3) + y) * 0.5;
        const level = clamp(1.15 - height * 1.3 + flicker * 0.38);
        return [level, 0.01 + level * 0.12];
      };
    case 'press':
      return (i) => pressed(i, (p, age) => (p.key === i ? 1.1 - age / fade : 0));
    case 'press-off':
      return (i) => [1 - pressed(i, (p, age) => (p.key === i ? 1.1 - age / fade : 0))[0], 0.55];
    case 'ripple':
      return (i) =>
        pressed(i, (p, age) => {
          const { dx, dy } = away(i, p);
          const front = age * (6 + s.speed * 9);
          return clamp(1.2 - Math.abs(Math.hypot(dx, dy) - front) / 1.25) * clamp(1 - front / 14);
        });
    case 'cross':
      return (i) =>
        pressed(i, (p, age) => {
          const { dx, dy } = away(i, p);
          const sameRow = s.rowOnly ? rowOf(b.keys[i]!) === rowOf(b.keys[p.key]!) : dy < 0.4;
          const far = sameRow ? dx : !s.rowOnly && dx < 0.6 ? dy : Infinity;
          return far <= age * (14 + s.speed * 20) ? 1.1 - age / fade - far * 0.03 : 0;
        });
  }
}

/** The colour of every key, `t` seconds into the drawing. */
export function paint(s: Scene, b: Board, t: number, presses: readonly Press[]): string[] {
  const light = painter(s, b, t, presses);
  // The lowest step of a slider is dim, not dark, unless it is zero.
  const power = s.brightness === 0 ? 0 : 0.3 + 0.7 * s.brightness;
  const rainbow = s.rainbow || (s.look === 'cycle' && !s.color2);
  return b.keys.map((_, i) => {
    const [level, hue] = light(i);
    const color = rainbow ? rainbowColour(hue) : s.color;
    const lit = s.color2 && !rainbow ? mix(s.color2, color, level) : mix(DARK, color, level);
    return hex(mix(DARK, lit, power));
  });
}

/** A second at which the drawing shows what it is about, for people who asked for less motion. */
export const stillAt = ({ look, speed }: Scene): number =>
  look === 'breathe' ? 0.5 / (0.12 + speed * 0.6) : look === 'heartbeat' ? 0.02 : 1.32;
