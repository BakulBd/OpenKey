import { describe, expect, it } from 'vitest';
import { CATALOG, OTHER_MAKERS } from '@openkey/devices';
import { MODEL_GUIDE } from '@openkey/devices/guide';
import { VIA_BOARDS } from '@openkey/devices/via-index';
import { BRANDS, brandOf, findKeyboards } from '../../apps/web/src/features/compat/search.js';

const find = (q: string) => findKeyboards(q, MODEL_GUIDE, VIA_BOARDS).map((h) => h.name);

describe('keyboard finder', () => {
  it('puts whole-word name matches before matches inside other words', () => {
    expect(find('k8 he')[0]).toMatch(/^Keychron K8 HE/);
    expect(find('ak820')[0]).toMatch(/AK820/);
  });

  it('ignores spaces and punctuation people leave out or add', () => {
    expect(find('k8he')[0]).toMatch(/K8 HE/);
    expect(find('rk 61')).toContain('Royal Kludge RK61');
    expect(find('AK-820')[0]).toMatch(/AK820/);
  });

  it('finds a keyboard by its USB ID, with or without colon or 0x', () => {
    for (const q of ['0416:C345', '0416c345', '0x0416:0xC345'])
      expect(find(q)).toContain('FL Esports MK870');
  });

  it('finds keyboards of ROYUAN’s app, by brand or by the model code alone', () => {
    expect(find('epomaker rt100')[0]).toBe('Epomaker RT100');
    expect(find('attack shark x68 he')[0]).toMatch(/^Attack Shark X68(PRO )?HE$/);
    expect(find('gk6940g')).toContain('GK6940G');
  });

  it('answers nothing for one letter or an unknown name, and never lists a name twice', () => {
    expect(find('k')).toEqual([]);
    expect(find('no such board')).toEqual([]);
    const names = find('keychron').map((n) => n.toLowerCase().replace(/[^a-z0-9]/g, ''));
    expect(new Set(names).size).toBe(names.length);
  });

  it('lists every catalogue brand once, Royal Kludge under one name', () => {
    expect(BRANDS.filter((b) => /^(RK|Royal Kludge)$/.test(b.brand))).toHaveLength(1);
    expect(BRANDS.reduce((n, b) => n + b.count, 0)).toBe(
      CATALOG.filter((e) => !['Generic', OTHER_MAKERS].includes(brandOf(e))).length,
    );
  });
});
