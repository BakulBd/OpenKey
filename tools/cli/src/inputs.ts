import type {
  KeyboardDriver,
  LayerId,
  SettingOption,
  SettingsSchema,
  SystemSettings,
} from '@openkey/core';

/** IDs are unambiguous. For a human layer label, require a unique match. */
export function resolveLayer(
  driver: Pick<KeyboardDriver, 'getLayerIds' | 'getLayerLabel'>,
  raw = 'base',
): LayerId {
  const input = raw.trim().toLowerCase();
  const ids = driver.getLayerIds();
  const exact = ids.find((id) => id === input);
  if (exact) return exact;
  const named = ids.filter((id) => driver.getLayerLabel(id)?.toLowerCase() === input);
  if (input && named.length === 1) return named[0]!;
  const choices = ids.map((id) => {
    const label = driver.getLayerLabel(id);
    return label ? `${id} (${label})` : id;
  });
  throw new Error(`Invalid or ambiguous layer "${raw}". Choose from ${choices.join(', ')}.`);
}

export function integerOption(
  value: string,
  flag: string,
  range?: { min: number; max: number },
): number {
  const parsed = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(parsed) ||
    (range && (parsed < range.min || parsed > range.max))
  )
    throw new Error(
      `Invalid --${flag} value "${value}". Expected an integer${range ? ' from ' + range.min + ' to ' + range.max : ''}.`,
    );
  return parsed;
}

function choice(flag: string, raw: string, options: SettingOption[] | undefined) {
  const value = integerOption(raw, flag);
  if (options && !options.some((o) => o.value === value))
    throw new Error(
      `Invalid --${flag} value. Choose from ${options.map((o) => o.value).join(', ')}.`,
    );
  return value;
}

type Flags = Partial<
  Record<
    | 'sleep'
    | 'key-response'
    | 'polling-rate'
    | 'win-lock'
    | 'alt-tab-lock'
    | 'alt-f4-lock'
    | 'nkro'
    | 'swap-arrows',
    string | undefined
  >
>;
export function settingsChange(
  cur: SystemSettings,
  schema: SettingsSchema,
  flags: Flags,
): SystemSettings {
  const next = { ...cur };
  let supplied = false;
  for (const [flag, field] of [
    ['sleep', 'sleepTime'],
    ['key-response', 'keyResponseTime'],
    ['polling-rate', 'pollingRateHz'],
  ] as const) {
    const value = flags[flag];
    if (value === undefined) continue;
    if (cur[field] === undefined && !schema[field])
      throw new Error(`This keyboard does not support --${flag}.`);
    next[field] = choice(flag, value, schema[field]);
    supplied = true;
  }
  for (const [flag, field] of [
    ['win-lock', 'disableWinKey'],
    ['alt-tab-lock', 'disableAltTab'],
    ['alt-f4-lock', 'disableAltF4'],
    ['nkro', 'nKeyRollover'],
    ['swap-arrows', 'swapArrows'],
  ] as const) {
    const value = flags[flag];
    if (value === undefined) continue;
    if (cur[field] === undefined) throw new Error(`This keyboard does not support --${flag}.`);
    if (!/^(on|yes|1|true|off|no|0|false)$/i.test(value))
      throw new Error(`Use on or off for --${flag}.`);
    next[field] = /^(on|yes|1|true)$/i.test(value);
    supplied = true;
  }
  if (!supplied) throw new Error('Choose at least one setting. See "openkey settings get".');
  return next;
}
