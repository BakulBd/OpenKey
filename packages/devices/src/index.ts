import type { KeyboardLayout, TransportMode } from '@openkey/core';
import maxPlus from '../../../devices/ak820-max-plus.json' with { type: 'json' };
import pro from '../../../devices/ak820-pro.json' with { type: 'json' };
import proOnline from '../../../devices/ak820-pro-online.json' with { type: 'json' };
import maxCrs from '../../../devices/ak820-max-crs.json' with { type: 'json' };
import dongle from '../../../devices/ak820-dongle.json' with { type: 'json' };
import proQmk from '../../../devices/ak820-pro-qmk.json' with { type: 'json' };
import f108Pro from '../../../devices/aula-f108-pro.json' with { type: 'json' };
import ak35i from '../../../devices/ajazz-ak35i-v3-max.json' with { type: 'json' };
import ak35iV4 from '../../../devices/ajazz-ak35i-v4.json' with { type: 'json' };
import ak980V2 from '../../../devices/ajazz-ak980-v2.json' with { type: 'json' };
import ak650 from '../../../devices/ajazz-ak650.json' with { type: 'json' };
import ak832Pro from '../../../devices/ajazz-ak832-pro.json' with { type: 'json' };
import nova75 from '../../../devices/aula-nova75.json' with { type: 'json' };
import layoutMax from './layouts/ak820-max.json' with { type: 'json' };
import layoutPro from './layouts/ak820-pro.json' with { type: 'json' };
import layoutProOnline from './layouts/ak820-pro-online.json' with { type: 'json' };
import layoutAk35iV4 from './layouts/ajazz-ak35i-v4-iso-de.json' with { type: 'json' };
import layoutNova75 from './layouts/aula-nova75.json' with { type: 'json' };
import layoutAk820Rgb from './layouts/ajazz-ak820-rgb.json' with { type: 'json' };
import layoutAk992Rgb from './layouts/ajazz-ak992-rgb.json' with { type: 'json' };
import layoutNacodex from './layouts/ajazz-ak820-max-nacodex.json' with { type: 'json' };
import layoutAk980V2 from './layouts/ajazz-ak980-v2.json' with { type: 'json' };
import layoutRkR75 from './layouts/rk-r75.json' with { type: 'json' };
import layoutDareuCool68 from './layouts/dareu-cool68.json' with { type: 'json' };
import layoutRkC60 from './layouts/rk-c60.json' with { type: 'json' };
import { ansiLayout } from './layouts/ansi.js';
import { ak820CrsLayout } from './layouts/ak820-max-crs.js';
import { SONIX_LAYOUTS } from './layouts/sonix.js';
import { SONIX_BOARDS } from './sonix-boards.js';
import type { SonixBoard } from './sonix-boards.js';

export type ConfigurationSupport = 'supported' | 'partial' | 'unsupported' | 'unknown';

export interface ModelProfile {
  id: string;
  model: string;
  notes?: string;
  vendorIds: string[];
  productIds: string[];
  productNames: string[];
  firmwareRange: { min: string | null; max: string | null; tested: string[] };
  usagePages: string[];
  usages: Record<string, string[]>;
  protocolFamily: string;
  variant: string;
  layout: string;
  transportModes: Record<
    Exclude<TransportMode, 'unknown'>,
    { configuration: ConfigurationSupport; evidence: string }
  >;
  tft: {
    width: number;
    height: number;
    maxFrames: number | null;
    slots: number;
    headerBytes: number;
    chunkBytes: number | null;
    delayUnitMs: number;
    /** Shortest frame time the model shows (default: one unit). */
    minDelayMs?: number;
    /**
     * Upload framing. `max` (default): 256-byte header, IMAGE sub-command = slot, SAVE — verified on
     * the AK820 MAX. `pro`: AK820 Pro firmware as community tools describe it (see the ledger).
     */
    framing?: 'max' | 'pro';
  } | null;
  rgb: {
    brightnessMax: number;
    speedMax: number;
    defaultEffect: number | null;
    perKey: boolean;
  } | null;
  macros: { slots: number; storageBytes: number | null; eventBudgetBytes?: number } | null;
  /** `present: false`: the maker's picture shows no knob. */
  knob: { configurable: boolean; note: string; present?: boolean };
  evidence: string[];
}

