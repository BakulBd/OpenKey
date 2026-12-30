import { describe, expect, it } from 'vitest';
import type { EffectCatalog, EffectDescriptor, RgbConfig } from '@openkey/core';
import { getLayout } from '@openkey/devices';
import {
  UNLIT,
  boardOf,
  followsTyping,
  lookOf,
  ownPresses,
  paint,
  sceneOf,
  stillAt,
} from '../../apps/web/src/features/rgb/effect-look.js';
import type { Look, Scene } from '../../apps/web/src/features/rgb/effect-look.js';

const layout = getLayout('ak820-max');
const board = boardOf(layout.keys);
const keyAt = (label: string) => layout.keys.findIndex((k) => k.label === label);

const LOOKS: Look[] = [
  'static',
  'gradient',
  'breathe',
  'heartbeat',
  'cycle',
  'wave',
  'radial',
  'spin',
  'spiral',
  'beacon',
  'snake',
  'scan',
  'sine',
  'twinkle',
  'rain',
  'burst',
  'fire',
  'press',
  'press-off',
  'ripple',
  'cross',
];
const scene = (look: Look, more: Partial<Scene> = {}): Scene => ({
  look,
  color: { r: 255, g: 80, b: 0 },
  rainbow: false,
  brightness: 1,
  speed: 0.5,
  direction: look === 'rain' ? 'down' : 'right',
  ...more,
});
const frame = (s: Scene, t: number, presses = ownPresses(board, t)) => paint(s, board, t, presses);
const lit = (colours: string[]) => colours.filter((c) => c !== UNLIT).length;

describe('the look of an effect', () => {
  it.each<[string, Look | null]>([
    ['Wave', 'wave'],
    ['Traverse wave', 'cross'],
    ['Center wave', 'radial'],
    ['Sine wave', 'sine'],
    ['5 · Cycle Left Right', 'wave'],
    ['0 · 00. None', 'off'],
    ['13 · 13. RAINBOW BEACON', 'beacon'],
    ['Neon (rainbow)', 'cycle'],
    ['Rain Drop', 'rain'],
    ['Breathing Rainbow', 'breathe'],
    ['Solid reactive multi-cross', 'cross'],
    ['Solid splash', 'ripple'],
    ['Solid colour', 'static'],
    ['Serpentine trail', 'snake'],
    ['Reactive Trail', 'press'],
    ['Single Off', 'press-off'],
    ['Fireworks', 'burst'],
    ['Fire', 'fire'],
    // A name that says nothing about the picture gets no drawing.
    ['Built-in effect 12', null],
    ['Custom (per-key colours)', null],
    ['Unity (keeps its own colours)', null],
    ['Rich and honored', null],
  ])('%s', (name, look) => expect(lookOf(name)).toBe(look));

  const effect = (
    name: string,
    controls: Partial<EffectDescriptor['controls']> = {},
  ): EffectDescriptor => ({
    id: 1,
    name,
    controls: {
      color: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: [],
      ...controls,
    },
  });
  const catalog = (...effects: EffectDescriptor[]): EffectCatalog => ({
    effects,
    brightness: { min: 0, max: 4 },
    speed: { min: 1, max: 5 },
  });
  const config: RgbConfig = {
    effect: 1,
    color: { r: 1, g: 2, b: 3 },
    colorful: false,
    brightness: 2,
    speed: 5,
    direction: 'left',
  };

  it('takes over the settings the effect has, and only those', () => {
    expect(sceneOf(config, catalog(effect('Wave', { direction: ['left', 'right'] })))).toEqual({
      look: 'wave',
      color: { r: 1, g: 2, b: 3 },
      rainbow: false,
      brightness: 0.5,
      speed: 1,
      direction: 'left',
    });
    expect(
      sceneOf(config, catalog(effect('Vertical Wave', { brightness: false, speed: false }))),
    ).toMatchObject({ brightness: 1, speed: 0.5, direction: 'down' });
    // What an owner saw on the keyboard comes before a guess from the name.
    const rotating = { ...effect('Rotating'), runs: 'anticlockwise' as const };
    expect(sceneOf(config, catalog(rotating))?.direction).toBe('anticlockwise');
    expect(sceneOf({ ...config, colorful: true }, catalog(effect('Wave')))?.rainbow).toBe(true);
    expect(sceneOf(config, catalog(effect('Gaming')))).toBeNull();
  });

  it('draws Launch along the pressed row when the keyboard only lights that row', () => {
    const colours = (e: EffectDescriptor) => {
      const all = frame(sceneOf(config, catalog(e))!, 0.3, [{ key: keyAt('G'), at: 0 }]);
      return (labels: string[]) => labels.map((l) => all[keyAt(l)]);
    };
    const cross = colours(effect('Launch'));
    const row = colours({ ...effect('Launch'), rowOnly: true });
    const beside = ['D', 'F', 'G', 'H', 'J'];
    expect(cross([...beside, 'T', 'B'])).not.toContain(UNLIT);
    expect(row(beside)).toEqual(cross(beside));
    expect(row(['T', 'B'])).toEqual([UNLIT, UNLIT]);
  });

  it('includes the Italian Thock’s tall Enter in the home row for Launch', () => {
    const { keys } = getLayout('endorfy-thock-75-it');
    const layout = boardOf(keys);
    const index = (label: string) => keys.findIndex((key) => key.label === label);
    const launch = scene('cross', { rowOnly: true });
    const press = (label: string) => paint(launch, layout, 0.3, [{ key: index(label), at: 0 }]);
    expect(press('Enter')[index('Ù')]).not.toBe(UNLIT);
    expect(press('Enter')[index('È')]).toBe(UNLIT);
    expect(press('Ù')[index('Enter')]).not.toBe(UNLIT);
    expect(press('È')[index('Enter')]).toBe(UNLIT);
  });

  it('draws an effect without a colour of its own as a rainbow, except on boards with one colour', () => {
    const plain = effect('Wave', { color: false, colorful: false });
    const other = { ...effect('Static'), id: 2 };
    expect(sceneOf(config, catalog(plain, other))?.rainbow).toBe(true);
    expect(sceneOf(config, catalog(plain))).toMatchObject({
      rainbow: false,
      color: { r: 235, g: 240, b: 255 },
    });
  });
});

