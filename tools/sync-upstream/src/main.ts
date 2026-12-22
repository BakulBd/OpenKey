/**
 * Automated upstream discovery, compatibility audit & hardware-honesty classifier (`pnpm sync:upstream`).
 *
 * Modes:
 *  - Default (offline): audits registered adapters, device catalog, VIA registry, model guide,
 *    and Linux udev rules (exiting non-zero on udev drift), and prints separate honest counts for
 *    physically verified, community-documented, protocol-validated, experimental, detection-only,
 *    and registry-only entries.
 *  - `--check-upstream`: queries GitHub API for latest commit SHAs of pinned repositories in
 *    `packages/devices/src/upstream-pins.json` to flag upstream updates for human-reviewed PRs
 *    (never auto-modifying hardware write commands).
 *  - `--json`: emits machine-readable JSON for CI artifacts and automated gap tracking.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG } from '@openkey/devices/catalog';
import { MODEL_GUIDE } from '@openkey/devices/guide';
import { SERIAL_PROTOCOLS, createDefaultRegistry } from '@openkey/protocols';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const asJson = process.argv.includes('--json');
const checkUpstream = process.argv.includes('--check-upstream');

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

interface UpstreamPin {
  id: string;
  repo: string;
  branch: string;
  license: string;
  mode: string;
  scope: string;
  pinnedRef: string;
}

interface UpstreamStatus {
  id: string;
  repo: string;
  branch: string;
  pinnedRef: string;
  latestSha: string | null;
  status: 'up-to-date' | 'update-available' | 'unresolved';
}

async function pollUpstreamPins(pins: UpstreamPin[]): Promise<UpstreamStatus[]> {
  const results: UpstreamStatus[] = [];
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'OpenKey-Upstream-Sync',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  for (const p of pins) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${p.repo}/commits/${encodeURIComponent(p.branch)}`,
        { headers, signal: AbortSignal.timeout(8000) },
      );
      if (!res.ok) {
        results.push({
          id: p.id,
          repo: p.repo,
          branch: p.branch,
          pinnedRef: p.pinnedRef,
          latestSha: null,
          status: 'unresolved',
        });
        continue;
      }
      const data = (await res.json()) as { sha?: string };
      const sha = data.sha ? data.sha.slice(0, 12) : null;
      const isSame = sha !== null && (p.pinnedRef === sha || p.pinnedRef === p.branch);
      results.push({
        id: p.id,
        repo: p.repo,
        branch: p.branch,
        pinnedRef: p.pinnedRef,
        latestSha: sha,
        status: sha ? (isSame ? 'up-to-date' : 'update-available') : 'unresolved',
      });
    } catch {
      results.push({
        id: p.id,
        repo: p.repo,
        branch: p.branch,
        pinnedRef: p.pinnedRef,
        latestSha: null,
        status: 'unresolved',
      });
    }
  }
  return results;
}

async function main() {
  const registry = createDefaultRegistry();
  const adapters = registry.list();
  const viaRaw = JSON.parse(
    readFileSync(path.join(ROOT, 'packages/devices/src/via-index.json'), 'utf8'),
  ) as { boards?: unknown[] };
  const viaCount = Array.isArray(viaRaw.boards) ? viaRaw.boards.length : 0;
  const pinsRaw = JSON.parse(
    readFileSync(path.join(ROOT, 'packages/devices/src/upstream-pins.json'), 'utf8'),
  ) as { sources: UpstreamPin[] };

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

  // Separate, honest hardware verification classification counts
  const tiers = {
    physicallyVerifiedCatalog: CATALOG.filter((e) => e.status === 'verified').length,
    communityDocumentedCatalog: CATALOG.filter((e) => e.status === 'community').length,
    protocolValidatedAdapters: adapters.filter(
      (a) => a.manifest.status === 'verified' || a.manifest.status === 'community',
    ).length,
    experimentalCatalog: CATALOG.filter((e) => e.status === 'experimental').length,
    detectionOnlyOrResearchCatalog: CATALOG.filter(
      (e) => e.status === 'research' || e.status === 'unsupported',
    ).length,
    registryOnlyViaBoards: viaCount,
  };

  const upstream = checkUpstream ? await pollUpstreamPins(pinsRaw.sources) : undefined;

  const summary = {
    webhidAdapters: adapters.length,
    serialAdapters: SERIAL_PROTOCOLS.length,
    totalProtocols: adapters.length + SERIAL_PROTOCOLS.length,
    catalogEntries: CATALOG.length,
    uniqueCatalogIds: idOwners.size,
    viaIndexedBoards: viaCount,
    modelGuideEntries: MODEL_GUIDE.length,
    udevRuleIds: rulesIds.size,
    udevDriftCount: udevDrift.length,
    sharedVidPidAcrossFamilies: sharedIds.length,
    catalogMissingFromUdev: missingFromUdev.length,
    pinnedUpstreams: pinsRaw.sources.length,
    tiers,
    families: Object.fromEntries([...byFamily.entries()].sort((a, b) => b[1] - a[1])),
  };

  if (asJson) {
    console.log(
      JSON.stringify({ summary, sharedIds, udevDrift, missingFromUdev, upstream }, null, 2),
    );
  } else {
    console.log('OpenKey Upstream & Hardware Honesty Audit');
    console.log('=========================================');
    console.log(
      `Protocol adapters             : ${summary.webhidAdapters} WebHID + ${summary.serialAdapters} USB serial = ${summary.totalProtocols} total`,
    );
    console.log(
      `Device catalog                : ${summary.catalogEntries} entries (${summary.uniqueCatalogIds} unique VID:PIDs)`,
    );
    console.log(`Model guide entries           : ${summary.modelGuideEntries}`);
    console.log(
      `Linux udev VID:PIDs           : ${summary.udevRuleIds} (drift: ${summary.udevDriftCount})`,
    );
    console.log(`Pinned upstream repositories  : ${summary.pinnedUpstreams}`);
    console.log('\nHonest Verification Tier Breakdown:');
    console.log(
      `  - Physically verified       : ${tiers.physicallyVerifiedCatalog} catalog entries`,
    );
    console.log(
      `  - Community-documented      : ${tiers.communityDocumentedCatalog} catalog entries`,
    );
    console.log(
      `  - Protocol-validated        : ${tiers.protocolValidatedAdapters} adapters (conformance + wire fixtures)`,
    );
    console.log(`  - Experimental              : ${tiers.experimentalCatalog} catalog entries`);
    console.log(
      `  - Detection-only / research : ${tiers.detectionOnlyOrResearchCatalog} catalog entries`,
    );
    console.log(`  - Registry-only (VIA index) : ${tiers.registryOnlyViaBoards} keyboards`);
    if (upstream) {
      console.log('\nUpstream Repository Discovery (--check-upstream):');
      for (const u of upstream) {
        console.log(
          `  - ${u.repo.padEnd(32)} ${u.status.padEnd(17)} pinned=${u.pinnedRef} latest=${u.latestSha ?? 'n/a'}`,
        );
      }
    }
  }

  if (udevDrift.length > 0) {
    console.error(
      '\nERROR: udev/70-openkey.rules and udev/install-openkey-udev.sh are out of sync!',
    );
    process.exit(1);
  }
}

void main();
