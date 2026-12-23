import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { HidInterfaceInfo, MockBehavior } from '@openkey/hid';
import {
  Cmd,
  HEADER_BYTES,
  INFO_IDENTITY,
  POWER_PARAM,
  REPORT_BYTES,
  SETTINGS_PAGE_BYTES,
} from './constants.js';
import type { AulaTable } from './aula.js';
import { MACRO_LIMITS, MacroCmd } from './macros.js';
import { COLOR_BYTES, MARKED_MATRIX_BYTES, MATRIX_BYTES, MatrixCmd } from './matrix.js';
import { FIRMWARE_COLORS } from './page.js';
import { PALETTE_BYTES, PaletteCmd } from './palette.js';
import { rkFactory } from './rkkeys.js';
import { AULA_LAYOUT, slotOffset } from './page.js';
import type { PageLayout } from './page.js';

/**
 * The settings page an AULA F75 returned on hardware (leisiji/AulaSofwareLinux config_page.rs test
 * data, MIT): effect 1 ("Fixed on"), sleep 0x0A, per-effect table from 0x3A, end marker 5A A5.
 */
export const F75_PAGE = Uint8Array.from([
  0x00, 0x03, 0x03, 0x01, 0x00, 0x00, 0x04, 0x04, 0x07, 0x00, 0x01, 0x20, 0x01, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x02, 0x00, 0x02, 0x01, 0x00, 0xff, 0x0a, 0x00, 0x00, 0x00, 0x01, 0x00, 0x03, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0x09, 0x40, 0x09, 0x47, 0x09, 0x47,
  0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x47,
  0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x47, 0x09, 0x37, 0x09, 0x37, 0x09, 0x37,
  0x09, 0x37, 0x07, 0x47, 0x07, 0x47, 0x07, 0x44, 0x07, 0x44, 0x07, 0x44, 0x07, 0x44, 0x07, 0x44,
  0x07, 0x44, 0x07, 0x44, 0x04, 0x09, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x5a, 0xa5,
]);

export const F75_IDENTITY = Uint8Array.from([0x03, 0x00, 0x00, 0x00, 0x00, 0xcd]);
export const F99_IDENTITY = Uint8Array.from([0x03, 0x00, 0x00, 0x00, 0x00, 0xa4]);
export const R75_IDENTITY = Uint8Array.from([0x0a, 0x00, 0x00, 0x00, 0x00, 0x00]);

/** Settings page matching AULA F99 defaults (brightness max 4, sleep 5 min, debounce level 2). */
export const F99_PAGE = (() => {
  const p = F75_PAGE.slice();
  for (let i = 0x3a; i < 0x7e; i += 2) {
    if ((p[i] ?? 0) > 4) p[i] = 4;
  }
  return p;
})();

/** The colour page as an F87 PRO left the factory: the same seven colours for effects 1 to 13. */
export function factoryPalette(): Uint8Array {
  const p = new Uint8Array(PALETTE_BYTES);
  for (let effect = 1; effect <= 13; effect++)
    FIRMWARE_COLORS.forEach(([, r, g, b], i) => p.set([r, g, b], (effect * 7 + i) * 3));
  p.set([0x5a, 0xa5], 506);
  return p;
}

/** A layer of an AULA board as it left the factory, with the end marker. */
export function factoryBlock(table: AulaTable, layer: number): Uint8Array {
  const out = new Uint8Array(MARKED_MATRIX_BYTES);
  const v = new DataView(out.buffer);
  for (const [index, code] of rkFactory(table.keys, layer)) v.setUint32(index * 4, code);
  out.set([0x5a, 0xa5], MARKED_MATRIX_BYTES - 2);
  return out;
}

/** HID layout of the RK R75 RGB vendor interface (sysfs report descriptor, 258A:015E). */
export function byTechInterfaces(reportId = 6): {
  keyboard: HidInterfaceInfo;
  vendor: HidInterfaceInfo;
} {
  return {
    keyboard: {
      interfaceNumber: 0,
      collections: [
        {
          usagePage: 0x0001,
          usage: 0x0006,
          inputReports: [{ reportId: 0, size: 8 }],
          outputReports: [{ reportId: 0, size: 1 }],
          featureReports: [],
        },
      ],
    },
    vendor: {
      interfaceNumber: 1,
      collections: [
        {
          usagePage: 0x000c,
          usage: 0x0001,
          inputReports: [{ reportId: 2, size: 2 }],
          outputReports: [],
          featureReports: [],
        },
        {
          usagePage: 0xff00,
          usage: 0x0001,
          inputReports: [{ reportId: 3, size: 3 }],
          outputReports: [],
          featureReports: [],
        },
        {
          usagePage: 0xff00,
          usage: 0x0001,
          inputReports: [],
          outputReports: [],
          featureReports: [{ reportId: 5, size: 5 }],
        },
        {
          usagePage: 0xff00,
          usage: 0x0001,
          inputReports: [{ reportId, size: 7 }],
          outputReports: [],
          featureReports: [{ reportId, size: REPORT_BYTES }],
        },
      ],
    },
  };
}