describe('the drawing', () => {
  it.each(LOOKS)(
    '%s has a colour for every key and shows something when it stands still',
    (look) => {
      const s = scene(look);
      const colours = frame(s, stillAt(s));
      expect(colours).toHaveLength(layout.keys.length);
      expect(colours.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
      expect(lit(colours)).toBeGreaterThan(0);
    },
  );

  it.each(LOOKS.filter((l) => l !== 'static' && l !== 'gradient'))('%s moves', (look) => {
    const seen = new Set([0.4, 0.9, 1.3, 1.9].map((t) => frame(scene(look), t).join()));
    expect(seen.size).toBeGreaterThan(1);
  });

  it('is dark when it is off or the brightness is zero', () => {
    expect(lit(frame(scene('off'), 1))).toBe(0);
    expect(lit(frame(scene('static', { brightness: 0 }), 1))).toBe(0);
  });

  it('shows the chosen colour at full brightness', () => {
    expect(new Set(frame(scene('static'), 0))).toEqual(new Set(['#ff5000']));
  });

  it('moves a wave the way that was chosen', () => {
    const row = [keyAt('A'), keyAt('S'), keyAt('D'), keyAt('F'), keyAt('G'), keyAt('H')];
    const brightest = (direction: 'left' | 'right', t: number) => {
      const reds = frame(scene('wave', { direction }), t).map((c) => parseInt(c.slice(1, 3), 16));
      return row.reduce((best, k, i) => (reds[k]! > reds[row[best]!]! ? i : best), 0);
    };
    // The crest passes the home row at different times; follow it for a moment in each direction.
    const path = (direction: 'left' | 'right') =>
      Array.from({ length: 60 }, (_, i) => brightest(direction, i / 20));
    const steps = (p: number[]) =>
      p.slice(1).reduce((n, v, i) => n + (Math.abs(v - p[i]!) === 1 ? v - p[i]! : 0), 0);
    expect(steps(path('right'))).toBeGreaterThan(0);
    expect(steps(path('left'))).toBeLessThan(0);
  });

  it('lights the key that was pressed, and lets it fade', () => {
    const press = [{ key: keyAt('G'), at: 2 }];
    const at = (t: number) => frame(scene('press'), t, press);
    expect(at(2.05)[keyAt('G')]).toBe('#ff5000');
    expect(lit(at(2.05))).toBe(1);
    expect(lit(at(5))).toBe(0);
  });

  it.each<Look>(['press', 'ripple', 'cross'])('%s is over some seconds after the press', (look) => {
    const press = [{ key: keyAt('G'), at: 0 }];
    for (const speed of [0, 0.5, 1])
      for (const t of [4, 5, 8]) expect(lit(frame(scene(look, { speed }), t, press))).toBe(0);
  });

  it('types by itself in effects that follow typing', () => {
    expect(followsTyping('ripple')).toBe(true);
    expect(followsTyping('wave')).toBe(false);
    const word = Array.from({ length: 7 }, (_, n) => ownPresses(board, n * 0.55 + 0.01).at(-1)!);
    expect(word.map((p) => layout.keys[p.key]!.label.toLowerCase()).join('')).toBe('openkey');
  });
});