const hex = (n: number): string => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;

/** The full definition of a board of the AJAZZ Windows-driver family from its table row. */
function sonixProfile(b: SonixBoard): ModelProfile {
  const levels = b.levels ?? 5;
  const evidence = `${b.driver}: model file with the USB identity ${hex(b.vendorId)}:${hex(b.productId)} ${b.names.map((n) => `“${n}”`).join(' or ')}, key table${b.screen ? ', screen size' : ''} and level range`;
  return {
    id: b.id,
    model: `${b.brand} ${b.model}`,
    vendorIds: [hex(b.vendorId)],
    productIds: [hex(b.productId)],
    productNames: [...b.names],
    firmwareRange: { min: null, max: null, tested: [] },
    usagePages: b.endorfy ? ['0x0001'] : ['0xFF13', '0xFF68'],
    usages: b.endorfy ? { '0x0001': ['0x06'] } : { '0xFF13': ['0x01'], '0xFF68': ['0x61'] },
    protocolFamily: 'sonix-feature',
    variant: b.id,
    layout: b.layout ?? b.id,
    transportModes: {
      usb: { configuration: 'supported', evidence },
      '2.4ghz': { configuration: 'unknown', evidence: 'Not studied for this board.' },
      bluetooth: {
        configuration: 'unsupported',
        evidence: 'This firmware family does not accept configuration over Bluetooth.',
      },
    },
    tft: b.screen
      ? {
          width: b.screen[0],
          height: b.screen[1],
          maxFrames: b.screen[2],
          slots: 1,
          headerBytes: 256,
          chunkBytes: 4096,
          delayUnitMs: 2,
        }
      : null,
    rgb: { brightnessMax: levels, speedMax: b.speeds ?? levels, defaultEffect: 11, perKey: true },
    macros: { slots: 100, storageBytes: 3584, eventBudgetBytes: 2700 },
    knob: {
      configurable: false,
      note: 'The vendor program has no knob setting.',
      ...(b.knob ? {} : { present: false }),
    },
    evidence: [evidence],
  };
}

export const PROFILES: readonly ModelProfile[] = [
  maxPlus,
  pro,
  proOnline,
  maxCrs,
  dongle,
  proQmk,
  f108Pro,
  ak35i,
  ak35iV4,
  nova75,
  ak980V2,
  ak650,
  ak832Pro,
  ...SONIX_BOARDS.map(sonixProfile),
] as unknown as ModelProfile[];

/** AULA F108 Pro key indices (= LED indices) from the vendor's rgb-keyboard.xml (parsiya/f108-pro key-map.md). */
const F108_PRO_KEYS: Record<string, number> = {
  Esc: 1,
  F1: 2,
  F2: 3,
  F3: 4,
  F4: 5,
  F5: 6,
  F6: 7,
  F7: 8,
  F8: 9,
  F9: 10,
  F10: 11,
  F11: 12,
  F12: 13,
  PrtSc: 112,
  ScrLk: 113,
  Pause: 115,
  '`': 19,
  '1': 20,
  '2': 21,
  '3': 22,
  '4': 23,
  '5': 24,
  '6': 25,
  '7': 26,
  '8': 27,
  '9': 28,
  '0': 29,
  '-': 30,
  '=': 31,
  Backspace: 103,
  Ins: 116,
  Home: 117,
  PgUp: 118,
  NumLock: 32,
  'KP/': 33,
  'KP*': 34,
  'KP-': 122,
  Tab: 37,
  Q: 38,
  W: 39,
  E: 40,
  R: 41,
  T: 42,
  Y: 43,
  U: 44,
  I: 45,
  O: 46,
  P: 47,
  '[': 48,
  ']': 49,
  '\\': 67,
  Del: 119,
  End: 120,
  PgDn: 121,
  KP7: 50,
  KP8: 51,
  KP9: 52,
  'KP+': 123,
  Caps: 55,
  A: 56,
  S: 57,
  D: 58,
  F: 59,
  G: 60,
  H: 61,
  J: 62,
  K: 63,
  L: 64,
  ';': 65,
  "'": 66,
  Enter: 85,
  KP4: 68,
  KP5: 69,
  KP6: 70,
  LShift: 73,
  Z: 74,
  X: 75,
  C: 76,
  V: 77,
  B: 78,
  N: 79,
  M: 80,
  ',': 81,
  '.': 82,
  '/': 83,
  RShift: 84,
  Up: 101,
  KP1: 86,
  KP2: 87,
  KP3: 88,
  KPEnter: 106,
  LCtrl: 91,
  LWin: 92,
  LAlt: 93,
  Space: 94,
  RAlt: 95,
  Fn: 96,
  Menu: 97,
  RCtrl: 98,
  Left: 99,
  Down: 100,
  Right: 102,
  KP0: 104,
  'KP.': 105,
};

