import { SONIX_BOARDS, getProfile, sonixBoard } from '@openkey/devices';
import type { ModelProfile } from '@openkey/devices';
import type { DeviceIdentity, FeatureId, SystemSettings, TftGeometry } from '@openkey/core';

/** Commands that can be known for a model one by one; lighting is known for all of them. */
export type CommandGroup = 'perKey' | 'keymap' | 'macros' | 'settings' | 'clock' | 'screen';

/** How a model differs from the AK820 MAX, whose vendor program the adapter follows. */
export interface ModelLimits {
  /** The only commands seen on this model; the driver refuses every other one. Absent: all known. */
  known?: readonly CommandGroup[];
  /** Settings the vendor program of this model does not have. */
  missing?: readonly FeatureId[];
  /** Where the commands were seen. */
  source: string;
  /** AK35i V4: packets are repeated exactly as captured (no SAVE after a read, every LED listed). */
  exact?: boolean;
  /** Brightness and speed sent with the per-key effect; the AK820 MAX program sends none. */
  customLevels?: number;
  /** What the vendor software shows before anything was set. */
  settings?: SystemSettings;
  /** The settings packet marks the key locks as on only when one of them is. */
  lockFlag?: boolean;
  /**
   * ENDORFY's build: the per-key effect carries the brightness in use, FINISH is acknowledged, the
   * settings packet has its own fields, and the vendor program has no way to turn the light off.
   */
  endorfy?: boolean;
  /** The Caps Lock key turns white while Caps Lock is on. */
  whiteCapsLock?: boolean;
}

/** False for a command nobody has seen on this model. */
export const isKnown = (limits: ModelLimits | undefined, group: CommandGroup): boolean =>
  limits?.known?.includes(group) ?? true;

export interface SonixFeatureVariant {
  id: string;
  profile: ModelProfile;
  /** True when the product string matched a known model; false for the generic fallback. */
  known: boolean;
  /** The owner named the model, because the keyboard only reports a generic USB name. */
  chosen?: boolean;
  /** Absent: every command of the family is known for this model. */
  limits?: ModelLimits;
}

/** Features of the family that ENDORFY's program does not have. */
const NOT_ENDORFY: readonly FeatureId[] = [
  'fnLayer',
  'realtimeRgb',
  'sleep',
  'keyResponse',
  'altLocks',
];
const ENDORFY_LIMITS: Record<string, ModelLimits> = Object.fromEntries(
  SONIX_BOARDS.filter((b) => b.endorfy).map((b) => [
    b.id,
    {
      source: `${b.driver} (vendor program, read for its packets)`,
      // The Compact has other key swaps in that place, which are not decoded.
      missing: b.id.includes('compact') ? [...NOT_ENDORFY, 'arrowSwap'] : NOT_ENDORFY,
      endorfy: true,
      ...(b.whiteCapsLock ? { whiteCapsLock: true } : {}),
    } satisfies ModelLimits,
  ]),
);

/** The first generation of the vendor program (2022–2024): same commands, small packet differences. */
const firstGeneration = (program: string, customLevels: number): ModelLimits => ({
  source: `${program} (vendor program, read for its packets)`,
  customLevels,
  lockFlag: true,
});

const LIMITS: Record<string, ModelLimits> = {
  ...ENDORFY_LIMITS,
  'ajazz-ak35i-v4': {
    known: ['perKey'],
    exact: true,
    source: 'fixtures/rgb/ak35i-v4-owner-rgb-captures.json (vendor software, USB)',
  },
  'ajazz-ak832-pro': {
    ...firstGeneration('AJAZZ AK832 Pro driver of 2023-05', 5),
    settings: { sleepTime: 2, keyResponseTime: 2 },
  },
  'infiverse-infi75': firstGeneration('INFI75 Driver 1.1', 5),
  'epomaker-ek68': firstGeneration('EPOMAKER EK68 Driver 1.1', 15),
  'epomaker-ek68-iso': {
    ...firstGeneration('EPOMAKER EK68 ISO Driver', 15),
    missing: ['keyResponse'],
    settings: { keyResponseTime: 0 },
  },
  'reccazr-kw75': {
    ...firstGeneration('RECCAZR KW75 Driver', 15),
    missing: ['keyResponse'],
    settings: { keyResponseTime: 0 },
  },
};

