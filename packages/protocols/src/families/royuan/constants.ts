/**
 * The ROYUAN keyboard protocol (YiChip yc500 / yc3121 / yc3123 and ry5088 "gen2" firmware): Akko,
 * MonsGeek, ABKO, AttackShark, the magnetic AJAZZ AK820 with screen and many more, mostly USB VID
 * 3151. Facts from dniminenn/sharkfin docs/PROTOCOL.md (GPL-3.0; facts only, marked [HW] there) and
 * from ROYUAN's own web driver (iotdriver.qmk.top), which drives all of them.
 *
 * 64-byte feature reports, report ID 0, on vendor collection FFFF:0002 (some boards FFFF:0001).
 * Commands carry a checksum `0xFF - (sum & 0xFF)` over bytes 0..6 at byte 7 ("Bit7"), or over
 * bytes 0..7 at byte 8 for the lighting write ("Bit8"). GET replies echo the opcode in byte 0, but
 * an unknown command returns the *previous* reply, so an echo alone proves nothing.
 */
export const ROYUAN_PROTOCOL_ID = 'royuan';
export const USAGE_PAGE = 0xffff;
export const USAGES = [2, 1] as const;
export const REPORT_BYTES = 64;
export const DELAY_MS = 20;

export const Cmd = {
  /** Identify: reply `[0x8F, id:u32 LE, …]`; gen2 firmware version at bytes 7..8. Same in both families. */
  IDENTIFY: 0x8f,
  /** Revision: yc500 answers `(r[2]<<8)|r[1]`; gen2 answers zeros over the cable. */
  REVISION: 0x80,
  /** Lighting read/write; same opcode and payload in both families. */
  GET_LEDPARAM: 0x87,
  SET_LEDPARAM: 0x07,
  /** Active profile; yc500 0x85, gen2 0x84 (both hardware-observed GETs). */
  GET_PROFILE_YC500: 0x85,
  GET_PROFILE_GEN2: 0x84,
  /** Key-map page reads: yc500 0x89 `[profile, page]`; gen2 0x8A `[profile, FF, page, layer]`. */
  GET_KEYMAP_YC500: 0x89,
  GET_KEYMAP_GEN2: 0x8a,
  /**
   * Fn layers do not belong to a profile. yc500: `[Fn layer, page]`; gen2: `[system, Fn layer, FF,
   * page]` with system 0 Windows, 1 Mac.
   */
  GET_FN: 0x90,
  /** yc500 single-slot writes: `[profile, slot]` and `[Fn layer, slot]`, value at bytes 8..11. */
  SET_KEY_YC500: 0x13,
  SET_FN_KEY_YC500: 0x15,
  /** gen2 Fn layer: `[system, Fn layer, FF, page, 56, last]`, nine packets like the key map. */
  SET_FN_GEN2: 0x10,
  /**
   * gen2 key-map write (RK's own web driver, ROYUAN `SET_KEYMATRIX`): `[profile, FF, page, length,
   * last, layer]`, checksum at byte 7, 56 data bytes from byte 8; a whole layer is 126 × 4 bytes in
   * nine packets, the last flagged.
   */
  SET_KEYMAP_GEN2: 0x0a,
  /** Macros: read `[macro, page]`, four pages of 64; write `[macro, page, 56, last]`. */
  GET_MACRO: 0x8b,
  SET_MACRO_GEN2: 0x0b,
  SET_MACRO_YC500: 0x16,
  /** Per-key picture, 128 × RGB: yc500 `[0, page]`, gen2 `[picture, FF, page]`; six pages of 64. */
  GET_PICTURE: 0x8c,
  /** yc500 `[0, length u16, page]`, gen2 `[picture, FF, page, length, last]`; seven packets of 56. */
  SET_PICTURE: 0x0c,
  /** Four times in seconds, u16 each: lights off on Bluetooth, on 2.4 GHz, sleep on both. */
  GET_SLEEP_YC500: 0x92,
  SET_SLEEP_YC500: 0x12,
  GET_SLEEP_GEN2: 0x91,
  SET_SLEEP_GEN2: 0x11,
  /** Debounce time in ms, at byte 2 on yc500 and byte 1 on gen2. */
  GET_DEBOUNCE_YC500: 0x91,
  SET_DEBOUNCE_YC500: 0x11,
  GET_DEBOUNCE_GEN2: 0x86,
  SET_DEBOUNCE_GEN2: 0x06,
  /**
   * Magnetic switches, one array per parameter: read `[parameter, 1, page]` in pages of 64, write
   * `[parameter, 1, page, last]` in packets of 56 bytes; `last` ends the whole change. gen2 keeps
   * distances as u16 in 0.01 mm, yc500 as one byte in 0.1 mm.
   */
  GET_MAGNETISM: 0xe5,
  SET_MAGNETISM: 0x65,
} as const;

/** Parameters of `0xE5` / `0x65`. KEY_MODE is one byte per key on every board; bit 7 is Rapid Trigger. */
export const MagParam = {
  ACTUATION: 0,
  RELEASE: 1,
  RT_PRESS: 2,
  RT_RELEASE: 3,
  DEADZONE: 6,
  KEY_MODE: 7,
} as const;
/** Data bytes per gen2 key-map write packet (64 − 8 header bytes). */
export const GEN2_WRITE_CHUNK = 56;

/** Never sent: factory reset (yc500 / gen2), flash and display erase, USB and display boot entry. */
export const FORBIDDEN = [0x01, 0x02, 0xac, 0x2c, 0x7f, 0x30] as const;

/**
 * Lighting modes that need no host-side data and exist on most boards (1 static … 19 silent snow).
 * 20–22 and 25 are fed by a program and never offered. Some firmware has no mode range guard: a board
 * the app does not list gets nothing above 19, a listed one only what the app offers for it.
 */
export const MODES: readonly [number, string][] = [
  [1, 'Static'],
  [2, 'Breathing'],
  [3, 'Spectrum'],
  [4, 'Wave'],
  [5, 'Ripple'],
  [6, 'Star dots'],
  [7, 'Flow'],
  [8, 'Key shadow'],
  [9, 'Layers'],
  [10, 'Sine'],
  [11, 'Spring'],
  [12, 'Neon'],
  [14, 'Radiant'],
  [15, 'Loop'],
  [16, 'Colour grid'],
  [17, 'Snowfall'],
  [18, 'Meteor'],
  [19, 'Silent snow'],
];
export const MAX_MODE = 19;
/** Effects only listed boards have. */
export const MORE_MODES: Readonly<Record<number, string>> = {
  13: 'Per-key colours',
  23: 'Train',
  24: 'Fireworks',
};
/** The effect that shows the per-key picture. */
export const PICTURE_MODE = 13;
/** Flags nibble on most boards: 7 = the packet's colour, 8 = rainbow (swapped on some boards). */
export const FLAG_FIXED = 7;
export const FLAG_RAINBOW = 8;
