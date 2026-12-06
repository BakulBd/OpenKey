import type { EffectDescriptor } from '@openkey/core';

export const FNATIC_STREAK_PROTOCOL_ID = 'fnatic-streak';
export const FNATIC_VID = 0x2f0e;
export const FNATIC_REPORT_BYTES = 64;
export const FNATIC_CHUNK_BYTES = 57;

export interface FnaticModel {
  productId: number;
  model: string;
  variant: 'full' | 'mini' | '65';
  ledCount: number;
  size: 'full' | 'tkl' | '65';
  perKey: boolean;
}

export const FNATIC_MODELS: readonly FnaticModel[] = [
  {
    productId: 0x0101,
    model: 'Streak',
    variant: 'full',
    ledCount: 124,
    size: 'full',
    perKey: true,
  },
  {
    productId: 0x0102,
    model: 'miniSTREAK',
    variant: 'mini',
    ledCount: 106,
    size: 'tkl',
    perKey: true,
  },
  { productId: 0x0105, model: 'Streak65', variant: '65', ledCount: 68, size: '65', perKey: false },
];

export function fnaticModel(productId: number): FnaticModel | undefined {
  return FNATIC_MODELS.find((m) => m.productId === productId);
}

export const FnaticCmd = {
  REFRESH_PROFILE: 0x04,
  SET_EFFECT: 0x05,
  KEEPALIVE: 0x07,
  DIRECT_RGB: 0x0f,
  SAVE: 0x13,
} as const;

export const FnaticEffectId = {
  DIRECT: 0x00,
  PULSE: 0x06,
  WAVE: 0x07,
  REACTIVE: 0x09,
  REACTIVE_RIPPLE: 0x0a,
  RAIN: 0x0b,
  GRADIENT: 0x0c,
  FADE: 0x0d,
} as const;

export const FNATIC_EFFECTS: readonly EffectDescriptor[] = [
  {
    id: FnaticEffectId.DIRECT,
    name: 'Direct / Static',
    controls: { color: true, colorful: false, brightness: true, speed: false, direction: [] },
  },
  {
    id: FnaticEffectId.PULSE,
    name: 'Pulse',
    controls: { color: true, colorful: true, brightness: false, speed: true, direction: [] },
  },
  {
    id: FnaticEffectId.WAVE,
    name: 'Wave',
    controls: {
      color: true,
      colorful: true,
      brightness: false,
      speed: true,
      direction: ['right', 'left', 'down', 'up'],
    },
  },
  {
    id: FnaticEffectId.REACTIVE,
    name: 'Reactive',
    controls: { color: true, colorful: true, brightness: false, speed: true, direction: [] },
  },
  {
    id: FnaticEffectId.REACTIVE_RIPPLE,
    name: 'Reactive Ripple',
    controls: { color: true, colorful: true, brightness: false, speed: true, direction: [] },
  },
  {
    id: FnaticEffectId.RAIN,
    name: 'Rain',
    controls: {
      color: true,
      colorful: true,
      brightness: false,
      speed: true,
      direction: ['right', 'left', 'down', 'up'],
    },
  },
  {
    id: FnaticEffectId.GRADIENT,
    name: 'Gradient',
    controls: {
      color: true,
      color2: true,
      colorful: false,
      brightness: false,
      speed: false,
      direction: [],
    },
  },
  {
    id: FnaticEffectId.FADE,
    name: 'Fade',
    controls: {
      color: true,
      color2: true,
      colorful: true,
      brightness: false,
      speed: true,
      direction: [],
    },
  },
];

export const FNATIC_DIR_CODES: Readonly<Record<string, number>> = {
  right: 0x01,
  left: 0x02,
  down: 0x03,
  up: 0x04,
};

/** Splits a Fnatic Streak command (prefix + payload) into 64-byte framed output packets. */
export function fnaticFrames(prefix: number[], data: Uint8Array | number[] = []): Uint8Array[] {
  const full = new Uint8Array(prefix.length + data.length);
  full.set(prefix, 0);
  full.set(data, prefix.length);
  const cmd = full[0] ?? 0;
  const totalLen = full.length;
  const out: Uint8Array[] = [];
  for (let off = 0; off < totalLen; off += FNATIC_CHUNK_BYTES) {
    const p = new Uint8Array(FNATIC_REPORT_BYTES);
    p[0] = cmd;
    p[1] = totalLen & 0xff;
    p[2] = (totalLen >> 8) & 0xff;
    p[3] = (totalLen >> 16) & 0xff;
    p[4] = off & 0xff;
    p[5] = (off >> 8) & 0xff;
    p[6] = (off >> 16) & 0xff;
    const chunk = full.subarray(off, Math.min(totalLen, off + FNATIC_CHUNK_BYTES));
    p.set(chunk, 7);
    out.push(p);
  }
  return out;
}
