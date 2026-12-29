import type { Capabilities, FeatureId } from './model/capabilities.js';
import { isAvailable } from './model/capabilities.js';
import type { DeviceInfo, TransportMode } from './model/device.js';
import type { KeymapState } from './model/keymap.js';
import type { PerKeyRgb, RgbConfig } from './model/lighting.js';
import type { Macro } from './model/macros.js';
import type { SystemSettings } from './model/settings.js';

export const BACKUP_FORMAT = 'openkey-backup';
export const BACKUP_VERSION = 2;
/** Backups written by OpenAK820 (before the rename); read and migrated, never written. */
export const LEGACY_BACKUP_FORMAT = 'openak820-backup';
export const LEGACY_BACKUP_VERSION = 1;

export type BackupSection =
  'keymap' | 'fnLayers' | 'rgb' | 'perKeyRgb' | 'macros' | 'settings' | 'tft';

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  createdBy: string;
  /** OpenKey version that wrote the backup ("unknown" for migrated v1 backups). */
  appVersion: string;
  device: Pick<DeviceInfo, 'model' | 'profileId' | 'identity'> & {
    /** Canonical HID descriptor signature, when the writer knew it. */
    descriptorSignature?: string;
  };
  firmware: { version: string | null };
  protocol: { id: string; name: string };
  adapter: { id: string; version: string; family: string };
  transport: TransportMode;
  keymap?: KeymapState;
  // v2 originally held just Fn. Older documents leave any higher layers untouched.
  fnLayers?: KeymapState & { additionalLayers?: KeymapState[] };
  rgb?: RgbConfig;
  perKeyRgb?: PerKeyRgb;
  macros?: Macro[];
  settings?: SystemSettings;
  /** TFT content cannot be read back from firmware; only metadata of the last upload is kept. */
  tft?: { lastUpload?: { frames: number; at: string } };
  /** For each section: whether the data came from the device or from OpenKey's mirror. */
  provenance: Partial<Record<BackupSection, 'device' | 'mirror'>>;
  /** Fields this version does not understand are carried forward untouched. */
  unknown: Record<string, unknown>;
}

const KNOWN_KEYS = new Set([
  'format',
  'version',
  'createdAt',
  'createdBy',
  'appVersion',
  'adapter',
  'device',
  'firmware',
  'protocol',
  'transport',
  'keymap',
  'fnLayers',
  'rgb',
  'perKeyRgb',
  'macros',
  'settings',
  'tft',
  'provenance',
  'unknown',
]);

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  backup?: Backup;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function uint(n: unknown, max = 65535): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
}

function validColor(c: unknown) {
  return isObject(c) && uint(c.r, 255) && uint(c.g, 255) && uint(c.b, 255);
}

function validAction(a: unknown): boolean {
  if (!isObject(a)) return false;
  switch (a.kind) {
    case 'default':
    case 'disabled':
      return true;
    case 'keyboard':
      return uint(a.usage) && uint(a.modifiers, 255);
    case 'consumer':
    case 'system':
      return uint(a.usage);
    case 'mouse':
      return (
        typeof a.action === 'string' &&
        [
          'left',
          'right',
          'middle',
          'back',
          'forward',
          'wheel-up',
          'wheel-down',
          'left+right',
        ].includes(a.action)
      );
    case 'macro':
      return (
        uint(a.index) &&
        uint(a.repeat) &&
        typeof a.mode === 'string' &&
        ['once', 'repeat', 'toggle', 'while-held'].includes(a.mode)
      );
    case 'tap-hold':
      return uint(a.tap, 255) && uint(a.hold, 255) && uint(a.ms);
    case 'key-toggle':
      return uint(a.usage, 255);
    case 'dynamic':
      return (
        Array.isArray(a.depths) &&
        a.depths.length === 4 &&
        a.depths.every((d) => typeof d === 'number' && d > 0 && d <= 10) &&
        Array.isArray(a.keys) &&
        a.keys.length > 0 &&
        a.keys.length <= 4 &&
        a.keys.every(
          (k) =>
            isObject(k) &&
            uint(k.usage, 255) &&
            Array.isArray(k.stages) &&
            k.stages.length === 4 &&
            k.stages.every((s) => s === 'none' || s === 'tap' || s === 'hold'),
        )
      );
    case 'layer':
      return uint(a.layer) && (a.mode === 'momentary' || a.mode === 'toggle');
    case 'special':
      return uint(a.code, 0xffffffff);
    case 'raw':
      return Array.isArray(a.bytes) && a.bytes.length > 0 && a.bytes.every((b) => uint(b, 255));
    default:
      return false;
  }
}

