import { describe, expect, it } from 'vitest';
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
});
