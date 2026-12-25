import { Evidence, ProtocolError, TimeoutError } from '@openkey/core';
import type { EffectDescriptor, KeyboardLayout, Rgb, RgbConfig } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { OPENRGB, defineDirect } from './protocols.js';

const ASUS_VID = 0x0b05;
const SAGARIS_PID = 0x1835;
const SAGARIS_REPORT = 0x06;
const SAGARIS_BYTES = 64;
const SAGARIS_REPLY_TIMEOUT_MS = 20;
const SAGARIS_SOURCE = OPENRGB('AsusSagarisKeyboardController');

/** Fixed 7-colour rainbow used when a 7-entry palette effect has colourful enabled. */
export const SAGARIS_RAINBOW: readonly Rgb[] = [
  { r: 0xff, g: 0x00, b: 0x00 },
  { r: 0xff, g: 0x7f, b: 0x00 },
  { r: 0xff, g: 0xff, b: 0x00 },
  { r: 0x00, g: 0xff, b: 0x00 },
  { r: 0x00, g: 0xff, b: 0xff },
  { r: 0x00, g: 0x00, b: 0xff },
  { r: 0x8b, g: 0x00, b: 0xff },
];

const SAGARIS_LAYOUT: KeyboardLayout = {
  id: 'asus-sagaris',
  name: 'ASUS Sagaris GK1100 (whole keyboard)',
  width: 6,
  height: 2,
  keys: [
    { id: 'Keyboard', label: 'Keyboard', slot: 0, light: 0, usage: 0, x: 0, y: 0, w: 6, h: 2 },
  ],
  source: SAGARIS_SOURCE,
};

interface SagarisEffectMeta {
  readonly descriptor: EffectDescriptor;
  readonly wireId: number;
  readonly paletteEntries: 0 | 1 | 7;
}

const sagarisEntry = (
  offset: number,
  wireId: number,
  name: string,
  brightness: boolean,
  speed: boolean,
  paletteEntries: 0 | 1 | 7,
): SagarisEffectMeta => ({
  descriptor: {
    id: FIRST_BUILT_IN + offset,
    name,
    controls: {
      color: paletteEntries > 0,
      colorful: paletteEntries === 7,
      brightness,
      speed,
      direction: [],
    },
  },
  wireId,
  paletteEntries,
});

const SAGARIS_EFFECT_TABLE: readonly SagarisEffectMeta[] = [
  sagarisEntry(0, 0x00, 'Off', false, false, 0),
  sagarisEntry(1, 0x01, 'Static', true, false, 1),
  sagarisEntry(2, 0x02, 'Spiral', true, true, 7),
  sagarisEntry(3, 0x03, 'Custom', true, false, 7),
  sagarisEntry(4, 0x04, 'Breathing', false, true, 7),
  sagarisEntry(5, 0x05, 'Reactive', true, true, 1),
  sagarisEntry(6, 0x06, 'Starry Night', true, true, 7),
  sagarisEntry(7, 0x07, 'Laser', true, true, 7),
];

export const SAGARIS_EFFECTS: readonly EffectDescriptor[] = SAGARIS_EFFECT_TABLE.map(
  (e) => e.descriptor,
);

export class AsusSagarisDriver extends DirectLightingDriver {
  protected async takeControl(): Promise<void> {
    // Built-in effects only.
  }

  protected async sendFrame(): Promise<void> {
    throw new ProtocolError('ASUS Sagaris GK1100 supports built-in effects only.');
  }

  private async writePaletteEntry(index: number, color: Rgb): Promise<void> {
    const p = new Uint8Array(SAGARIS_BYTES);
    p[0] = 0x0b;
    p[1] = 0x04;
    p[2] = 0x00;
    p[3] = index;
    // Palette writes use 4-bit components (0–15).
    p[4] = (color.r >> 4) & 0x0f;
    p[5] = (color.g >> 4) & 0x0f;
    p[6] = (color.b >> 4) & 0x0f;
    await this.tr().sendOutputReport(SAGARIS_REPORT, p);
  }

