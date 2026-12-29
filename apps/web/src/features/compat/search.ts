import { CATALOG, OTHER_MAKERS, VIA_PROFILES } from '@openkey/devices/catalog';
import type { CatalogEntry, CatalogStatus, ViaProfile } from '@openkey/devices/catalog';
import type { GuideEntry, GuideLevel, ModelRevision } from '@openkey/devices/guide';
import type { ViaBoard } from '@openkey/devices/via-index';

export const usbId = (e: { vendorId: number; productId: number }): string =>
  [e.vendorId, e.productId].map((n) => n.toString(16).padStart(4, '0').toUpperCase()).join(':');

const squash = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');

/** Every word must occur, with or without the punctuation people leave out: "k8he", "ak-820". */
export function searcher(query: string): (text: string) => boolean {
  const words = query
    .trim()
    .toLowerCase()
    .replace(/\b0x(?=[a-f0-9]{4})/g, '')
    .split(/\s+/)
    .filter(Boolean);
  return (text) => {
    const full = text.toLowerCase();
    const tight = squash(full);
    return words.every((w) => full.includes(w) || (!!squash(w) && tight.includes(squash(w))));
  };
}

/** 0: the name has every word ("k8 he" → K8 HE); 1: only inside other words (AK820); 2: elsewhere. */
function rank(name: string, query: string): number {
  const words = query.trim().toLowerCase().split(/\s+/);
  const parts = name.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  if (words.every((w) => parts.some((p) => p.startsWith(squash(w))))) return 0;
  return searcher(query)(name) ? 1 : 2;
}

export const guideText = (e: GuideEntry): string =>
  [e.brand, e.model, ...(e.revisions ?? []).map(revisionText)].join(' ');
const revisionText = (r: ModelRevision): string => [r.name, r.chip, ...r.ids].join(' ');
/** The revisions a search is about, or all of them where it is about the model. */
export function revisionsFor(e: GuideEntry, match: (text: string) => boolean): ModelRevision[] {
  const all = e.revisions ?? [];
  const hits = e.brand === OTHER_MAKERS ? all.filter((r) => match(revisionText(r))) : [];
  return hits.length ? hits : all;
}
export const profileText = (p: ViaProfile): string => `${p.name} ${p.id}`;
/** The catalogue files Royal Kludge boards under both of its names. */
export const brandOf = (e: CatalogEntry): string => (e.brand === 'RK' ? 'Royal Kludge' : e.brand);
export const catalogText = (e: CatalogEntry): string =>
  `${brandOf(e)} ${e.brand} ${e.model} ${e.family} ${e.mcu} ${usbId(e)}`;
export const viaText = (b: ViaBoard): string => `${b.vendor} ${b.name} ${b.id}`;

export type FinderState = GuideLevel | CatalogStatus;
export interface FinderHit {
  name: string;
  detail: string;
  state: FinderState;
  /** `level`: guide wording; `status`: catalogue wording. */
  kind: 'level' | 'status';
}

/** Best name match first; then the model guide, built-in boards, USB identities, VIA's catalogue. */
export function findKeyboards(
  query: string,
  guide: readonly GuideEntry[],
  via: readonly ViaBoard[],
): FinderHit[] {
  if (squash(query).length < 2) return [];
  const match = searcher(query);
  const hits = new Map<string, FinderHit>();
  const add = (h: FinderHit) => {
    const key = squash(h.name.toLowerCase());
    if (!hits.has(key)) hits.set(key, h);
  };
  for (const e of guide)
    if (e.brand === OTHER_MAKERS)
      // Sold under many names: the model code is all there is to go by.
      for (const r of (e.revisions ?? []).filter((r) => match(r.name)))
        add({ name: r.name.split(', ')[0]!, detail: e.note, state: e.level, kind: 'level' });
    else if (match(guideText(e)))
      add({ name: `${e.brand} ${e.model}`, detail: e.note, state: e.level, kind: 'level' });
  for (const p of VIA_PROFILES)
    if (match(profileText(p))) add({ name: p.name, detail: p.id, state: 'via', kind: 'level' });
  for (const e of CATALOG)
    if (match(catalogText(e)))
      add({ name: `${e.brand} ${e.model}`, detail: usbId(e), state: e.status, kind: 'status' });
  for (const b of via)
    if (match(viaText(b))) add({ name: b.name, detail: b.id, state: 'via', kind: 'level' });
  return [...hits.values()]
    .map((h) => ({ h, r: rank(h.name, query) }))
    .sort((a, b) => a.r - b.r)
    .map(({ h }) => h);
}

/** Brands with catalogue entries, most entries first. */
export const BRANDS: readonly { brand: string; count: number }[] = [
  ...CATALOG.reduce(
    (m, e) => m.set(brandOf(e), (m.get(brandOf(e)) ?? 0) + 1),
    new Map<string, number>(),
  ),
]
  .map(([brand, count]) => ({ brand, count }))
  .filter((b) => b.brand !== 'Generic' && b.brand !== OTHER_MAKERS)
  .sort((a, b) => b.count - a.count || a.brand.localeCompare(b.brand));