/**
 * Models whose product string is generic ("USB KEYBOARD", "Gaming Keyboard") or not published, so
 * only their owner can name them. Never matched by name, PID or fingerprint: other keyboards share
 * all three.
 */
const CHOOSABLE: readonly string[] = [
  'ajazz-ak35i-v4',
  'ajazz-ak980-v2',
  'ajazz-ak832-pro',
  ...SONIX_BOARDS.filter((b) => b.ask).map((b) => b.id),
];

/** What the adapter needs from a USB identity to name the model. */
export type UsbName = Pick<DeviceIdentity, 'vendorId' | 'productId' | 'productName'>;

/** The models an owner can pick, those whose vendor program lists this USB identity first. */
export function modelChoices(id: UsbName): { id: string; model: string }[] {
  const listed = (p: ModelProfile) =>
    p.productNames.includes(id.productName.trim()) &&
    p.vendorIds.some((v) => Number(v) === id.vendorId) &&
    p.productIds.some((v) => Number(v) === id.productId);
  return CHOOSABLE.map((c) => getProfile(c)!)
    .sort((a, b) => Number(listed(b)) - Number(listed(a)))
    .map(({ id: choice, model }) => ({ id: choice, model }));
}

const BY_PRODUCT: Record<string, string> = {
  'AK820 MAX': 'ak820-max-plus',
  AK820: 'ak820-pro',
  'AULA F108Pro': 'aula-f108-pro',
  'AULA-NOVA75': 'aula-nova75',
  AK650: 'ajazz-ak650',
};

/**
 * Screens of the boards that share this protocol. A keyboard whose product string is not known
 * (generic strings such as "USB KEYBOARD", or new models) must have its screen size chosen before an
 * upload: sending the wrong size garbles the picture, and too many frames can overwrite the
 * keyboard's own menu graphics (F108 Pro, 141 frames; NOVA75, 107).
 */
export const SCREEN_CHOICES: readonly TftGeometry[] = [
  {
    id: '128x128',
    label: '128 × 128 — AK820 MAX / Pro, AK650, AKS075, AULA F75 Max, Vibe75',
    width: 128,
    height: 128,
    maxFrames: 140,
  },
  {
    id: '240x135',
    label: '240 × 135 — AK980 V2, AK35i V3 MAX, AULA F108 Pro, NOVA75',
    width: 240,
    height: 135,
    // The smallest cap among these boards (NOVA75: 107; F108 Pro: 141), so no choice overruns one.
    maxFrames: 107,
  },
  {
    id: '135x240',
    label: '135 × 240 (upright) — AULA EA75 MAX, INFI75',
    width: 135,
    height: 240,
    maxFrames: 141,
  },
  { id: '160x96', label: '160 × 96 — AK832 Pro', width: 160, height: 96, maxFrames: 255 },
  {
    id: '96x160',
    label: '96 × 160 (upright) — Mechlands Vibe99',
    width: 96,
    height: 160,
    maxFrames: 255,
  },
  { id: '320x170', label: '320 × 170 — Epomaker G84 Pro', width: 320, height: 170, maxFrames: 75 },
];

/**
 * PID 0x8009 is a generic Sonix PID shared by many AJAZZ boards (AK820, AK980 PRO, NS87 …), so the
 * USB product string – the same key the official drivers use – selects the model parameters.
 */
export function resolveVariant(usb: UsbName, chosenId?: string | null): SonixFeatureVariant {
  const board = sonixBoard(usb.vendorId, usb.productId, usb.productName);
  const id = BY_PRODUCT[usb.productName.trim()] ?? (board?.ask ? undefined : board?.id);
  const named = id ?? CHOOSABLE.find((c) => c === chosenId);
  const profile = named ? getProfile(named) : undefined;
  if (!profile) return { id: 'generic', profile: getProfile('ak820-max-plus')!, known: false };
  const limits = LIMITS[profile.id];
  return {
    id: profile.variant,
    profile,
    known: !!id,
    ...(id ? {} : { chosen: true }),
    ...(limits ? { limits } : {}),
  };
}
