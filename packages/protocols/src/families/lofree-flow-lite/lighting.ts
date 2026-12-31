import { ProtocolError } from '@openkey/core';
import type { EffectCatalog, RgbConfig } from '@openkey/core';
import { MODES, checkByte, header, record } from './constants.js';
import type { FlowLiteSession } from './session.js';

// Off is an editor choice. The keyboard retains its last mode.
const off = 255;
export function catalog(): EffectCatalog {
  const choices = new Map(MODES).set(off, 'Off');
  return {
    offEffect: off,
    brightness: { min: 0, max: 4 },
    speed: { min: 0, max: 4 },
    effects: Array.from(choices, ([id, name]) => ({
      id,
      name,
      controls: {
        color: false,
        colorful: false,
        direction: [],
        brightness: id !== off && id !== 2,
        speed: id !== off && id !== 2 && id !== 0,
      },
    })),
  };
}

const level = (n: number) => Number.isInteger(n) && n >= 0 && n <= 4;

export async function lights(s: FlowLiteSession, change?: RgbConfig): Promise<RgbConfig> {
  const state = await s.read(8496, 4);
  const current = state[0]!;
  if (
    !MODES.has(current) ||
    state[2]! > 1 ||
    checkByte(state.slice(0, 2)) ||
    checkByte(state.slice(2))
  )
    throw new ProtocolError('Unrecognised lighting state.');
  const effect = change?.effect ?? (state[2] ? current : off);
  const mode = effect === off ? current : effect;
  const use = catalog().effects.find((e) => e.id === effect)?.controls;
  if (!use) throw new ProtocolError('Unknown effect.');
  const at = header(mode);
  const b = await s.read(at, 4);
  if (checkByte(b) || !level(b[1]!) || !level(b[2]!))
    throw new ProtocolError('Invalid light levels.');
  const speed = change && use.speed ? change.speed : b[1]!;
  const brightness = change && use.brightness ? change.brightness : b[2]!;
  if (!level(speed) || !level(brightness)) throw new ProtocolError('Use levels 0–4.');
  if (change) {
    const enabled = Number(effect !== off);
    const select = current !== mode || enabled !== state[2];
    // v1.66 needs the header even when the new mode already has these levels.
    if ((select && enabled) || speed !== b[1] || brightness !== b[2])
      await s.save(at, record(b[0]!, speed, brightness));
    if (select) await s.save(8496, Uint8Array.of(...record(mode), ...record(enabled)));
  }
  return {
    effect,
    speed,
    brightness,
    color: { r: 255, g: 255, b: 255 },
    colorful: false,
    direction: 'left',
  };
}