function validSlots(slots: unknown, valid: (entry: unknown) => boolean) {
  return (
    isObject(slots) &&
    Object.entries(slots).every(
      ([k, v]) => /^(0|[1-9][0-9]*)$/.test(k) && uint(Number(k)) && valid(v),
    )
  );
}

export function validMacros(value: unknown): value is Macro[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<number>();
  return value.every((m) => {
    if (
      !isObject(m) ||
      !uint(m.index) ||
      seen.has(m.index) ||
      !Array.isArray(m.events) ||
      (m.name !== undefined && typeof m.name !== 'string')
    )
      return false;
    seen.add(m.index);
    return m.events.every(
      (e) =>
        isObject(e) &&
        (e.type === 'delay'
          ? uint(e.ms, 0xffffffff)
          : typeof e.down === 'boolean' &&
            (e.type === 'key'
              ? uint(e.usage)
              : e.type === 'mouse' &&
                typeof e.button === 'string' &&
                ['left', 'right', 'middle'].includes(e.button))),
    );
  });
}

function validSettings(s: unknown) {
  if (!isObject(s)) return false;
  return (
    ['sleepTime', 'keyResponseTime', 'fnSwitch', 'pollingRateHz'].every(
      (k) => s[k] === undefined || Number.isFinite(s[k]),
    ) &&
    [
      'disableWinKey',
      'disableAltTab',
      'disableAltF4',
      'gameMode',
      'nKeyRollover',
      'swapArrows',
    ].every((k) => s[k] === undefined || typeof s[k] === 'boolean') &&
    (s.extra === undefined || (isObject(s.extra) && Object.values(s.extra).every(Number.isFinite)))
  );
}

/** v1 (OpenAK820) → v2: adds appVersion and adapter; data sections are unchanged. */
function migrateV1(v1: Record<string, unknown>): Record<string, unknown> {
  const protocol = isObject(v1.protocol) ? v1.protocol : {};
  const id = typeof protocol.id === 'string' ? protocol.id : 'unknown';
  return {
    ...v1,
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    appVersion: 'unknown',
    adapter: { id, version: 'unknown', family: id },
  };
}

