import { BACKUP_FORMAT, BACKUP_VERSION, planRestore, sectionFeature } from './backup.js';
import type { Backup, BackupSection, RestorePlan } from './backup.js';
import { withoutDefaults } from './model/keymap.js';
import type { KeymapState, LayerId } from './model/keymap.js';
import { usedRgbFields } from './model/lighting.js';
import type { RgbConfig } from './model/lighting.js';
import type { KeyboardDriver } from './driver.js';
import { isOpenKeyError } from './errors.js';
import type { Capabilities } from './model/capabilities.js';
import { runTransaction } from './transaction.js';
import type { Transaction, TxResult } from './transaction.js';

export interface BackupWriter {
  createdBy?: string;
  appVersion?: string;
  adapter?: { id: string; version: string; family: string };
  descriptorSignature?: string;
}

async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (isOpenKeyError(e) && e.code === 'UNSUPPORTED_FEATURE') return undefined;
    throw e;
  }
}

/** Collects everything the driver can report (device reads and mirrors) into a backup document. */
export async function collectBackup(
  driver: KeyboardDriver,
  writer: string | BackupWriter = 'OpenKey',
): Promise<Backup> {
  const w: BackupWriter = typeof writer === 'string' ? { createdBy: writer } : writer;
  const info = await driver.getDeviceInfo();
  const caps = driver.getCapabilities();
  const provenance: Backup['provenance'] = {};
  const backup: Backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    createdBy: w.createdBy ?? 'OpenKey',
    appVersion: w.appVersion ?? 'unknown',
    device: {
      model: info.model,
      profileId: info.profileId,
      identity: info.identity,
      ...(w.descriptorSignature ? { descriptorSignature: w.descriptorSignature } : {}),
    },
    firmware: { version: info.firmware.version },
    protocol: { id: info.protocol.id, name: info.protocol.name },
    adapter: w.adapter ?? { id: info.protocol.id, version: 'unknown', family: driver.protocolId },
    transport: info.transport,
    provenance,
    unknown: {},
  };
  const take = async <K extends Exclude<BackupSection, 'tft'>>(
    section: K,
    readable: boolean,
    source: 'device' | 'mirror' | 'none',
    fn: () => Promise<Backup[K]>,
  ) => {
    if (!readable || caps[sectionFeature(section, caps)].includeInBackup === false) return;
    const v = await attempt(fn);
    if (v !== undefined) {
      (backup as unknown as Record<string, unknown>)[section] = v;
      if (source !== 'none') provenance[section] = source;
    }
  };
  await take('keymap', caps.keymap.read !== 'none', caps.keymap.read, () =>
    driver.getKeymap('base'),
  );
  await take('fnLayers', caps.fnLayer.read !== 'none', caps.fnLayer.read, () =>
    driver.getKeymap('fn'),
  );
  if (backup.fnLayers) {
    for (const id of driver.getLayerIds()) {
      if (id !== 'base' && id !== 'fn')
        (backup.fnLayers.additionalLayers ??= []).push(await driver.getKeymap(id));
    }
  }
  await take('rgb', caps.rgb.read !== 'none', caps.rgb.read, () => driver.getRgbConfig());
  await take('perKeyRgb', caps.perKeyRgb.read !== 'none', caps.perKeyRgb.read, () =>
    driver.getPerKeyRgb(),
  );
  await take('macros', caps.macros.read !== 'none', caps.macros.read, () => driver.getMacros());
  const settings = caps[sectionFeature('settings', caps)].read;
  await take('settings', settings !== 'none', settings, () => driver.getSystemSettings());
  if (caps.tft.write) {
    const st = await attempt(() => driver.getTftStatus());
    backup.tft = st?.lastUpload ? { lastUpload: st.lastUpload } : {};
  }
  return backup;
}

/** One transaction per section or keymap layer; read-back only where the device itself reports the value. */
function sectionTransaction(
  driver: KeyboardDriver,
  caps: Capabilities,
  section: Exclude<BackupSection, 'tft'>,
  layer: LayerId,
): Transaction<unknown> {
  const fromDevice = caps[sectionFeature(section, caps)].read === 'device';
  const io: Record<
    Exclude<BackupSection, 'tft'>,
    { write(v: unknown): Promise<void>; read(): Promise<unknown> }
  > = {
    keymap: {
      write: (v) => driver.setKeymap({ ...(v as NonNullable<Backup['keymap']>), layer: 'base' }),
      read: () => driver.getKeymap('base'),
    },
    fnLayers: {
      write: (v) => driver.setKeymap({ ...(v as KeymapState), layer }),
      read: () => driver.getKeymap(layer),
    },
    rgb: {
      write: (v) => driver.setRgbConfig(v as NonNullable<Backup['rgb']>),
      read: () => driver.getRgbConfig(),
    },
    perKeyRgb: {
      write: (v) => driver.setPerKeyRgb(v as NonNullable<Backup['perKeyRgb']>),
      read: () => driver.getPerKeyRgb(),
    },
    macros: {
      write: (v) => driver.setMacros(v as NonNullable<Backup['macros']>),
      read: () => driver.getMacros(),
    },
    settings: {
      write: (v) => driver.setSystemSettings(v as NonNullable<Backup['settings']>),
      read: () => driver.getSystemSettings(),
    },
  };
  return {
    label: `Restore ${section === 'fnLayers' ? layer : section}`,
    ...(section === 'keymap' || section === 'fnLayers'
      ? { normalize: (v: unknown) => withoutDefaults((v as KeymapState).slots) }
      : section === 'rgb'
        ? { normalize: (v: unknown) => usedRgbFields(v as RgbConfig, driver.getRgbEffects()) }
        : {}),
    acknowledged: caps[sectionFeature(section, caps)].acknowledged ?? true,
    apply: io[section].write,
    ...(fromDevice ? { readbackFromDevice: io[section].read } : {}),
  };
}

