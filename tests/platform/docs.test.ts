import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG, MODEL_GUIDE } from '@openkey/devices';
import { createDefaultRegistry, SERIAL_PROTOCOLS } from '@openkey/protocols';
import { VIA_BOARDS } from '@openkey/devices/via-index';
import {
  modelGuideMarkdown,
  researchInventoryMarkdown,
  viaProfilesMarkdown,
} from '../../tools/guide-docs/src/render.js';
import {
  KNOWN_IDS,
  PROTOCOL_FAMILIES,
  missingFromReadme,
  readmeMarkdown,
} from '../../tools/guide-docs/src/readme.js';
import { ROOT } from '../helpers.js';

/** Prettier pads table cells and dashes; compare the content only. */
const normal = (md: string) =>
  md
    .split('\n')
    .map((l) =>
      l.startsWith('|')
        ? l
            .split(/(?<!\\)\|/)
            .map((c) => c.trim().replace(/^(:?)-+(:?)$/, '$1---$2'))
            .join('|')
        : l,
    )
    .join('\n')
    .trim();

describe('generated documents', () => {
  for (const [file, render] of [
    ['docs/MODEL_GUIDE.md', modelGuideMarkdown],
    ['docs/RESEARCH_INVENTORY.md', researchInventoryMarkdown],
    ['docs/protocol/via-profiles.md', viaProfilesMarkdown],
    ['README.md', readmeMarkdown],
  ] as const)
    it(`${file} matches the device data (run pnpm docs:guide)`, () => {
      const current = readFileSync(path.join(ROOT, file), 'utf8');
      expect(normal(current)).toBe(normal(render(current)));
    });
});

describe('public claims', () => {
  it('the README names every brand OpenKey configures', () => {
    expect(missingFromReadme()).toEqual([]);
  });

  // The link previews count their numbers themselves (tools/og-gen).
  for (const file of ['apps/web/index.html'])
    it(`${file} states the current numbers`, () => {
      const text = readFileSync(path.join(ROOT, file), 'utf8').replace(/\s+/g, ' ');
      const families = [...text.matchAll(/(\d+) protocol families/gi)].map((m) => Number(m[1]));
      const ids = [...text.matchAll(/([\d,]+)\+/g)]
        .map((m) => Number(m[1]!.replace(/,/g, '')))
        .filter((n) => n > 1000);
      expect(families.length).toBeGreaterThan(0);
      expect(new Set(families)).toEqual(new Set([PROTOCOL_FAMILIES]));
      expect(new Set(ids)).toEqual(new Set([Math.floor(KNOWN_IDS / 100) * 100]));
    });
});

describe('adapter names', () => {
  const registry = createDefaultRegistry();
  const known = new Set(
    [...registry.list(), ...registry.planned(), ...SERIAL_PROTOCOLS].map((p) => p.id),
  );

  it('the catalogue and the model guide only name adapters that exist', () => {
    const named = [
      ...CATALOG.filter((e) => e.status === 'community' || e.status === 'verified').flatMap((e) =>
        e.family.split(' or '),
      ),
      ...MODEL_GUIDE.flatMap((g) => [
        ...g.adapters,
        ...(g.revisions ?? []).flatMap((r) => r.adapter ?? []),
      ]),
    ];
    expect([...new Set(named)].filter((id) => !known.has(id))).toEqual([]);
  });
});

describe('research sources and the VIA index', () => {
  it('cites repositories as owner/name with a licence field', () => {
    for (const e of MODEL_GUIDE)
      for (const s of e.sources ?? []) {
        expect(s.repo, `${e.brand} ${e.model}`).toMatch(/^[\w.-]+\/[\w.-]+$/);
        expect(s.license === null || /^[\w.-]+$/.test(s.license)).toBe(true);
      }
  });

  it('indexes about two thousand VIA boards with unique, well-formed identities', () => {
    expect(VIA_BOARDS.length).toBeGreaterThan(1500);
    for (const b of VIA_BOARDS) expect(b.id).toMatch(/^[0-9A-F]{4}:[0-9A-F]{4}$/);
    expect(new Set(VIA_BOARDS.map((b) => b.id)).size).toBe(VIA_BOARDS.length);
  });
});