export function validateBackup(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObject(raw)) return { ok: false, errors: ['Backup is not a JSON object'], warnings };
  let input: Record<string, unknown> = raw;
  if (input.format === LEGACY_BACKUP_FORMAT && input.version === LEGACY_BACKUP_VERSION) {
    input = migrateV1(input);
    warnings.push('Migrated from an OpenAK820 backup (format v1).');
  } else {
    if (input.format !== BACKUP_FORMAT) errors.push(`Unknown format "${String(input.format)}"`);
    else if (typeof input.version === 'number' && input.version > BACKUP_VERSION)
      errors.push(
        `Backup version ${input.version} is newer than this OpenKey supports (${BACKUP_VERSION}); update OpenKey.`,
      );
    else if (input.version !== BACKUP_VERSION)
      errors.push(`Unsupported backup version ${String(input.version)}`);
  }
  if (!isObject(input.adapter) || typeof input.adapter.id !== 'string')
    errors.push('Missing adapter');
  if (
    !isObject(input.device) ||
    typeof input.device.model !== 'string' ||
    typeof input.device.profileId !== 'string' ||
    !isObject(input.device.identity) ||
    !uint(input.device.identity.vendorId) ||
    !uint(input.device.identity.productId)
  )
    errors.push('Missing device identity');
  if (!isObject(input.protocol) || typeof input.protocol.id !== 'string')
    errors.push('Missing protocol id');

  if (
    !isObject(input.firmware) ||
    (input.firmware.version !== null && typeof input.firmware.version !== 'string')
  )
    errors.push('Missing firmware version');
  for (const section of ['keymap', 'fnLayers'] as const) {
    const s = input[section];
    if (s === undefined) continue;
    if (
      !isObject(s) ||
      s.layer !== (section === 'keymap' ? 'base' : 'fn') ||
      !validSlots(s.slots, validAction)
    ) {
      errors.push(`${section} is malformed`);
      continue;
    }
    if (s.additionalLayers !== undefined) {
      const layers = new Set<string>();
      if (
        section !== 'fnLayers' ||
        !Array.isArray(s.additionalLayers) ||
        !s.additionalLayers.every((l) => {
          if (
            !isObject(l) ||
            typeof l.layer !== 'string' ||
            !/^layer([2-9]|[1-9][0-9]+)$/.test(l.layer) ||
            layers.has(l.layer)
          )
            return false;
          layers.add(l.layer);
          return validSlots(l.slots, validAction);
        })
      )
        errors.push('Invalid or duplicate additional keymap layer');
    }
  }
  if (input.macros !== undefined && !validMacros(input.macros)) errors.push('macros is malformed');
  if (input.rgb !== undefined) {
    const rgb = input.rgb;
    if (
      !isObject(rgb) ||
      !Number.isFinite(rgb.effect) ||
      !validColor(rgb.color) ||
      (rgb.color2 !== undefined && !validColor(rgb.color2)) ||
      (rgb.colorful !== undefined && typeof rgb.colorful !== 'boolean') ||
      (rgb.direction !== undefined &&
        (typeof rgb.direction !== 'string' ||
          ![
            'left',
            'right',
            'up',
            'down',
            'clockwise',
            'anticlockwise',
            'inwards',
            'outwards',
          ].includes(rgb.direction))) ||
      !Number.isFinite(rgb.speed) ||
      !Number.isFinite(rgb.brightness)
    )
      errors.push('rgb is malformed');
  }
  if (input.perKeyRgb !== undefined && !validSlots(input.perKeyRgb, validColor))
    errors.push('perKeyRgb is malformed');
  if (input.settings !== undefined && !validSettings(input.settings))
    errors.push('settings is malformed');

  const unknown: Record<string, unknown> = isObject(input.unknown) ? { ...input.unknown } : {};
  for (const k of Object.keys(input)) {
    if (!KNOWN_KEYS.has(k)) {
      unknown[k] = input[k];
      warnings.push(`Unknown top-level field "${k}" preserved`);
    }
  }
  if (errors.length) return { ok: false, errors, warnings };
  const backup = {
    ...(input as unknown as Backup),
    unknown,
    provenance: (input.provenance as Backup['provenance']) ?? {},
  };
  return { ok: true, errors, warnings, backup };
}

/** The capability behind each part of a backup, except the settings, which are many. */
export const SECTION_FEATURE = {
  keymap: 'keymap',
  fnLayers: 'fnLayer',
  rgb: 'rgb',
  perKeyRgb: 'perKeyRgb',
  macros: 'macros',
  tft: 'tft',
} as const satisfies Record<Exclude<BackupSection, 'settings'>, FeatureId>;

/** What the keyboard settings page can change; the first one a keyboard has speaks for them all. */
export const SETTINGS_FEATURES = [
  'sleep',
  'keyResponse',
  'pollingRate',
  'winLock',
  'altLocks',
  'nKeyRollover',
  'arrowSwap',
  'gameMode',
] as const satisfies readonly FeatureId[];

/** The capability that governs one part of a backup on this keyboard. */
export function sectionFeature(section: BackupSection, caps: Capabilities): FeatureId {
  if (section !== 'settings') return SECTION_FEATURE[section];
  return (
    SETTINGS_FEATURES.find((f) => caps[f].write) ??
    SETTINGS_FEATURES.find((f) => caps[f].read !== 'none') ??
    'sleep'
  );
}

