import { describe, expect, it } from 'vitest';
import { sonixAa55 } from '@openkey/protocols';
import data from '../../packages/protocols/src/families/sonix-aa55/web-boards.json' with { type: 'json' };

const file = data as unknown as sonixAa55.WebBoardFile;
const boards: sonixAa55.WebBoard[] = file.boards.map((b) => ({ ...b, rows: file.rows[b.rows]! }));
const tag = (b: sonixAa55.WebBoard) =>
  `${b.productId.toString(16)} ${b.name} ${b.relays?.join('-') ?? ''}`;

describe('boards from AJAZZ’s own web driver', () => {
  it('has every keyboard, over the cable and through its receivers', () => {
    expect(boards.filter((b) => !b.wireless).length).toBeGreaterThanOrEqual(72);
    expect(boards.filter((b) => b.wireless).length).toBeGreaterThanOrEqual(46);
  });

  it('lays out every board without overlapping keys', () => {
    for (const b of boards) {
      const l = sonixAa55.webLayout(b);
      // Two number-pad boards leave Esc out of their key table; it is drawn, and never written. One
      // small board has the ` key in its corner and no Esc at all.
      const usages = b.rows.flat().map(([, usage]) => usage);
      const unlisted = !usages.includes(0x29) && usages[0] === 0x1e;
      const extra = (unlisted ? 1 : 0) + (b.wheel ? 3 : 0);
      expect(l.keys, tag(b)).toHaveLength(b.rows.flat().length + extra);
      expect(l.keys[0], tag(b)).toMatchObject({ x: 0, y: 0 });
      if (unlisted) expect(l.keys[0], tag(b)).toMatchObject({ usage: 0x29, slot: -1, light: null });
      expect(new Set(l.keys.map((k) => k.id)).size, tag(b)).toBe(l.keys.length);
      const overlaps: string[] = [];
      l.keys.forEach((a, i) => {
        for (const c of l.keys.slice(i + 1))
          if (
            a.x < c.x + c.w - 0.01 &&
            c.x < a.x + a.w - 0.01 &&
            a.y < c.y + c.h - 0.01 &&
            c.y < a.y + a.h - 0.01
          )
            overlaps.push(`${a.label} / ${c.label}`);
      });
      expect(overlaps, tag(b)).toEqual([]);
    }
  });

  it('gives every board its own id and a readable name', () => {
    const ids = new Map<string, string>();
    for (const b of boards) {
      const id = sonixAa55.boardId(b);
      const name = sonixAa55.boardName(b);
      expect(name).not.toMatch(/dongle|undefined|KEYBOARD/);
      // Two receiver names can stand for the same keyboard, but one id is never two keyboards.
      expect(ids.get(id) ?? name, id).toBe(name);
      ids.set(id, name);
    }
  });

  it('finds a board by its exact name, or by a USB ID only one keyboard has', () => {
    const { webIdentity, isListed } = sonixAa55;
    expect(webIdentity(0x0c45, 0x8802, 'AK980 PRO')?.name).toBe('AK980 PRO');
    expect(webIdentity(0x0c45, 0x8802, 'Other')).toBeUndefined();
    const only = webIdentity(0x0c45, 0x8043, 'Other');
    expect(only?.name).toBe('AK980 MAX');
    expect(isListed(only, 'Other')).toBe(false);
    // The AK680 boards go by several names, and public tools talk to all of them.
    const ak680 = webIdentity(0x0c45, 0x80c1, 'AK680 V2');
    expect([ak680?.name, isListed(ak680, 'AK680 V2')]).toEqual(['AJAZZ AK680 V2', true]);
    // A receiver is never guessed: its USB identity belongs to the radio chip.
    expect(webIdentity(0x0c45, 0xfef9, 'AULA F87S')).toBeUndefined();
  });

  it('offers effects within what the lighting block can hold', () => {
    for (const b of boards) {
      const cat = sonixAa55.aa55Effects(b);
      expect(new Set(cat.effects.map((e) => e.id)).size, tag(b)).toBe(cat.effects.length);
      expect(cat.brightness.min, tag(b)).toBeLessThan(cat.brightness.max);
      expect(cat.speed.min, tag(b)).toBeLessThan(cat.speed.max);
    }
  });
});
