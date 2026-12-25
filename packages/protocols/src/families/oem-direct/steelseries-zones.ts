import { Evidence, SafetyLevel } from '@openkey/core';
import type { KeyboardLayout, Rgb, RgbConfig } from '@openkey/core';
import { ansiLayout } from '@openkey/devices';
import { DirectEffect, DirectLightingDriver, FIRST_BUILT_IN } from '../common/direct-lighting.js';
import { ledSlots } from '../common/led-table.js';
import { OPENRGB, defineDirect, notKeyboard } from './protocols.js';
import { DirectSimulator } from './simulator.js';

const source = OPENRGB('SteelSeriesController');
const vendorId = 0x1038;

export function zoneLayout(
  id: string,
  name: string,
  source: string,
  zones: string[],
): KeyboardLayout {
  const w = 24 / zones.length;
  return {
    id,
    name,
    source,
    width: 24,
    height: 2,
    keys: zones.map((label, i) => ({
      id: label,
      label,
      usage: 0,
      light: i,
      slot: i,
      x: i * w,
      y: 0,
      w,
      h: 2,
    })),
  };
}

// These boards set brightness in hardware, so send unscaled colours through the effect hook.
export const frameEffects = [
  { id: DirectEffect.SOLID, name: 'Solid colour' },
  { id: DirectEffect.PER_KEY, name: 'Custom colours' },
].map(({ id, name }) => ({
  id,
  name,
  controls: {
    color: id === DirectEffect.SOLID,
    colorful: false,
    brightness: true,
    speed: false,
    direction: [],
  },
}));

export abstract class HardwareBrightnessDriver extends DirectLightingDriver {
  override getCapabilities() {
    const caps = super.getCapabilities();
    // Direct colours also use sendEffect so the hardware can apply brightness.
    if (!this.spec.effects?.some((effect) => effect.id >= FIRST_BUILT_IN)) {
      const note =
        'Unplug the keyboard to restore its own lighting. OpenKey shows what it last sent.';
      caps.rgb.safety = SafetyLevel.SAFE_VOLATILE;
      caps.rgb.note = note;
      caps.perKeyRgb.note = note;
    }
    return caps;
  }

  override getRgbEffects() {
    return { ...super.getRgbEffects(), effects: [...this.spec.effects!] };
  }

  protected async takeControl() {}

  protected async sendFrame(frame: Rgb[]) {
    const { brightness } = await this.getRgbConfig();
    const { min, max } = this.spec.brightness!;
    return this.writeColors(frame, Math.min(max, Math.max(min, brightness)));
  }

  protected override async sendEffect(c: RgbConfig) {
    const colors = await this.getPerKeyRgb();
    const frame = this.spec.leds.map(
      (key, i) =>
        (key && (c.effect === DirectEffect.SOLID ? c.color : colors[i])) || { r: 0, g: 0, b: 0 },
    );
    await this.writeColors(frame, c.brightness);
  }

  protected abstract writeColors(frame: Rgb[], brightness: number): Promise<void>;
}

function packet(size: number, ...data: number[]) {
  const p = new Uint8Array(size);
  p.set(data);
  return p;
}

class Apex3 extends HardwareBrightnessDriver {
  protected async writeColors(frame: Rgb[], brightness: number) {
    const rgb = frame.flatMap(({ r, g, b }) => [r, g, b]);
    if (this.spec.size === 'tkl') {
      await this.tr().sendOutputReport(0, packet(64, 0x21, 0xff, ...rgb));
      await this.tr().sendOutputReport(0, packet(64, 0x23, brightness));
    } else {
      await this.tr().sendOutputReport(0, packet(32, 0x0a, 0, brightness));
      await this.tr().sendOutputReport(0, packet(32, 0x0b, 0, ...rgb));
    }
  }

  protected override async sendEffect(c: RgbConfig) {
    if (c.effect !== FIRST_BUILT_IN) return super.sendEffect(c);
    await this.tr().sendOutputReport(0, packet(64, 0x22, 0xff));
    await this.tr().sendOutputReport(0, packet(64, 0x23, c.brightness));
  }
}

class ApexOld extends DirectLightingDriver {
  protected async takeControl() {}

  protected sendFrame(frame: Rgb[]) {
    const regions = frame.flatMap(({ r, g, b }) => [r, g, b, 8]);
    return this.tr().sendOutputReport(0, packet(32, 7, 0, ...regions));
  }
}

const old = ['Main keys', 'Number pad', 'Function keys', 'MX keys', 'Logo'];
const numbered = (n: number) => Array.from({ length: n }, (_, i) => `Zone ${i + 1}`);
const rainbow = {
  id: FIRST_BUILT_IN,
  name: 'Rainbow Wave',
  controls: { color: false, colorful: false, brightness: true, speed: false, direction: [] },
};

