import { describe, expect, it } from 'vitest';
import {
  ProtocolError,
  ReadbackMismatchError,
  SafetyBlockedError,
  TimeoutError,
} from '@openkey/core';
import {
  Focus,
  KaleidoscopeDriver,
  KaleidoscopeSimulator,
  boards,
  bootloaders,
  decodeKey,
  encodeKey,
  resolveBoard,
} from '../../packages/protocols/src/families/kaleidoscope/index.js';

const model = { vendorId: 0x1209, productId: 0x2301 };
const sleep = async () => undefined;

describe('Focus key codes', () => {
  it.each([0, 2])('preserves every uint16 with custom layer offset %i', (offset) => {
    for (let code = 0; code <= 65535; code++) {
      const back = encodeKey(decodeKey(code, offset), offset, code);
      if (back !== code) throw new Error('Failed to round-trip ' + code);
    }
  });

  it('maps HID modifiers, consumer types and reserved keys', () => {
    expect(decodeKey(0x0404)).toEqual({ kind: 'keyboard', usage: 4, modifiers: 64 });
    for (const modifiers of [16, 32, 128])
      expect(() => encodeKey({ kind: 'keyboard', usage: 4, modifiers })).toThrow(ProtocolError);
    expect(decodeKey(0x4ce2)).toEqual({ kind: 'consumer', usage: 0xe2 });
    expect(encodeKey({ kind: 'consumer', usage: 0xe2 })).toBe(0x48e2);
    for (const code of [0x4421, 0x4422, 0x444b, 0x444c, 0x4454, 0x8001, 0xc801])
      expect(decodeKey(code)).toEqual({ kind: 'raw', bytes: [code >> 8, code & 255] });
  });
});

describe('Focus serial session', () => {
  it('blocks unsafe commands and arguments before writing', async () => {
    const sim = new KaleidoscopeSimulator();
    const focus = new Focus(sim.channel());
    for (const name of ['device.reset', 'eeprom.contents', 'hardware.flash_left_side'])
      await expect(focus.command(name)).rejects.toThrow(SafetyBlockedError);
    await expect(focus.command('version', [0])).rejects.toThrow(SafetyBlockedError);
    for (const arg of ['1\ndevice.reset', '1\n', '1.2', '0x10', '-1', '65536'])
      await expect(focus.command('keymap.custom', [arg])).rejects.toThrow(SafetyBlockedError);
    expect(sim.writes).toEqual([]);
  });

  it('rejects queued and later commands after an unterminated reply', async () => {
    const sim = new KaleidoscopeSimulator();
    const channel = sim.channel();
    let late: ((bytes: Uint8Array) => void) | undefined;
    channel.onData = (cb) => {
      late = cb;
      cb(new TextEncoder().encode('keymap.custom\r\n.'));
      return () => undefined;
    };
    const focus = new Focus(channel, { timeoutMs: 10 });
    await Promise.all([
      expect(focus.command('help')).rejects.toThrow(TimeoutError),
      expect(focus.command('version')).rejects.toThrow(/Reconnect/),
    ]);
    late?.(new TextEncoder().encode('\r\n'));
    await expect(focus.command('help')).rejects.toThrow(/Reconnect/);
    expect(sim.commands).toEqual(['help']);
  });
});

