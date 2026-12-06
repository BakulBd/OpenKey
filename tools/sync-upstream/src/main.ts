/**
 * Automated upstream compatibility & catalog audit tool (`pnpm sync:upstream`).
 *
 * Cross-checks:
 *  - Registered protocol adapters (`createDefaultRegistry`)
 *  - Device catalog (`CATALOG`) and VIA keyboard index (`via-index.json`)
 *  - Model guide (`MODEL_GUIDE`)
 *  - Linux udev rules (`udev/70-openkey.rules` & `udev/install-openkey-udev.sh`)
 *
 * Flags duplicate VID:PID entries across families, catalogued IDs missing from udev,
 * and outputs a structured compatibility summary (`--json` for machine-readable CI output).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG } from '@openkey/devices/catalog';
import { MODEL_GUIDE } from '@openkey/devices/guide';
import { createDefaultRegistry } from '@openkey/protocols';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const asJson = process.argv.includes('--json');

function hex4(n: number): string {
  return n.toString(16).toUpperCase().padStart(4, '0');
}

function parseUdevIds(file: string): Set<string> {
  const txt = readFileSync(path.join(ROOT, file), 'utf8');
  const ids = new Set<string>();
  const re = /ATTRS\{idVendor\}=="([0-9a-f]{4})",\s*ATTRS\{idProduct\}=="([0-9a-f]{4})"/gi;
  for (const m of txt.matchAll(re)) {
    ids.add(`${m[1]!.toUpperCase()}:${m[2]!.toUpperCase()}`);
  }
  return ids;
}

const registry = createDefaultRegistry();
const adapters = registry.list();
const viaRaw = JSON.parse(
  readFileSync(path.join(ROOT, 'packages/devices/src/via-index.json'), 'utf8'),
) as { boards?: unknown[] };
const viaCount = Array.isArray(viaRaw.boards) ? viaRaw.boards.length : 0;

const byFamily = new Map<string, number>();
const idOwners = new Map<string, Set<string>>();
for (const e of CATALOG) {
  byFamily.set(e.family, (byFamily.get(e.family) ?? 0) + 1);
  const key = `${hex4(e.vendorId)}:${hex4(e.productId)}`;
  if (!idOwners.has(key)) idOwners.set(key, new Set());
  idOwners.get(key)!.add(e.family);
}

const sharedIds = [...idOwners.entries()]
  .filter(([, fams]) => fams.size > 1)
  .map(([id, fams]) => ({ id, families: [...fams].sort() }));

const rulesIds = parseUdevIds('udev/70-openkey.rules');
const installerIds = parseUdevIds('udev/install-openkey-udev.sh');
const udevDrift = [
  ...[...rulesIds].filter((id) => !installerIds.has(id)).map((id) => `only-in-rules:${id}`),
  ...[...installerIds].filter((id) => !rulesIds.has(id)).map((id) => `only-in-installer:${id}`),
];

const missingFromUdev = [...idOwners.keys()].filter((id) => !rulesIds.has(id));

const byStatus = new Map<string, number>();
for (const a of adapters) {
  byStatus.set(a.manifest.status, (byStatus.get(a.manifest.status) ?? 0) + 1);
}

const summary = {
  adapters: adapters.length,
  adapterStatus: Object.fromEntries(byStatus),
  catalogEntries: CATALOG.length,
  uniqueCatalogIds: idOwners.size,
  viaIndexedBoards: viaCount,
  modelGuideEntries: MODEL_GUIDE.length,
  udevRuleIds: rulesIds.size,
  udevDriftCount: udevDrift.length,
  sharedVidPidAcrossFamilies: sharedIds.length,
  catalogMissingFromUdev: missingFromUdev.length,
  families: Object.fromEntries([...byFamily.entries()].sort((a, b) => b[1] - a[1])),
};

if (asJson) {
  console.log(JSON.stringify({ summary, sharedIds, udevDrift, missingFromUdev }, null, 2));
} else {
  console.log('OpenKey Upstream & Compatibility Audit');
  console.log('======================================');
  console.log(`Protocol adapters     : ${summary.adapters}`);
  console.log(`  status breakdown    : ${JSON.stringify(summary.adapterStatus)}`);
  console.log(
    `Device catalog        : ${summary.catalogEntries} entries (${summary.uniqueCatalogIds} unique VID:PIDs)`,
  );
  console.log(`VIA indexed keyboards : ${summary.viaIndexedBoards}`);
  console.log(`Model guide entries   : ${summary.modelGuideEntries}`);
  console.log(`Linux udev VID:PIDs   : ${summary.udevRuleIds} (drift: ${summary.udevDriftCount})`);
  console.log(
    `Shared VID:PID pairs  : ${summary.sharedVidPidAcrossFamilies} (resolved by descriptor & handshake)`,
  );
  console.log(`Catalog missing udev  : ${summary.catalogMissingFromUdev}`);
  console.log('\nTop protocol families in catalog:');
  for (const [fam, count] of Object.entries(summary.families).slice(0, 15)) {
    console.log(`  - ${fam.padEnd(20)} ${count}`);
  }
}

if (udevDrift.length > 0) {
  console.error('\nERROR: udev/70-openkey.rules and udev/install-openkey-udev.sh are out of sync!');
  process.exit(1);
}