  protected override async sendEffect(c: RgbConfig): Promise<void> {
    const meta = SAGARIS_EFFECT_TABLE.find((e) => e.descriptor.id === c.effect);
    if (!meta) throw new ProtocolError(`Effect ${c.effect} is not offered.`);

    if (meta.paletteEntries === 1) {
      await this.writePaletteEntry(0, c.color);
    } else if (meta.paletteEntries === 7) {
      for (let i = 0; i < 7; i++) {
        await this.writePaletteEntry(i, c.colorful ? SAGARIS_RAINBOW[i]! : c.color);
      }
    }

    const tr = this.tr();
    tr.drainInput();

    const p = new Uint8Array(SAGARIS_BYTES);
    p[0] = 0x0b;
    p[1] = 0x01;
    p[2] = meta.wireId;
    p[3] = meta.descriptor.controls.brightness ? c.brightness & 0xff : 0;
    p[4] = meta.descriptor.controls.speed ? c.speed & 0xff : 0;
    // Starry Night uses colour index 7; all other modes use 0.
    p[5] = meta.wireId === 0x06 ? 7 : 0;
    await tr.sendOutputReport(SAGARIS_REPORT, p);

    // Mode writes read a single 20 ms acknowledgement; a missing reply is non-fatal.
    await tr.readInputReport(SAGARIS_REPLY_TIMEOUT_MS).catch((err) => {
      if (!(err instanceof TimeoutError)) throw err;
    });
  }
}

export const asusSagarisProtocol = defineDirect({
  id: 'asus-sagaris',
  name: 'ASUS Sagaris GK1100 (lighting)',
  ids: [{ vendorId: ASUS_VID, productId: SAGARIS_PID, model: 'ASUS Sagaris GK1100' }],
  channel: (c) =>
    c.usagePage === 0xff02 &&
    c.usage === 0x0002 &&
    c.outputReports.some((r) => r.reportId === SAGARIS_REPORT && r.size === SAGARIS_BYTES),
  channelText: 'FF02:0002 output report 6 (64 B)',
  reference: SAGARIS_SOURCE,
  builtInEffects: true,
  limitations: [
    'Implemented from OpenRGB facts and simulator-tested; not run on hardware by OpenKey.',
    'Built-in effects only (whole keyboard, 4-bit shared palette); no per-key lighting.',
    'Effects are saved automatically by the keyboard.',
  ],
  make: (g, i, model, o) =>
    new AsusSagarisDriver(
      g,
      i,
      {
        protocolId: 'asus-sagaris',
        protocolName: 'ASUS Sagaris GK1100 lighting (output report 6)',
        model,
        leds: ['Keyboard'],
        size: 'full',
        layout: SAGARIS_LAYOUT,
        source: SAGARIS_SOURCE,
        evidence: Evidence.INFERRED,
        canRelease: false,
        effects: SAGARIS_EFFECTS,
        brightness: { min: 0, max: 3 },
        speed: { min: 0, max: 3 },
        effectsOnly: true,
      },
      o,
    ),
});

export class AsusSagarisSimulator {
  readonly device: MockHidDevice;
  readonly reports: { op: 'output'; id: number; data: Uint8Array }[] = [];

  constructor(opts: { replyToMode?: boolean } = {}) {
    const replyToMode = opts.replyToMode ?? true;
    this.device = new MockHidDevice(
      { vendorId: ASUS_VID, productId: SAGARIS_PID, productName: 'ASUS Sagaris GK1100' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0x01,
                usage: 0x06,
                inputReports: [],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
        {
          info: {
            collections: [
              {
                usagePage: 0xff02,
                usage: 0x0002,
                inputReports: [{ reportId: SAGARIS_REPORT, size: SAGARIS_BYTES }],
                outputReports: [{ reportId: SAGARIS_REPORT, size: SAGARIS_BYTES }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (id, d, ctx) => {
              this.reports.push({ op: 'output', id, data: d.slice() });
              if (replyToMode && d[0] === 0x0b && d[1] === 0x01) {
                const reply = new Uint8Array(SAGARIS_BYTES);
                reply.set(d.subarray(0, 6));
                ctx.emitInput(reply);
              }
            },
          },
        },
      ],
    );
  }
}

export function asusSagarisSimulator(opts?: { replyToMode?: boolean }): AsusSagarisSimulator {
  return new AsusSagarisSimulator(opts);
}
