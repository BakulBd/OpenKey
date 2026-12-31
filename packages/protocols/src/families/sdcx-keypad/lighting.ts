import { ProtocolError, clamp, hsvToRgb } from '@openkey/core';
import type { EffectCatalog, PerKeyRgb, Rgb, RgbConfig } from '@openkey/core';
import { EFFECT_OFF, SDCX_LIGHT_BLOCK_BYTES, SDCX_RGB_BYTES } from './constants.js';

/** Convert 8-bit RGB into HSV (hue 0–360, saturation 0–1, value 0–1). */
export function rgbToHsv({ r, g, b }: Rgb): { h: number; s: number; v: number } {
  const rn = clamp(r, 0, 255) / 255;
  const gn = clamp(g, 0, 255) / 255;
  const bn = clamp(b, 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let h = 0;
  if (delta > 0) {
    if (max === rn) h = 60 * (((gn - bn) / delta) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / delta + 2);
    else h = 60 * ((rn - gn) / delta + 4);
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max };
}

/**
 * Decode the 11-byte SDCX lighting block `[type, reserved, mode, brightness, speed, direction,
 * colorMode, swatchIndex, h, s, v]` into OpenKey's RgbConfig.
 */
export function decodeLightConfig(
  block: Uint8Array,
  maxBrightness: number,
  maxSpeed: number,
): RgbConfig {
  const effect = block[2]!;
  const brightness = clamp(block[3]!, 0, maxBrightness);
  const speed = clamp(block[4]!, 0, maxSpeed);
  const direction = block[5]! ? 'left' : 'right';
  const colorful = block[6]! === 0;
  const hDeg = Math.floor((block[8]! * 360) / 255);
  const s01 = block[9]! / 255;
  const vWire = block[10]! / 255;
  // Firmware couples V with brightness; recover the unscaled colour value when brightness > 0.
  const v01 =
    brightness > 0 && brightness < maxBrightness
      ? Math.min(1, vWire * (maxBrightness / brightness))
      : vWire;
  return {
    effect,
    brightness,
    speed,
    direction,
    colorful,
    color: hsvToRgb(hDeg, s01, v01),
  };
}

/**
 * Build the 11-byte SDCX lighting block from an existing base block, keeping unknown and unused
 * bytes intact. Applies the Off colour=0 quirk and brightness-coupled V scaling from PROTOCOL.md.
 */
export function encodeLightBlock(
  base: Uint8Array,
  config: RgbConfig,
  catalog: EffectCatalog,
): Uint8Array {
  const desc = catalog.effects.find((e) => e.id === config.effect);
  if (!desc) {
    throw new ProtocolError(`Lighting mode ${config.effect} is not offered for this keypad.`);
  }
  const out = new Uint8Array(SDCX_LIGHT_BLOCK_BYTES);
  out.set(base.subarray(0, SDCX_LIGHT_BLOCK_BYTES));
  out[0] = base[0] || 1;

  if (config.effect === EFFECT_OFF) {
    // Mode 0 requires color=0 and brightness=0/v=0 so firmware reliably turns LEDs off.
    out.fill(0, 2);
    return out;
  }

  const use = desc.controls;
  const maxBri = catalog.brightness.max;
  const bri = config.brightness;
  if (use.brightness && (!Number.isInteger(bri) || bri < catalog.brightness.min || bri > maxBri)) {
    throw new ProtocolError('Invalid keypad brightness.');
  }
  if (
    use.speed &&
    (!Number.isInteger(config.speed) ||
      config.speed < catalog.speed.min ||
      config.speed > catalog.speed.max)
  ) {
    throw new ProtocolError('Invalid keypad speed.');
  }
  if (use.color && !config.colorful) checkColor(config.color);
  out[2] = config.effect;
  if (use.brightness) out[3] = bri;
  if (use.speed) out[4] = clamp(config.speed, catalog.speed.min, catalog.speed.max);
  if (use.direction.length) out[5] = config.direction === 'left' ? 1 : 0;

  if (use.color) {
    const single = use.colorful ? !config.colorful : true;
    out[6] = single ? 1 : 0;
    if (single) {
      // Clear preset swatch index so firmware uses the explicit HSV bytes.
      out[7] = 0;
      const hsv = rgbToHsv(config.color);
      out[8] = clamp(Math.round((hsv.h * 255) / 360), 0, 255);
      out[9] = clamp(Math.round(hsv.s * 255), 0, 255);
      out[10] = use.brightness
        ? clamp(Math.floor((hsv.v * 255 * bri) / maxBri), 0, 255)
        : Math.floor(hsv.v * 255);
    }
  }
  return out;
}

/** Compare only the wire fields that the selected effect honours. */
export function lightBlocksMatch(
  written: Uint8Array,
  readback: Uint8Array,
  catalog: EffectCatalog,
): boolean {
  if (readback[2] !== written[2]) return false;
  if (written[2] === EFFECT_OFF) {
    return readback[3] === 0 && readback[6] === 0 && readback[10] === 0;
  }
  const use = catalog.effects.find((e) => e.id === written[2])?.controls;
  if (!use) return false;
  if (use.brightness && readback[3] !== written[3]) return false;
  if (use.speed && readback[4] !== written[4]) return false;
  if (use.direction.length && readback[5] !== written[5]) return false;
  if (use.colorful && readback[6] !== written[6]) return false;
  if (use.color && written[6] === 1) {
    if (readback[6] !== 1) return false;
    if (readback[8] !== written[8] || readback[9] !== written[9] || readback[10] !== written[10]) {
      return false;
    }
  }
  return true;
}

export function decodePerKeyRgb(raw: Uint8Array, ledSlots: readonly number[]): PerKeyRgb {
  const out: PerKeyRgb = {};
  for (const slot of ledSlots) {
    const at = slot * SDCX_RGB_BYTES;
    if (at + SDCX_RGB_BYTES <= raw.length) {
      out[slot] = { r: raw[at]!, g: raw[at + 1]!, b: raw[at + 2]! };
    }
  }
  return out;
}

export function applyPerKeyRgb(
  base: Uint8Array,
  colors: PerKeyRgb,
  validLights: ReadonlySet<number>,
): { next: Uint8Array; changed: number[] } {
  const next = base.slice();
  const changed: number[] = [];
  for (const [key, rgb] of Object.entries(colors)) {
    const slot = Number(key);
    if (!Number.isInteger(slot) || !validLights.has(slot)) {
      throw new ProtocolError(`This keypad has no backlit key at index ${key}.`);
    }
    checkColor(rgb);
    const { r, g, b } = rgb;
    const at = slot * SDCX_RGB_BYTES;
    if (next[at] !== r || next[at + 1] !== g || next[at + 2] !== b) {
      next[at] = r;
      next[at + 1] = g;
      next[at + 2] = b;
      changed.push(slot);
    }
  }
  return { next, changed };
}

function checkColor({ r, g, b }: Rgb): void {
  if (![r, g, b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
    throw new ProtocolError('Invalid RGB colour.');
  }
}