function apex(id: string, models: [number, string][], leds: string[]) {
  const tkl = id === 'steelseries-apex3-tkl';
  const bytes = tkl ? 64 : 32;
  return defineDirect({
    id,
    name: models[0]![1],
    reference: source,
    builtInEffects: tkl,
    ids: models.map(([productId, model]) => ({ vendorId, productId, model })),
    channel: (c) =>
      (tkl ? c.usagePage === 0xffc0 && c.usage === 1 : notKeyboard(c)) &&
      c.outputReports.some((r) => r.reportId === 0 && r.size === bytes),
    channelText: `${tkl ? 'FFC0:0001' : 'vendor'} output report 0 (${bytes} B)`,
    limitations: ['The left-to-right order of the zones is not confirmed.'],
    make(g, i, model, o) {
      const spec = {
        protocolId: id,
        protocolName: model,
        model,
        leds,
        source,
        layout: zoneLayout(id, model, source, leds),
        evidence: Evidence.INFERRED,
        canRelease: false,
      };
      if (leds === old) return new ApexOld(g, i, { ...spec, size: 'full' }, o);
      return new Apex3(
        g,
        i,
        {
          ...spec,
          size: tkl ? 'tkl' : 'full',
          brightness: { min: 0, max: tkl ? 16 : 100 },
          effects: tkl ? [...frameEffects, rainbow] : frameEffects,
        },
        o,
      );
    },
  });
}

export const steelseriesApex3Protocol = apex(
  'steelseries-apex3',
  [[0x161a, 'SteelSeries Apex 3']],
  numbered(10),
);
export const steelseriesApex3TklProtocol = apex(
  'steelseries-apex3-tkl',
  [[0x1622, 'SteelSeries Apex 3 TKL']],
  numbered(8),
);
export const steelseriesApexOgProtocol = apex(
  'steelseries-apex-og',
  [
    [0x1202, 'SteelSeries Apex OG / Fnatic'],
    [0x1206, 'SteelSeries Apex 350'],
  ],
  old,
);

const leds = ledSlots(
  [
    'LCtrl=0 LWin=1 LAlt=2 Space=4 RAlt=9 RWin=10 Fn=11 RCtrl=12',
    'Left=15 Down=16 Right=17 KP0=19 KP.=21',
    'LShift=22 Z=23 X=24 C=25 V=26 B=27 N=28 M=29 ,=30',
    '.=31 /=32 RShift=34 Up=38 KP1=40 KP2=41 KP3=42 KPEnter=43',
    'Caps=44 A=45 S=46 D=47 F=48 G=49 H=50 J=51 K=52 L=53',
    ";=54 '=55 Enter=57 KP4=62 KP5=63 KP6=64",
    'Tab=66 Q=67 W=68 E=69 R=70 T=71 Y=72 U=73 I=74 O=75 P=76',
    '[=77 ]=78 \\=80 Del=81 End=82 PgDn=83',
    'KP7=84 KP8=85 KP9=86 KP+=87',
    '`=88 1=89 2=90 3=91 4=92 5=93 6=94 7=95 8=96 9=97',
    '0=98 -=99 ==100 Backspace=102 Ins=103 Home=104 PgUp=105',
    'NumLock=106 KP/=107 KP*=108 KP-=109',
    'Esc=110 F1=111 F2=112 F3=113 F4=114 F5=116 F6=117 F7=118 F8=119',
    'F9=121 F10=122 F11=123 F12=124 PrtSc=125 ScrLk=126 Pause=127',
  ].join(' '),
  132,
);

class M750 extends DirectLightingDriver {
  protected async takeControl() {
    await this.tr().sendFeatureReport(0, packet(512, 0, 0, 0, 1, 0, 0x85));
    await this.tr().sendFeatureReport(0, packet(512, 0, 0, 0, 3, 1, 0, 0xff));
    await this.tr().sendFeatureReport(0, packet(512, 0, 0, 0, 1, 0, 0x85, 0xff));
  }

  protected sendFrame(frame: Rgb[]) {
    const p = packet(512, 0, 0, 1, 0x8e, 1, 3, 6, 0x16);
    frame.forEach(({ r, g, b }, i) => p.set(leds[i] ? [r, g, b] : [255, 50, 0], 8 + 3 * i));
    return this.tr().sendFeatureReport(0, p);
  }
}

const id = 'steelseries-m750';
export const steelseriesM750Protocol = defineDirect({
  id,
  name: 'SteelSeries Apex M750',
  reference: source,
  ids: [{ vendorId, productId: 0x0616, model: 'SteelSeries Apex M750' }],
  channel: (c) =>
    notKeyboard(c) && c.featureReports.some((r) => r.reportId === 0 && r.size === 512),
  channelText: 'vendor feature report 0 (512 B)',
  limitations: ['The number pad follows the physical matrix and needs hardware verification.'],
  make(g, i, model, o) {
    const layout = ansiLayout({
      id,
      name: model,
      source,
      size: 'full',
      rightMods: 'win',
      light: (key) => leds.indexOf(key === 'Menu' ? 'Fn' : key),
    });
    Object.assign(
      layout.keys.find((k) => k.id === 'Menu')!,
      { id: 'Fn', label: 'Fn', usage: 0 },
    );
    return new M750(
      g,
      i,
      {
        protocolId: id,
        protocolName: model,
        model,
        source,
        size: 'full',
        leds,
        layout,
        evidence: Evidence.INFERRED,
        canRelease: false,
      },
      o,
    );
  },
});

export function steelseriesZonesSimulator(productId = 0x161a) {
  const tkl = productId === 0x1622;
  const m = productId === 0x0616;
  return new DirectSimulator(
    { vendorId, productId, productName: 'SteelSeries Apex' },
    {
      usagePage: tkl ? 0xffc0 : 0xff00,
      usage: 1,
      inputReports: [],
      outputReports: m ? [] : [{ reportId: 0, size: tkl ? 64 : 32 }],
      featureReports: m ? [{ reportId: 0, size: 512 }] : [],
    },
  );
}
