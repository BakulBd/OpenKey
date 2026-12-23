import { beforeAll, describe, expect, it } from 'vitest';
import { MemoryStateStore } from '@openkey/core';
import { CATALOG, MAKER_APP, lookupCatalog } from '@openkey/devices';
import { connectKeyboard, createDefaultRegistry, sonixAa55 } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

/** AULA, Epomaker, LEOBOG and about 40 other makers ship one app; its boards speak `sonix-aa55`. */
let boards: sonixAa55.WebBoard[];
beforeAll(async () => {
  boards = (await sonixAa55.allWebBoards()).filter((b) => b.maker);
});
const tag = (b: sonixAa55.WebBoard) =>
  `${b.vendorId.toString(16)}:${b.productId.toString(16)} ${b.name} ${b.relays?.join('-') ?? ''}`;

async function open(
  vendorId: number,
  productId: number,
  productName: string,
  opts: sonixAa55.SonixAa55SimOptions = {},
) {
  const sim = new sonixAa55.SonixAa55Simulator(
    { vendorId, productId, productName },
    undefined,
    opts,
  );
  const kb = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    sleep: noSleep,
  });
  return { sim, detection: kb.detection, driver: kb.driver as sonixAa55.SonixAa55Driver };
}

describe('boards from the makers’ shared app', () => {
  it('are all there, over the cable and through their receivers', () => {
    expect(boards.filter((b) => !b.wireless).length).toBeGreaterThanOrEqual(400);
    expect(boards.filter((b) => b.wireless).length).toBeGreaterThanOrEqual(180);
  });

  it('are drawn without overlapping keys, each key with its own number', () => {
    const seen = new Set<unknown>();
    for (const b of boards) {
      if (seen.has(b.maker!.keys) && !b.wheel) continue;
      seen.add(b.maker!.keys);
      const { keys } = sonixAa55.webLayout(b);
      expect(keys.length, tag(b)).toBeGreaterThan(15);
      expect(new Set(keys.map((k) => k.id)).size, tag(b)).toBe(keys.length);
      const slots = keys.map((k) => k.slot).filter((s) => s >= 0);
      expect(new Set(slots).size, `${tag(b)} numbers`).toBe(slots.length);
      expect(Math.max(...slots), tag(b)).toBeLessThan(128);
      const overlaps = keys.flatMap((a, i) =>
        keys
          .slice(i + 1)
          .filter(
            (c) =>
              a.x < c.x + c.w - 0.01 &&
              c.x < a.x + a.w - 0.01 &&
              a.y < c.y + c.h - 0.01 &&
              c.y < a.y + a.h - 0.01,
          )
          .map((c) => `${a.label} / ${c.label}`),
      );
      expect(overlaps, tag(b)).toEqual([]);
    }
  });

  it('have one id per board, a readable name and settings the keyboard can hold', () => {
    const ids = new Set(boards.map((b) => sonixAa55.boardId(b)));
    expect(ids.size).toBe(boards.length);
    for (const b of boards) {
      expect(sonixAa55.boardName(b), tag(b)).not.toMatch(/undefined|dongle|^ |^$/i);
      const cat = sonixAa55.aa55Effects(b);
      expect(new Set(cat.effects.map((e) => e.id)).size, tag(b)).toBe(cat.effects.length);
      expect(cat.brightness.min, tag(b)).toBeLessThan(cat.brightness.max);
      if (b.advanced?.includes('DKS')) expect(b.travel?.[1], tag(b)).toBeGreaterThanOrEqual(3);
    }
  });

  it('are found by their exact name only: many makers share these USB numbers', () => {
    const { webIdentity } = sonixAa55;
    expect(webIdentity(0x0c45, 0x800a, 'AULA F99 MAX')).toMatchObject({ wireless: false });
    expect(webIdentity(0x0c45, 0x800a, 'Something else')).toBeUndefined();
    expect(webIdentity(0x05ac, 0x024f, 'Apple Keyboard')).toBeUndefined();
  });

  it('are in the catalogue under their maker, unless an older keyboard has the same name', () => {
    const of = (vendorId: number, productId: number, productName: string) =>
      lookupCatalog({ vendorId, productId, productName });
    expect(of(0x0c45, 0x800a, 'AULA F99 MAX')).toMatchObject({
      brand: 'AULA',
      family: 'sonix-aa55',
      status: 'community',
    });
    expect(of(0x0c45, 0x8009, 'AK820 MAX')).toMatchObject({
      family: 'sonix-feature',
      status: 'verified',
    });
    const rows = CATALOG.filter((e) => e.family === 'sonix-aa55').length;
    expect(rows).toBeGreaterThan(MAKER_APP.length - 5);
    expect(MAKER_APP.every((r) => r.models.every((m) => m.trim()))).toBe(true);
  });
});