/**
 * Writing the colours of single keys also makes the keyboard show them. When the backup was made
 * with another effect on, that effect therefore has to be written after them.
 */
function effectComesLast(driver: KeyboardDriver, backup: Backup, sections: BackupSection[]) {
  if (!backup.rgb || !sections.includes('rgb') || !sections.includes('perKeyRgb')) return false;
  const { customEffect } = driver.getRgbEffects();
  return customEffect !== undefined && backup.rgb.effect !== customEffect;
}

/**
 * Restores the planned sections, each as a transaction: write, then read back from the device
 * where the firmware can report the value. Mirror-backed sections are reported SENT_UNVERIFIED.
 * Stops at the first failure so a broken link does not continue writing.
 */
export async function restoreBackup(
  driver: KeyboardDriver,
  backup: Backup,
  plan?: RestorePlan,
  current?: Partial<Backup>,
): Promise<{ section: BackupSection; result: TxResult<unknown> }[]> {
  const caps = driver.getCapabilities();
  if (plan && !plan.compatible)
    throw new Error(`Backup is not compatible: ${plan.blocked.join(' ')}`);
  // The plan may be older than the connection: check it against the keyboard that is here now.
  const info = await driver.getDeviceInfo();
  const live = planRestore(backup, info, caps, {
    allowOtherModel: plan?.allowedTarget === info.profileId,
  });
  const p = plan ?? live;
  if (!live.compatible || p.sections.some((s) => !live.sections.includes(s)))
    throw new Error(`Backup is not compatible: ${[...live.blocked, ...live.warnings].join(' ')}`);
  const extra = p.sections.includes('fnLayers') ? (backup.fnLayers?.additionalLayers ?? []) : [];
  for (const { layer } of extra) {
    if (!driver.getLayerIds().includes(layer))
      throw new Error(`This keyboard has no ${layer}. No changes sent.`);
  }
  const results: { section: BackupSection; result: TxResult<unknown> }[] = [];
  const effectLast = effectComesLast(driver, backup, p.sections);
  const order = effectLast
    ? p.sections.flatMap((s): BackupSection[] =>
        s === 'rgb' ? ['perKeyRgb', 'rgb'] : s === 'perKeyRgb' ? [] : [s],
      )
    : p.sections;
  for (const s of order) {
    if (s === 'tft' || backup[s] === undefined) continue;
    // The effect read before the restore is no longer the one that is on.
    const covered =
      effectLast &&
      s === 'rgb' &&
      results.some((r) => r.section === 'perKeyRgb' && r.result.outcome !== 'NO_CHANGES');
    const jobs: { layer: LayerId; before: unknown; next: unknown }[] = [
      {
        layer: s === 'fnLayers' ? 'fn' : 'base',
        before: covered ? undefined : current?.[s],
        next: backup[s],
      },
    ];
    if (s === 'fnLayers') {
      const { additionalLayers, ...fn } = backup.fnLayers!;
      jobs[0]!.next = fn;
      for (const l of additionalLayers ?? [])
        jobs.push({
          layer: l.layer,
          before: current?.fnLayers?.additionalLayers?.find((v) => v.layer === l.layer),
          next: l,
        });
    }
    for (const { layer, before, next } of jobs) {
      const result = await runTransaction(sectionTransaction(driver, caps, s, layer), before, next);
      results.push({ section: s, result });
      if (['FAILED', 'MISMATCH', 'REJECTED'].includes(result.outcome)) return results;
    }
  }
  return results;
}

/** Applies the planned sections of a backup. Returns the sections actually written. */
export async function applyBackup(
  driver: KeyboardDriver,
  backup: Backup,
  plan?: RestorePlan,
): Promise<BackupSection[]> {
  const results = await restoreBackup(driver, backup, plan);
  const failed = results.find((r) => ['FAILED', 'MISMATCH', 'REJECTED'].includes(r.result.outcome));
  if (failed) throw new Error(failed.result.message);
  return [
    ...new Set(results.filter((r) => r.result.outcome !== 'NO_CHANGES').map((r) => r.section)),
  ];
}