export interface ByTechSimulatorOptions {
  identity?: DeviceIdentity;
  modelCode?: Uint8Array;
  page?: Uint8Array;
  /** Where the simulated firmware keeps its fields (for learn-mode tests of unknown models). */
  layout?: PageLayout;
  reportId?: number;
  /** The key table of an AULA or AJAZZ board: its keys, colour page and macro store. */
  aula?: AulaTable;
  /** Simulated battery percentage for `GET_POWER (0x87/0x02)`, or null to simulate wired-only. */
  battery?: number | null;
  /**
   * When true, models macOS `IOHIDDeviceGetReport` returning short exact-length replies
   * (14 B for GET_INFO, 136 B for GET_LED, etc.) instead of padded 519-byte frames.
   */
  shortReplies?: boolean;
  /** When true (together with `shortReplies`), includes the leading HID report ID byte in replies. */
  prefixReportId?: boolean;
}

/**
 * Firmware simulator for the BY Tech OEM protocol: answers GET_INFO and GET_LED, stores SET_LED
 * pages, and can play the keyboard's own lighting shortcuts. Used by the demo and the tests.
 */
export class ByTechSimulator {
  readonly device: MockHidDevice;
  page: Uint8Array;
  readonly modelCode: Uint8Array;
  readonly layout: PageLayout;
  readonly reportId: number;
  private readonly battery: number | null;
  private readonly shortReplies: boolean;
  private readonly prefixReportId: boolean;
  private reply: Uint8Array | null = null;
  /** Every SET_LED page written, in order. */
  readonly writes: Uint8Array[] = [];
  /** Every SetScreenParam payload (screen boards). */
  readonly screenParams: Uint8Array[] = [];
  /** Key matrices by parameter (`layer | table << 2`), 504 bytes each. */
  readonly matrices = new Map<number, Uint8Array>();
  readonly matrixWrites: { parameter: number; data: Uint8Array }[] = [];
  /** The per-key colour table (three planes of 126). */
  colors = new Uint8Array(COLOR_BYTES);
  readonly colorWrites: Uint8Array[] = [];
  /** The colour page, on boards that have one. */
  palette: Uint8Array | null = null;
  readonly macros = new Uint8Array(MACRO_LIMITS.storageBytes);
  /** Every command that changes something, in order. */
  readonly order: number[] = [];
  /** False models a keyboard that ignores matrix and colour writes (read-back must catch it). */
  keepsWrites = true;
  /** Number of upcoming GET_LED reads that return a page with a corrupted end marker. */
  transientBadLedReads = 0;

  constructor(opts: ByTechSimulatorOptions = {}) {
    this.page = (opts.page ?? F75_PAGE).slice();
    this.modelCode = opts.modelCode ?? F75_IDENTITY;
    this.layout = opts.layout ?? AULA_LAYOUT;
    const reportId = opts.reportId ?? 6;
    this.reportId = reportId;
    this.battery = opts.battery === undefined ? 95 : opts.battery;
    this.shortReplies = opts.shortReplies ?? false;
    this.prefixReportId = opts.prefixReportId ?? false;
    if (opts.aula) {
      for (const layer of [0, 1]) this.matrices.set(layer, factoryBlock(opts.aula, layer));
      this.palette = factoryPalette();
    }
    const ifs = byTechInterfaces(reportId);
    const vendor: MockBehavior = {
      onFeatureSet: (id, data) => {
        if (id === reportId) this.onCommand(data);
      },
      onFeatureGet: (id) => {
        if (id !== reportId) return new Uint8Array(5);
        const r = this.reply ?? new Uint8Array(REPORT_BYTES);
        this.reply = null;
        return r;
      },
    };
    this.device = new MockHidDevice(
      opts.identity ?? {
        vendorId: 0x258a,
        productId: 0x010c,
        productName: 'Gaming Keyboard',
        manufacturer: 'BY Tech',
      },
      [
        { info: ifs.keyboard, behavior: {} },
        { info: ifs.vendor, behavior: vendor },
      ],
    );
  }