describe('a board of the makers’ app, connected', () => {
  it('AULA F99 MAX: keys, knob, lights, macros and screen come from its own entry', async () => {
    const { driver, detection } = await open(0x0c45, 0x800a, 'AULA F99 MAX');
    expect(detection.selected).toMatchObject({ protocolId: 'sonix-aa55' });
    expect(await driver.getDeviceInfo()).toMatchObject({ model: 'AULA F99 MAX' });
    const caps = driver.getCapabilities();
    for (const f of ['keymap', 'rgb', 'perKeyRgb', 'macros'] as const)
      expect(caps[f].write, f).toBe(true);
    const f1 = driver.getLayout().keys.find((k) => k.label === 'F1')!;
    await driver.setKeymap({
      layer: 'base',
      slots: { [f1.slot]: { kind: 'keyboard', usage: 0x04, modifiers: 0 } },
      provenance: 'mirror',
    });
    expect((await driver.getKeymap()).slots[f1.slot]).toEqual({
      kind: 'keyboard',
      usage: 0x04,
      modifiers: 0,
    });
  });

  it('a magnetic board gets actuation, Rapid Trigger, key pairs and dynamic keystrokes', async () => {
    const he = boards.find((b) => b.name === 'MINI 60 HE PRO' && b.productId === 0x80b2)!;
    const { driver } = await open(he.vendorId, he.productId, he.name, {
      hallEffect: true,
      rtPrecision: 1,
    });
    const caps = driver.getCapabilities();
    expect([caps.actuation.write, caps.rapidTrigger.write]).toEqual([true, true]);
    expect(driver.socdPairs).toBe(true);
    expect(driver.dynamicKeyMm).toBe(he.travel![1]);
    expect(driver.getKeyActionKinds()).toContain('dynamic');
  });

  it('a receiver shows the keyboard behind it, and nothing for a keyboard it does not know', async () => {
    const rx = boards.find((b) => b.wireless && b.relays && b.maker!.title.includes('F99 MAX'))!;
    const known = await open(rx.vendorId, rx.productId, rx.name, {
      relays: rx.relays!,
      reportSize: 32,
    });
    expect((await known.driver.getDeviceInfo()).model).toBe('AULA F99 MAX (2.4 GHz receiver)');
    expect(known.driver.getCapabilities().keymap.write).toBe(true);
    const other = await open(rx.vendorId, rx.productId, rx.name, {
      relays: [250, 250],
      reportSize: 32,
    }).catch(() => null);
    expect(other?.driver.getCapabilities().keymap.write ?? false).toBe(false);
  });

  it('sends nothing by itself to a keyboard whose name an older firmware also uses', async () => {
    for (const [vendorId, productId, productName] of [
      [0x0c45, 0x8009, 'AK820 MAX'],
      [0x0c45, 0x8006, 'AJAZZ KEYBOARD'],
      [0x05ac, 0x024f, 'Epomaker TH108'],
    ] as const) {
      const sim = new sonixAa55.SonixAa55Simulator({ vendorId, productId, productName });
      const found = await createDefaultRegistry().detect(sim.device.group(), {
        level: 'handshake',
      });
      const c = found.candidates.find((x) => x.protocol.id === 'sonix-aa55');
      expect(c?.consent, productName).toMatchObject({ required: true, granted: false });
    }
  });
});