export const LAYOUTS: Record<string, KeyboardLayout> = {
  'ak820-max': layoutMax as KeyboardLayout,
  'ak820-max-crs': ak820CrsLayout(),
  'ak820-pro': layoutPro as KeyboardLayout,
  'ak820-pro-online': layoutProOnline as KeyboardLayout,
  'aula-nova75': layoutNova75 as KeyboardLayout,
  'ajazz-ak35i-v4-iso-de': layoutAk35iV4 as KeyboardLayout,
  'ajazz-ak820-rgb': layoutAk820Rgb as KeyboardLayout,
  'ajazz-ak992-rgb': layoutAk992Rgb as KeyboardLayout,
  'ajazz-ak820-max-nacodex': layoutNacodex as KeyboardLayout,
  'ajazz-ak980-v2': layoutAk980V2 as KeyboardLayout,
  ...SONIX_LAYOUTS,
  'rk-r75': layoutRkR75 as KeyboardLayout,
  'dareu-cool68': layoutDareuCool68 as KeyboardLayout,
  'rk-c60': layoutRkC60 as KeyboardLayout,
  'aula-f108-pro': ansiLayout({
    id: 'aula-f108-pro',
    name: 'AULA F108 Pro (ANSI, 104 keys)',
    size: 'full',
    rightMods: 'fn',
    light: (n) => F108_PRO_KEYS[n] ?? null,
    source:
      'Key and LED indices from the vendor rgb-keyboard.xml as published by parsiya/f108-pro (MIT); standard ANSI geometry.',
  }),
};

const hexNum = (s: string): number => parseInt(s, 16);

export function getProfile(id: string): ModelProfile | undefined {
  return PROFILES.find((p) => p.id === id);
}

export function getLayout(id: string): KeyboardLayout {
  const l = LAYOUTS[id];
  if (!l) throw new Error(`Unknown layout ${id}`);
  return l;
}

export interface ProfileMatch {
  profile: ModelProfile;
  score: number;
  reasons: string[];
}

/**
 * Static profile hints for a device. These only rank candidates; protocol probes and the device's
 * own answers always override them.
 */
export function matchProfiles(
  identity: { vendorId: number; productId: number; productName: string },
  usagePages: number[],
  protocolFamily?: string,
): ProfileMatch[] {
  const out: ProfileMatch[] = [];
  for (const p of PROFILES) {
    if (protocolFamily && p.protocolFamily !== protocolFamily) continue;
    const reasons: string[] = [];
    let score = 0;
    if (p.vendorIds.map(hexNum).includes(identity.vendorId)) {
      score += 1;
      reasons.push('vendor id');
    } else continue;
    if (p.productIds.map(hexNum).includes(identity.productId)) {
      score += 1;
      reasons.push('product id');
    }
    if (p.productNames.length) {
      if (p.productNames.includes(identity.productName)) {
        score += 3;
        reasons.push(`product string "${identity.productName}"`);
      } else {
        score -= 3;
      }
    }
    const pages = p.usagePages.map(hexNum);
    if (pages.length && pages.every((u) => usagePages.includes(u))) {
      score += 2;
      reasons.push('vendor usage pages');
    }
    if (score > 1) out.push({ profile: p, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score);
}
export * from './catalog.js';
export * from './endorfy-boards.js';
export * from './layouts/ansi.js';
export * from './guide.js';
export * from './protocol-hints.js';
export * from './royuan-app.js';
export * from './sonix-boards.js';
export { BY_TECH_PICTURES } from './layouts/sonix.js';
