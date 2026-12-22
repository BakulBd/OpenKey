import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryStateStore } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, fnaticStreak } from '@openkey/protocols';

const {
  FNATIC_MODELS,
  FNATIC_STREAK_PROTOCOL_ID,
  FnaticCmd,
  FnaticEffectId,
  FnaticStreakSimulator,
  fnaticFrames,
  fnaticStreakProtocol,
} = fnaticStreak;

afterEach(() => vi.useRealTimers());

describe('Fnatic Streak protocol (0x2F0E)', () => {
  it('lists all 3 Fnatic Streak models and frames payloads in 57-byte chunks', () => {
    expect(FNATIC_MODELS).toHaveLength(3);
    const frames = fnaticFrames([0x0f, 0x03], new Uint8Array(120));
    expect(frames).toHaveLength(3);
    expect(frames[0]![0]).toBe(0x0f);
    expect(frames[0]![1]).toBe(122);
    expect(frames[1]![4]).toBe(57);
  });

  it('connects miniSTREAK, writes saved hardware Wave effect, streams direct per-key RGB, and restores profile on disconnect', async () => {
    const sim = new FnaticStreakSimulator();
    expect(fnaticStreakProtocol.probePlan.autoConsent(sim.device.group()).auto).toBe(true);
    const res = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
    });
    expect(res.detection.selected?.protocolId).toBe(FNATIC_STREAK_PROTOCOL_ID);
    const driver = res.driver as fnaticStreak.FnaticStreakDriver;
    expect((await driver.getDeviceInfo()).model).toBe('Fnatic miniSTREAK');

    await driver.setRgbConfig({
      effect: FnaticEffectId.WAVE,
      brightness: 100,
      speed: 6,
      colorful: true,
      direction: 'left',
      color: { r: 255, g: 120, b: 0 },
    });
    expect(sim.packets.some((p) => p[0] === FnaticCmd.SET_EFFECT)).toBe(true);
    expect(sim.packets.some((p) => p[0] === FnaticCmd.SAVE)).toBe(true);
    expect(sim.packets.some((p) => p[0] === FnaticCmd.REFRESH_PROFILE)).toBe(true);

    sim.packets.length = 0;
    await driver.setPerKeyRgb({ 0: { r: 255, g: 80, b: 0 } });
    expect(sim.packets.some((p) => p[0] === FnaticCmd.DIRECT_RGB)).toBe(true);

    sim.packets.length = 0;
    await driver.disconnect();
    expect(sim.packets.some((p) => p[0] === FnaticCmd.REFRESH_PROFILE)).toBe(true);
  });

  it('keeps direct colours alive until an effect is saved or the keyboard disconnects', async () => {
    vi.useFakeTimers();
    const sim = new FnaticStreakSimulator();
    const { driver } = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
    });
    const kb = driver as fnaticStreak.FnaticStreakDriver;
    const alive = () => sim.packets.filter((p) => p[0] === FnaticCmd.KEEPALIVE).length;
    await vi.advanceTimersByTimeAsync(2000);
    expect(alive()).toBe(0);

    await kb.setPerKeyRgb({ 0: { r: 255, g: 80, b: 0 } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(alive()).toBe(3);

    const rgb = await kb.getRgbConfig();
    await kb.setRgbConfig({ ...rgb, effect: FnaticEffectId.WAVE });
    await vi.advanceTimersByTimeAsync(2000);
    expect(alive()).toBe(3);

    await kb.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } });
    await kb.disconnect();
    await vi.advanceTimersByTimeAsync(2000);
    expect(alive()).toBe(3);
    expect(sim.packets.at(-1)![0]).toBe(FnaticCmd.REFRESH_PROFILE);
  });

  it('sends nothing after giving the lighting back, also when a change was waiting', async () => {
    const sim = new FnaticStreakSimulator();
    const { driver } = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
    });
    const kb = driver as fnaticStreak.FnaticStreakDriver;
    await kb.setPerKeyRgb({ 0: { r: 255, g: 80, b: 0 } });
    const closing = kb.disconnect();
    await expect(kb.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } })).rejects.toThrow('Not connected');
    await closing;
    expect(sim.packets.at(-1)![0]).toBe(FnaticCmd.REFRESH_PROFILE);
  });

  it('keeps one connection when connecting twice at once, and none after a disconnect', async () => {
    const sim = new FnaticStreakSimulator();
    const group = sim.device.group();
    let open = 0;
    const kb = new fnaticStreak.FnaticStreakDriver(
      group,
      group.interfaces[0]!,
      fnaticStreak.FNATIC_MODELS[0]!,
      {
        store: new MemoryStateStore(),
        open: async (i) => {
          const inner = await group.openInterface(i);
          open++;
          const t = Object.create(inner) as typeof inner;
          t.close = () => (open--, inner.close());
          return t;
        },
      },
    );
    await Promise.all([kb.connect(), kb.connect()]);
    expect(open).toBe(1);
    await Promise.all([kb.connect(), kb.disconnect()]);
    expect(open).toBe(0);
  });
});
