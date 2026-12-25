import { Evidence, sleep } from '@openkey/core';
import type { EffectDescriptor, Rgb, RgbConfig } from '@openkey/core';
import type { HidDeviceGroup, HidInterfaceInfo } from '@openkey/hid';
import { FIRST_BUILT_IN } from '../common/direct-lighting.js';
import type { DirectSpec } from '../common/direct-lighting.js';
import { HardwareBrightnessDriver, frameEffects, zoneLayout } from './steelseries-zones.js';
import { OPENRGB, defineDirect } from './protocols.js';
import type { DriverOpts } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const id = 'msi-gk30';
const model = 'MSI Vigor GK30';
const source = OPENRGB('MSIVigorController');
const identity = { vendorId: 0x0db0, productId: 0x0b30 };
const leds = Array.from({ length: 6 }, (_, i) => `Zone ${i + 1}`);
const palette = [4, 6, 2, 3, 1, 5, 7].map((bits) => ({
  r: bits & 4 ? 255 : 0,
  g: bits & 2 ? 255 : 0,
  b: bits & 1 ? 255 : 0,
}));

function index({ r, g, b }: Rgb) {
  const max = Math.max(1, r, g, b);
  const flags = (r === max ? 4 : 0) | (g === max ? 2 : 0) | (b === max ? 1 : 0);
  return [0, 4, 2, 3, 0, 5, 1, 6][flags]!;
}

const effects: EffectDescriptor[] = [
  'Off',
  'Static',
  'Breathing',
  'Rainbow',
  'Meteor',
  'Ripple',
  'Dimming',
].map((name, i): EffectDescriptor => ({
  id: FIRST_BUILT_IN + i,
  name,
  controls: {
    color: [1, 2, 6].includes(i),
    colorful: i === 2,
    brightness: i > 0,
    speed: i > 1,
    direction: i === 3 || i === 4 ? ['left', 'right'] : [],
  },
}));

const black = (c: Rgb) => !(c.r || c.g || c.b);

class Gk30 extends HardwareBrightnessDriver {
  private readonly wait: typeof sleep;

  constructor(g: HidDeviceGroup, i: HidInterfaceInfo, spec: DirectSpec, o: DriverOpts) {
    super(g, i, spec, o);
    this.wait = o.sleep ?? sleep;
  }

  private async send(mode: number, a = 0, b = 0, c = 0, brightness = 0) {
    await this.tr().sendFeatureReport(7, Uint8Array.of(0xff, mode, a, b, c, brightness, 0));
    await this.wait(10);
  }

  protected writeColors(frame: Rgb[], brightness: number) {
    if (frame.every(black)) return this.send(0);
    const pair = (i: number) => (index(frame[i]!) << 4) | index(frame[i + 1]!);
    return this.send(0x70, pair(0), pair(2), pair(4), brightness);
  }

  protected override sendEffect(c: RgbConfig) {
    if (c.effect < FIRST_BUILT_IN) return super.sendEffect(c);
    const i = c.effect - FIRST_BUILT_IN;
    const use = effects[i]!.controls;
    const fixed = use.color && !(use.colorful && c.colorful);
    if (!i || (fixed && black(c.color))) return this.send(0);
    const color = fixed ? index(c.color) + Number(i === 2) : 0;
    const dir = use.direction.length && c.direction === 'right' ? 1 : 0;
    return this.send(i << 4, color, dir, use.speed ? c.speed : 0, c.brightness);
  }
}

export const msiGk30Protocol = defineDirect({
  id,
  name: model,
  ids: [{ ...identity, model }],
  reference: source,
  builtInEffects: true,
  channel: (c) =>
    c.usagePage === 0xff01 &&
    c.usage === 1 &&
    c.featureReports.some((r) => r.reportId === 7 && r.size === 7),
  channelText: 'FF01:0001 feature report 7 (7 B)',
  limitations: [
    'Whether higher speed settings produce faster effects is unconfirmed.',
    'The left-to-right order of the six zones is not confirmed.',
    'A black zone in a custom frame appears red unless all six zones are black.',
  ],
  make: (g, i, name, o) =>
    new Gk30(
      g,
      i,
      {
        protocolId: id,
        protocolName: name,
        model,
        source,
        size: 'full',
        leds,
        layout: zoneLayout(id, model, source, leds),
        evidence: Evidence.INFERRED,
        canRelease: false,
        brightness: { min: 1, max: 3 },
        speed: { min: 1, max: 3 },
        palette,
        effects: [...frameEffects, ...effects],
      },
      o,
    ),
});

export const msiGk30Simulator = () =>
  new DirectSimulator(
    { ...identity, productName: model },
    {
      usagePage: 0xff01,
      usage: 1,
      inputReports: [],
      outputReports: [],
      featureReports: [{ reportId: 7, size: 7 }],
    },
  );
