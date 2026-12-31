import { ProtocolError } from '@openkey/core';
import type { KeyboardLayout, PerKeyRgb, Rgb, RgbConfig } from '@openkey/core';
import { HIVE_EFFECTS, KREO_SOURCE, NORMAL, OFF, SPACE_LIGHTS } from './constants.js';
import { EVisionV2Driver } from './v2-driver.js';
import { SURMOUNT, SURMOUNT_COLOUR } from './v2-session.js';

// Compact the ANSI keys. The navigation column's physical order differs from its LED order.
export function hiveLayout(layout: KeyboardLayout): KeyboardLayout {
  const nav = ['Ins', 'End', 'PgUp', 'PgDn'];
  const bottom = ['RAlt', 'Fn', 'RCtrl', 'Left', 'Down', 'Right'];
  for (const k of layout.keys) {
    if (k.y === 0 || k.id === 'Del') {
      k.x = k.light! / 8;
      k.y = 0;
    } else if (nav.includes(k.id)) {
      k.x = 15;
      k.y = 1.25 + nav.indexOf(k.id);
    } else if (bottom.includes(k.id)) {
      k.x = 10 + bottom.indexOf(k.id);
      k.w = 1;
    } else if (k.id === 'RShift') k.w = 1.75;
    else if (k.id === 'Up') k.x = 14;
  }
  layout.width = 16;
  layout.source = KREO_SOURCE;
  layout.extras = [{ kind: 'knob', id: 'knob', x: 14, y: 0, w: 1.25, h: 1 }];
  return layout;
}

const palette = [
  { r: 255, g: 0, b: 0 },
  { r: 255, g: 255, b: 0 },
  { r: 0, g: 255, b: 0 },
  { r: 0, g: 255, b: 255 },
];

function colorBytes({ r, g, b }: Rgb): [number, number, number] {
  if (![r, g, b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
    throw new ProtocolError('Invalid RGB colour.');
  return [r, g, b];
}

export class HiveDriver extends EVisionV2Driver {
  protected override readonly effects = HIVE_EFFECTS;
  /** Normal at brightness 0, which the keyboard stores just like Off, was chosen as such. */
  private dimmed = false;

  override getCapabilities() {
    const c = super.getCapabilities();
    c.rgb.source = c.perKeyRgb.source = KREO_SOURCE;
    return c;
  }

  override getRgbEffects() {
    const catalog = super.getRgbEffects();
    catalog.offEffect = OFF;
    for (const e of catalog.effects) {
      if (e.id === SURMOUNT) {
        e.controls.colorful = false;
        e.palette = palette;
      }
      if (e.id === OFF) e.controls.brightness = false;
    }
    return catalog;
  }

  override async getRgbConfig(): Promise<RgbConfig> {
    const { mode } = await this.live().read();
    const [id, brightness, speed, direction, random, r, g, b] = mode;
    const color = id === SURMOUNT ? palette[mode[SURMOUNT_COLOUR]!] : null;
    return {
      effect: id === NORMAL && !brightness && !this.dimmed ? OFF : id!,
      brightness: Math.min(4, brightness!),
      speed: 5 - Math.min(5, speed!),
      direction: id === 12 ? (direction ? 'up' : 'down') : direction ? 'left' : 'right',
      colorful: random !== 0,
      color: color ? { ...color } : { r: r!, g: g!, b: b! },
    };
  }

  override async setRgbConfig(c: RgbConfig): Promise<void> {
    const { effect, brightness, speed, direction, colorful, color } = c;
    const entry = this.getRgbEffects().effects.find((e) => e.id === effect);
    if (!entry) throw new ProtocolError('Unknown Hive effect.');
    const { controls } = entry;
    if (controls.direction.length && !controls.direction.includes(direction))
      throw new ProtocolError('Invalid effect direction.');
    if (
      ![brightness, speed].every(Number.isInteger) ||
      brightness < 0 ||
      brightness > 4 ||
      speed < 0 ||
      speed > 5
    )
      throw new ProtocolError('Invalid brightness or speed.');
    const off = effect === OFF;
    this.dimmed = effect === NORMAL && brightness === 0;
    const [r, g, b] = colorBytes(color);
    const index = palette.findIndex((p) => p.r === r && p.g === g && p.b === b);
    if (effect === SURMOUNT && index < 0)
      throw new ProtocolError('Surmount uses red, yellow, green or cyan.');
    await this.live().change((mode) => {
      mode.set([
        off ? NORMAL : effect,
        off ? 0 : brightness,
        5 - speed,
        Number(direction === 'left' || direction === 'up'),
        controls.colorful && colorful ? 0xff : 0,
        off ? 0 : r,
        off ? 0 : g,
        off ? 0 : b,
      ]);
      if (effect === SURMOUNT) mode[SURMOUNT_COLOUR] = index;
    });
  }

  override async setPerKeyRgb(colors: PerKeyRgb): Promise<void> {
    const lights = new Set(this.lit());
    const updates = Object.entries(colors).map(([key, color]) => {
      const light = Number(key);
      if (!lights.has(light)) throw new ProtocolError('Unknown key light.');
      return { light, bytes: colorBytes(color) };
    });
    await this.live().change(
      (mode) => {
        mode[0] = this.dialect.custom;
        // After "off" the key colours would stay dark.
        mode[1] ||= 4;
        mode[4] = 0;
      },
      (data) => {
        for (const { light, bytes } of updates) {
          for (const i of light === SPACE_LIGHTS[0] ? SPACE_LIGHTS : [light])
            data.set(bytes, i * 3);
        }
      },
    );
  }
}