  private answer(cmd: number, data: Uint8Array): void {
    const bodyLen = this.shortReplies ? HEADER_BYTES + data.length : REPORT_BYTES;
    const r = new Uint8Array(bodyLen);
    r[0] = cmd;
    r[3] = 1;
    r[5] = data.length & 0xff;
    r[6] = data.length >> 8;
    r.set(data, HEADER_BYTES);
    if (this.prefixReportId) {
      const prefixed = new Uint8Array(bodyLen + 1);
      prefixed[0] = this.reportId;
      prefixed.set(r, 1);
      this.reply = prefixed;
      return;
    }
    this.reply = r;
  }

  private onCommand(data: Uint8Array): void {
    if (data.length !== REPORT_BYTES)
      throw new Error(`sim: command report must be ${REPORT_BYTES} bytes`);
    const [cmd, param] = [data[0]!, data[1]!];
    const len = data[5]! | (data[6]! << 8);
    const index = data[4]!;
    if (!(cmd & 0x80)) this.order.push(cmd);
    if (cmd === Cmd.GET_INFO && param === INFO_IDENTITY) return this.answer(cmd, this.modelCode);
    if (cmd === Cmd.GET_LED) {
      const p = this.page.slice(0, len);
      if (this.transientBadLedReads > 0) {
        this.transientBadLedReads--;
        if (p.length >= 2) p[p.length - 1] = 0x00;
      }
      return this.answer(cmd, p);
    }
    if (cmd === Cmd.GET_POWER && param === POWER_PARAM && this.battery !== null)
      return this.answer(cmd, Uint8Array.of(this.battery, 0));
    if (cmd === Cmd.SET_LED) {
      const page = data.slice(HEADER_BYTES, HEADER_BYTES + len);
      this.writes.push(page);
      if (page.length === SETTINGS_PAGE_BYTES) this.page = page;
      return;
    }
    if (cmd === Cmd.SET_SCREEN_PARAM) {
      this.screenParams.push(data.slice(HEADER_BYTES, HEADER_BYTES + len));
      return;
    }
    if (cmd === MatrixCmd.GET_KEY_MATRIX)
      return this.answer(
        cmd,
        (this.matrices.get(param) ?? new Uint8Array(MATRIX_BYTES)).slice(0, len),
      );
    if (cmd === MatrixCmd.SET_KEY_MATRIX) {
      const m = data.slice(HEADER_BYTES, HEADER_BYTES + len);
      this.matrixWrites.push({ parameter: param, data: m });
      if (this.keepsWrites) this.matrices.set(param, m);
      return;
    }
    if (cmd === MatrixCmd.GET_LED_COLORS) return this.answer(cmd, this.colors.slice(0, len));
    if (cmd === MatrixCmd.SET_LED_COLORS) {
      const c = data.slice(HEADER_BYTES, HEADER_BYTES + len);
      this.colorWrites.push(c);
      if (this.keepsWrites && c.length === COLOR_BYTES) this.colors = c;
      return;
    }
    if (cmd === PaletteCmd.GET && this.palette) return this.answer(cmd, this.palette.slice(0, len));
    if (cmd === PaletteCmd.SET && this.palette) {
      if (this.keepsWrites) this.palette = data.slice(HEADER_BYTES, HEADER_BYTES + len);
      return;
    }
    if (cmd === MacroCmd.GET)
      return this.answer(cmd, this.macros.slice(index * 512, index * 512 + len));
    if (cmd === MacroCmd.SET) {
      if (!this.keepsWrites) return;
      this.macros.set(data.slice(HEADER_BYTES, HEADER_BYTES + len), index * 512);
      // The firmware's own marker, wherever the store is written.
      this.macros.set([0x5a, 0xa5], 126);
      return;
    }
    // Anything else is not a command OpenKey sends; the firmware ignores it.
    this.reply = null;
  }

  /** The keyboard's own "next effect" shortcut (Fn + light key). */
  pressNextEffect(): void {
    this.page[this.layout.effect] = (this.page[this.layout.effect]! % 18) + 1;
  }

  /** The keyboard's own "brightness up" shortcut for the live effect. */
  pressBrightnessUp(): void {
    const at = slotOffset(this.layout, this.page[this.layout.effect]!);
    if (at !== null)
      this.page[at] =
        Math.min(9, this.page[at]! + 1) === this.page[at] ? this.page[at]! - 1 : this.page[at]! + 1;
  }
}
