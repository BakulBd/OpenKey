import { deepEqual } from '../diff.js';

/**
 * Protocol-neutral key action model. Protocol adapters translate these to and from their
 * on-wire slot encodings; the UI never sees wire bytes.
 */

export type MouseAction =
  'left' | 'right' | 'middle' | 'back' | 'forward' | 'wheel-up' | 'wheel-down' | 'left+right';

export type MacroPlayMode = 'once' | 'repeat' | 'toggle' | 'while-held';

/** What a key of a dynamic keystroke does at one of its four depths. */
export type DynamicStage = 'none' | 'tap' | 'hold';

export interface DynamicKey {
  /** HID Keyboard usage. */
  usage: number;
  /**
   * At each depth: nothing, one tap, or held down until the next depth. A key held over several
   * depths has `hold` at each of them; the last depth lets everything go, so it can only tap.
   */
  stages: [DynamicStage, DynamicStage, DynamicStage, DynamicStage];
}

export type KeyAction =
  /** The firmware's factory function for this position. */
  | { kind: 'default' }
  | { kind: 'disabled' }
  /** HID Keyboard/Keypad page (0x07) usage plus modifier bitmask (bit0 LCtrl … bit7 RGUI). */
  | { kind: 'keyboard'; usage: number; modifiers: number }
  /** HID Consumer page (0x0C) usage, e.g. 0xCD play/pause. */
  | { kind: 'consumer'; usage: number }
  /** HID Generic Desktop system control usage, e.g. 0x82 sleep. */
  | { kind: 'system'; usage: number }
  | { kind: 'mouse'; action: MouseAction }
  | { kind: 'macro'; index: number; mode: MacroPlayMode; repeat: number }
  | { kind: 'layer'; layer: number; mode: 'momentary' | 'toggle' }
  /** One key when tapped, another while held for at least `ms` (HID Keyboard usages). */
  | { kind: 'tap-hold'; tap: number; hold: number; ms: number }
  /** Each tap presses or releases `usage`; held down, it works like the plain key. */
  | { kind: 'key-toggle'; usage: number }
  /**
   * Dynamic keystroke of a magnetic switch: up to four keys sent at four depths of one press. The
   * depths in mm are: down past the first point, down past the second, back up past each of them.
   */
  | { kind: 'dynamic'; depths: [number, number, number, number]; keys: DynamicKey[] }
  /** Vendor function (lighting control, profile switch …) identified by a protocol-specific code. */
  | { kind: 'special'; code: number; label?: string }
  /** Encoding OpenKey does not edit; preserved byte-for-byte. `label` says what it is, if known. */
  | { kind: 'raw'; bytes: number[]; label?: string };

/** `base` and `fn` for two-layer boards; `layer2`, `layer3` … for firmware with more layers. */
export type LayerId = 'base' | 'fn' | `layer${number}`;

/** 0 for base, 1 for fn, n for `layer<n>`. */
export function layerIndex(id: LayerId): number {
  return id === 'base' ? 0 : id === 'fn' ? 1 : Number(id.slice(5));
}

export function layerIdAt(n: number): LayerId {
  return n === 0 ? 'base' : n === 1 ? 'fn' : `layer${n}`;
}

export type KeyActionKind = KeyAction['kind'];

/** A keymap is a sparse mapping of firmware slot index → action. Missing slots mean `default`. */
export interface KeymapState {
  layer: LayerId;
  slots: Record<number, KeyAction>;
  /** What `default` does on a slot, where the keyboard reports it and it is not just the legend. */
  factory?: Record<number, KeyAction>;
  /** `device` when read back from firmware; `mirror` when reconstructed from OpenKey's last write. */
  provenance: 'device' | 'mirror' | 'assumed-default';
  updatedAt?: string;
}

/** Keys that do something else than from the factory: a missing key and an explicit `default` are one. */
export function withoutDefaults(slots: Record<number, KeyAction>): Record<number, KeyAction> {
  return Object.fromEntries(Object.entries(slots).filter(([, a]) => a.kind !== 'default'));
}

/** The key map as it is compared after a write. */
export function comparableKeys(slots: Record<number, KeyAction>): Record<number, KeyAction> {
  return Object.fromEntries(
    Object.entries(withoutDefaults(slots)).map(([slot, a]) => [slot, essential(a)]),
  );
}

/**
 * The key map to send after an edit. Drivers that read every key back change only the keys they are
 * given, so a key that went back to its factory function has to be named.
 */
export function slotsToSend(
  before: Record<number, KeyAction>,
  after: Record<number, KeyAction>,
): Record<number, KeyAction> {
  const reset = Object.keys(before).filter((slot) => !(slot in after));
  return { ...after, ...Object.fromEntries(reset.map((slot) => [slot, { kind: 'default' }])) };
}