export interface RestorePlan {
  compatible: boolean;
  blocked: string[];
  warnings: string[];
  /** Profile of the other model that the user allowed for the sections stored by key position. */
  allowedTarget?: string;
  sections: BackupSection[];
}

/** Decides which sections of a backup can be written to the connected keyboard. */
/** Sections indexed by firmware key slot or LED index: meaningless on a different model. */
const SLOT_SECTIONS: readonly BackupSection[] = ['keymap', 'fnLayers', 'perKeyRgb'];

export function planRestore(
  backup: Backup,
  device: DeviceInfo,
  caps: Capabilities,
  opts: {
    /** Restore slot-indexed sections onto a different model anyway (explicit user choice only). */
    allowOtherModel?: boolean;
  } = {},
): RestorePlan {
  const blocked: string[] = [];
  const warnings: string[] = [];
  const otherModel = backup.device.profileId !== device.profileId;
  if (backup.protocol.id !== device.protocol.id) {
    blocked.push(
      `Backup was taken with protocol "${backup.protocol.id}" but the keyboard uses "${device.protocol.id}".`,
    );
  }
  if (otherModel) {
    warnings.push(
      opts.allowOtherModel
        ? `Backup model "${backup.device.model}" differs from connected "${device.model}"; key positions may not match.`
        : `Backup model "${backup.device.model}" differs from connected "${device.model}": keymaps and per-key colours are skipped because key positions differ between models.`,
    );
  }
  if (
    backup.firmware.version &&
    device.firmware.version &&
    backup.firmware.version !== device.firmware.version
  ) {
    warnings.push(
      `Firmware differs (backup ${backup.firmware.version}, keyboard ${device.firmware.version}).`,
    );
  }
  const sections: BackupSection[] = [];
  for (const s of ['keymap', 'fnLayers', 'rgb', 'perKeyRgb', 'macros', 'settings'] as const) {
    if (backup[s] === undefined) continue;
    if (otherModel && !opts.allowOtherModel && SLOT_SECTIONS.includes(s)) continue;
    const feature = sectionFeature(s, caps);
    const support = caps[feature];
    if ((s === 'keymap' || s === 'fnLayers') && support.includeInBackup === false) {
      blocked.push(`Cannot restore ${s} until the keyboard layout is loaded.`);
      continue;
    }
    if (!isAvailable(support) || !support.write) {
      warnings.push(`Section "${s}" skipped: the keyboard does not support writing ${feature}.`);
      continue;
    }
    sections.push(s);
  }
  if (backup.tft)
    warnings.push('TFT images cannot be restored from a backup (the firmware cannot export them).');
  return {
    compatible: blocked.length === 0,
    blocked,
    warnings,
    sections,
    ...(otherModel && opts.allowOtherModel ? { allowedTarget: device.profileId } : {}),
  };
}

export interface BackupChange {
  section: string;
  path: string;
  before: unknown;
  after: unknown;
}

/** Shallow-structural diff used for the "Preview changes" step. */
export function diffBackups(current: Partial<Backup>, incoming: Partial<Backup>): BackupChange[] {
  const changes: BackupChange[] = [];
  const walk = (section: string, path: string, a: unknown, b: unknown): void => {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    if (isObject(a) && isObject(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
        walk(section, `${path}.${k}`, a[k], b[k]);
      return;
    }
    changes.push({ section, path, before: a, after: b });
  };
  for (const s of ['keymap', 'fnLayers', 'rgb', 'perKeyRgb', 'macros', 'settings'] as const) {
    if (incoming[s] === undefined) continue;
    if (s === 'keymap' || s === 'fnLayers') {
      walk(s, s + '.slots', current[s]?.slots, incoming[s].slots);
      if (s === 'fnLayers')
        for (const layer of incoming.fnLayers?.additionalLayers ?? []) {
          const before = current.fnLayers?.additionalLayers?.find((l) => l.layer === layer.layer);
          walk(s, s + '.' + layer.layer + '.slots', before?.slots, layer.slots);
        }
    } else walk(s, s, current[s], incoming[s]);
  }
  return changes;
}