describe('Kaleidoscope driver', () => {
  it.each([
    [0x3496, 0x0006, 64],
    [0x35ef, 0x0010, 80],
  ])('opens the demo keyboard %i:%i with two usable layers', async (vendorId, productId, size) => {
    const sim = KaleidoscopeSimulator.demo({ vendorId, productId });
    expect(sim.custom).toHaveLength(size * 2);
    expect(sim.custom.every((c) => Number.isInteger(c))).toBe(true);
    const d = new KaleidoscopeDriver(sim.channel(), { vendorId, productId }, { sleep });
    await d.connect();
    const { slots } = await d.getKeymap();
    const typed = d.getLayout().keys.map((k) => slots[k.slot]!);
    const letters = typed.filter((a) => a.kind === 'keyboard' && a.usage >= 4 && a.usage <= 29);
    expect(letters).toHaveLength(26);
    expect(typed).toContainEqual({ kind: 'layer', layer: 1, mode: 'momentary' });
  });

  it('refuses firmware that does not say how it numbers layers', async () => {
    const sim = new KaleidoscopeSimulator({ help: ['version', 'keymap.custom'] });
    await expect(new KaleidoscopeDriver(sim.channel(), model, { sleep }).connect()).rejects.toThrow(
      /keymap\.onlyCustom/,
    );
    expect(sim.commands).toEqual(['help', 'version']);
  });

  it('times out when the port stops accepting a long write, and keeps answering the UI', async () => {
    const sim = new KaleidoscopeSimulator();
    const channel = sim.channel();
    const write = channel.write.bind(channel);
    let stall = false;
    channel.write = (b) => (stall ? new Promise<void>(() => undefined) : write(b));
    const d = new KaleidoscopeDriver(channel, model, { sleep, timeoutMs: 20 });
    await d.connect();
    const before = sim.custom.slice();
    const state = await d.getKeymap();
    // The read before the write still goes through; the long write then stalls on its first chunk.
    channel.write = async (b) => {
      stall = b.length === 200;
      if (stall) return new Promise<void>(() => undefined);
      return write(b);
    };
    await expect(
      d.setKeymap({ ...state, slots: { 0: { kind: 'keyboard', usage: 5, modifiers: 0 } } }),
    ).rejects.toThrow(TimeoutError);
    expect(sim.custom).toEqual(before);
    expect(d.getLayout().keys.length).toBeGreaterThan(60);
    expect(d.getLayerIds()).toEqual(['base', 'fn']);
  });

  it('rejects bootloaders before sending help and stops at unrecognised help', async () => {
    const sim = new KaleidoscopeSimulator({ help: ['version', 'keymap.custom.extra'] });
    for (const [vendorId, productId] of bootloaders) {
      const driver = new KaleidoscopeDriver(sim.channel(), { vendorId, productId });
      await expect(driver.connect()).rejects.toThrow(/bootloader/);
    }
    expect(sim.writes).toEqual([]);
    await expect(new KaleidoscopeDriver(sim.channel(), model).connect()).rejects.toThrow(
      ProtocolError,
    );
    expect(sim.commands).toEqual(['help']);
  });

  it('resolves all layouts and identifies an assumed ANSI layout', () => {
    const ids = new Set<string>();
    for (const [vendorId, productId] of boards) {
      for (const answer of ['layout ISO', 'ANSI', '']) {
        const { layout, keysPerLayer } = resolveBoard({ vendorId, productId }, answer);
        ids.add(layout.id);
        expect(layout.keys.every((k) => k.slot >= 0 && k.slot < keysPerLayer)).toBe(true);
        if (!answer && layout.id.includes('raise')) expect(layout.source).toContain('assumed ANSI');
      }
    }
    expect(ids.size).toBe(7);
  });

  it('accepts LF replies and preserves UTF-8 split across individual bytes', async () => {
    const sim = new KaleidoscopeSimulator({
      chunkSize: 1,
      lineEnding: '\n',
      version: '1.99.0 – édition',
    });
    const driver = new KaleidoscopeDriver(sim.channel(), model, { sleep });
    await driver.connect();
    expect((await driver.getDeviceInfo()).firmware.version).toBe('1.99.0 – édition');
    expect(driver.getLayerIds()).toEqual(['base', 'fn']);
  });

  it('reads bytewise replies and translates past two default layers', async () => {
    const sim = new KaleidoscopeSimulator({ onlyCustom: 0, chunkSize: 1 });
    sim.custom.splice(0, 3, 0x4401, 0x4402, 0x442d);
    const d = new KaleidoscopeDriver(sim.channel(), model, { sleep });
    await d.connect();
    expect((await d.getDeviceInfo()).firmware.version).toBe('1.99.0');
    expect(d.getLayerIds()).toEqual(['base', 'fn']);
    const { slots } = await d.getKeymap();
    expect(slots[0]).toEqual({ kind: 'raw', bytes: [68, 1] });
    expect(slots[1]).toEqual({ kind: 'layer', layer: 0, mode: 'toggle' });
    expect(slots[2]).toEqual({ kind: 'layer', layer: 1, mode: 'momentary' });
    expect(slots[3]).toMatchObject({ kind: 'special', label: 'Transparent' });
    await d.setFnLayer({
      layer: 'fn',
      provenance: 'device',
      slots: { 0: { kind: 'layer', layer: 0, mode: 'momentary' } },
    });
    expect(sim.custom[64]).toBe(0x442c);
  });

  it('refreshes, writes once in paced chunks and verifies the full map', async () => {
    const sim = new KaleidoscopeSimulator();
    const pauses: number[] = [];
    const d = new KaleidoscopeDriver(sim.channel(), model, {
      sleep: async (ms) => {
        pauses.push(ms);
      },
    });
    await d.connect();
    sim.commands.length = sim.writes.length = 0;
    sim.custom[70] = 0x8123;
    sim.custom[1] = 0x4ce2;
    const expected = sim.custom.slice();
    expected[0] = 0x0804;
    const change = {
      layer: 'base',
      provenance: 'device',
      slots: {
        0: { kind: 'keyboard', usage: 4, modifiers: 2 },
        1: { kind: 'consumer', usage: 0xe2 },
        2: { kind: 'default' },
      },
    } as const;
    await d.setKeymap(change);
    expect(sim.custom).toEqual(expected);
    expect(sim.commands).toEqual([
      'keymap.custom',
      'keymap.custom ' + expected.join(' '),
      'keymap.custom',
    ]);
    expect(Math.max(...sim.writes)).toBe(200);
    expect(pauses).toEqual(Array(sim.writes.length - 3).fill(5));
    await d.setKeymap(change);
    expect(sim.commands.slice(3)).toEqual(['keymap.custom']);
  });

  it('detects corruption on an untouched layer', async () => {
    const sim = new KaleidoscopeSimulator({ corruptSlot: 90 });
    const d = new KaleidoscopeDriver(sim.channel(), model, { sleep });
    await d.connect();
    await expect(
      d.setKeymap({ layer: 'base', provenance: 'device', slots: { 0: { kind: 'disabled' } } }),
    ).rejects.toThrow(ReadbackMismatchError);
  });

  it('refuses holes and invalid fresh keymaps without writing', async () => {
    const sim = new KaleidoscopeSimulator({ keysPerLayer: 80, layout: 'ISO' });
    const d = new KaleidoscopeDriver(sim.channel(), { vendorId: 0x1209, productId: 0x2201 });
    await d.connect();
    expect(d.getLayout().id).toBe('dygma-raise-iso');
    const hole = sim.custom.findIndex((_, i) => !d.getLayout().keys.some((k) => k.slot === i));
    expect(hole).toBeLessThan(80);
    const apply = (slot: number) =>
      d.setKeymap({
        layer: 'base',
        provenance: 'device',
        slots: { [slot]: { kind: 'disabled' } },
      });
    await expect(apply(hole)).rejects.toThrow(ProtocolError);
    for (const value of [65536, -1, 1.5]) {
      sim.custom[2] = value;
      await expect(apply(0)).rejects.toThrow(ProtocolError);
    }
    sim.custom = [4];
    await expect(apply(0)).rejects.toThrow(ProtocolError);
    sim.custom = [];
    await expect(d.connect()).rejects.toThrow(ProtocolError);
    expect(sim.commands.some((line) => line.startsWith('keymap.custom '))).toBe(false);
  });
});