export const MODIFIER_BITS = {
  LCtrl: 0x01,
  LShift: 0x02,
  LAlt: 0x04,
  LGui: 0x08,
  RCtrl: 0x10,
  RShift: 0x20,
  RAlt: 0x40,
  RGui: 0x80,
} as const;

/** HID usages 0xE0..0xE7 are modifier keys; this maps them to their bitmask. */
export function modifierBitForUsage(usage: number): number | undefined {
  if (usage >= 0xe0 && usage <= 0xe7) return 1 << (usage - 0xe0);
  return undefined;
}

/** Same function, whatever order the fields are in. */
export function actionsEqual(a: KeyAction, b: KeyAction): boolean {
  return deepEqual(essential(a), essential(b));
}

/**
 * The parts of an action that make a difference. A label only names what the bytes say, and a macro
 * has a count only when it plays a number of times: some keyboards report 0 for the others, some 1.
 */
function essential(action: KeyAction): KeyAction {
  if (action.kind === 'macro' && action.mode !== 'repeat') return { ...action, repeat: 0 };
  if (!('label' in action)) return action;
  const { label: _, ...rest } = action;
  return rest;
}

export function describeAction(
  a: KeyAction,
  usageName: (page: number, usage: number) => string,
): string {
  switch (a.kind) {
    case 'default':
      return 'Default';
    case 'disabled':
      return 'Disabled';
    case 'keyboard': {
      const mods = Object.entries(MODIFIER_BITS)
        .filter(([, bit]) => (a.modifiers & bit) !== 0)
        .map(([name]) => name);
      const key = a.usage ? usageName(0x07, a.usage) : '';
      return [...mods, key].filter(Boolean).join('+') || 'None';
    }
    case 'consumer':
      return usageName(0x0c, a.usage);
    case 'system':
      return usageName(0x01, a.usage);
    case 'mouse':
      return `Mouse ${a.action}`;
    case 'macro':
      return `Macro ${a.index + 1} (${a.mode}${a.mode === 'repeat' ? ` ×${a.repeat}` : ''})`;
    case 'layer':
      return `Layer ${a.layer} (${a.mode})`;
    case 'tap-hold':
      return `${usageName(0x07, a.tap)} / hold: ${usageName(0x07, a.hold)} (${a.ms} ms)`;
    case 'key-toggle':
      return `${usageName(0x07, a.usage)} on/off`;
    case 'dynamic':
      return `Dynamic: ${a.keys.map((k) => usageName(0x07, k.usage)).join(', ')}`;
    case 'special':
      return a.label ?? `Special 0x${a.code.toString(16)}`;
    case 'raw':
      if (a.label) return a.label;
      return `Raw ${a.bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
  }
}

const CAP_MODIFIERS = ['Ctrl', 'Shift', 'Alt', 'Win'] as const;
const CAP_MOUSE: Record<MouseAction, string> = {
  left: 'Click',
  right: 'RClick',
  middle: 'MClick',
  back: 'MBack',
  forward: 'MFwd',
  'wheel-up': 'Whl ↑',
  'wheel-down': 'Whl ↓',
  'left+right': 'L+R',
};

/**
 * A key action in the few characters a key cap has room for. `describeAction` stays the full text
 * for the inspector, tooltips and screen readers.
 */
export function capAction(
  a: KeyAction,
  capName: (page: number, usage: number) => string,
): string | undefined {
  switch (a.kind) {
    case 'default':
      return undefined;
    case 'raw':
      // "SOCD A + D (last key wins)" has no room; its first word says what kind of key it is.
      return a.label?.split(' ')[0];
    case 'disabled':
      return '✕';
    case 'keyboard': {
      const held = (a.modifiers | (a.modifiers >> 4)) & 0x0f;
      const mods = CAP_MODIFIERS.filter((_, bit) => held & (1 << bit));
      const key = a.usage ? capName(0x07, a.usage) : '';
      // Two or more modifiers never fit in full: C+S+Esc.
      const shown = key && mods.length > 1 ? mods.map((m) => m[0]) : mods;
      return [...shown, key].filter(Boolean).join('+') || undefined;
    }
    case 'consumer':
      return capName(0x0c, a.usage);
    case 'system':
      return capName(0x01, a.usage);
    case 'mouse':
      return CAP_MOUSE[a.action];
    case 'macro':
      return `M${a.index + 1}`;
    case 'layer':
      return `${a.mode === 'momentary' ? 'MO' : 'TG'}(${a.layer})`;
    case 'tap-hold':
      return `${capName(0x07, a.tap)}/${capName(0x07, a.hold)}`;
    case 'key-toggle':
      return `${capName(0x07, a.usage)} ⇅`;
    case 'dynamic':
      return `${a.keys[0] ? capName(0x07, a.keys[0].usage) : ''} ↕`;
    case 'special':
      return a.label;
  }
}
