import type { KeyBrand } from './keys.js';

/**
 * Switch settings of a profile, eight bytes for each key (both makers' web apps). Distances count
 * from 0.01 mm, so 0 stands for one step.
 *
 *   0  A0 | switch type
 *   1  priority in a key pair << 4 | Rapid Trigger: 0 off, 1 on, 2 until the key is all the way up
 *   2  actuation point            3  bit 0: its top bit; two bits each: unit of the two distances below
 *   4  Rapid Trigger, pressing    5  bit 0: its top bit; the rest: dead zone at the top
 *   6  Rapid Trigger, letting go  7  bit 0: its top bit; the rest: dead zone at the bottom
 */
export const TRAVEL_MM = 4;
const ENTRY = 8;
const MARK = 0xa0;
/** Smallest step of a Rapid Trigger distance, by its two bits. */
const UNITS = [0.01, 0.005, 0.001, 0.01] as const;
/** Where those bits sit: the two makers have them the other way round. */
const UNIT_BITS: Record<KeyBrand, { press: number; release: number }> = {
  DrunkDeer: { press: 3, release: 1 },
  NuPhy: { press: 1, release: 3 },
};
const round = (mm: number) => Math.round(mm * 1000) / 1000;
const steps = (mm: number) => Math.max(1, Math.round(mm * 100));

export interface SwitchSetting {
  /** All distances in mm. */
  point: number;
  mode: number;
  press: number;
  release: number;
  pressDead: number;
  releaseDead: number;
}

export class SwitchTable {
  static readonly BYTES = 1024;

  constructor(
    readonly bytes: Uint8Array,
    private readonly brand: KeyBrand,
    /** NuPhy's first firmware has no mark in byte 0. */
    private readonly unmarked = false,
  ) {}

  private at(slot: number): Uint8Array {
    return this.bytes.subarray(slot * ENTRY, (slot + 1) * ENTRY);
  }

  get(slot: number): SwitchSetting {
    const k = this.at(slot);
    const bits = UNIT_BITS[this.brand];
    const word = (i: number) => (k[i]! | ((k[i + 1]! & 1) << 8)) + 1;
    const unit = (shift: number) => UNITS[(k[3]! >> shift) & 3]!;
    return {
      point: round(word(2) * 0.01),
      mode: k[1]! & 0x0f,
      press: round(word(4) * unit(bits.press)),
      release: round(word(6) * unit(bits.release)),
      pressDead: round((k[5]! >> 1) * 0.01),
      releaseDead: round((k[7]! >> 1) * 0.01),
    };
  }

  private edit(slot: number): Uint8Array {
    const k = this.at(slot);
    k[0] = (k[0]! & 0x1f) | (this.unmarked ? 0 : MARK);
    return k;
  }

  private setWord(k: Uint8Array, i: number, mm: number): void {
    const v = steps(mm) - 1;
    k[i] = v & 0xff;
    k[i + 1] = (k[i + 1]! & 0xfe) | (v >> 8);
  }

  /** The point has to lie above the dead zone at the bottom, which gives way. */
  setPoint(slot: number, mm: number): void {
    const k = this.edit(slot);
    this.setWord(k, 2, mm);
    this.fit(k);
  }

  private fit(k: Uint8Array): void {
    const room = TRAVEL_MM * 100 - (k[2]! | ((k[3]! & 1) << 8)) - 1;
    k[7] = (k[7]! & 1) | (Math.min(k[7]! >> 1, Math.max(0, room)) << 1);
  }

  setMode(slot: number, mode: number): void {
    const now = this.at(slot)[1]!;
    if ((now & 0x0f) !== mode) this.edit(slot)[1] = (now & 0xf0) | mode;
  }

  setRapid(slot: number, press: number, release: number): void {
    const now = this.get(slot);
    const bits = UNIT_BITS[this.brand];
    for (const [i, mm, was, shift] of [
      [4, press, now.press, bits.press],
      [6, release, now.release, bits.release],
    ] as const) {
      if (mm === was) continue;
      const k = this.edit(slot);
      k[3]! &= ~(3 << shift);
      this.setWord(k, i, mm);
    }
  }

  setDeadZones(slot: number, press: number, release: number): void {
    const now = this.get(slot);
    if (now.pressDead === round(press) && now.releaseDead === round(release)) return;
    const k = this.edit(slot);
    k[5] = (k[5]! & 1) | (Math.round(press * 100) << 1);
    k[7] = (k[7]! & 1) | (Math.round(release * 100) << 1);
    this.fit(k);
  }

  priority(slot: number): number {
    return this.at(slot)[1]! >> 4;
  }
  setPriority(slot: number, priority: number): void {
    if (this.priority(slot) !== priority)
      this.edit(slot)[1] = (this.at(slot)[1]! & 0x0f) | (priority << 4);
  }
  /** The second key of a pair works at the same distances as the first. */
  copy(from: number, to: number): void {
    const type = this.at(to)[0]! & 0x1f;
    this.at(to).set(this.at(from));
    this.edit(to)[0] = (this.at(to)[0]! & 0xe0) | type;
  }
}
