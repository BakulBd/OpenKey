import type { V2Board, V2Effect } from './v2-driver.js';
import type { V2Dialect } from './v2-session.js';

// First generation only. Transactions, profile read, settings and ANSI table writes.
export const ANSI_COMMANDS: ReadonlySet<number> = new Set([1, 2, 3, 5, 6, 8, 10]);

export const KREO_SOURCE = 'myaumyauverse/kreoctl (MIT), Hive 75 hardware protocol';
export const HIVE_SLOTS = 128;
/** Begin, end, capabilities, settings and key colours: what the notes show on a real Hive 75. */
export const HIVE_LINK: V2Dialect = {
  chunk: 56,
  lenient: false,
  custom: 0x14,
  commands: new Set([0x01, 0x02, 0x03, 0x05, 0x06, 0x0a, 0x0b]),
  exact: true,
};

// Space has one swatch in the editor for six lights.
export const SPACE_LIGHTS = [29, 37, 45, 53, 61, 69];
export const HIVE: V2Board = {
  vendorId: 0x320f,
  productId: 0x5055,
  model: 'Kreo Hive 75',
  size: 'tkl',
  leds: String.raw`Esc=0 F1=8 F2=16 F3=24 F4=32 F5=40 F6=48 F7=56 F8=64 F9=72 F10=80 F11=88 F12=96 Del=104
    ${'`'}=1 1=9 2=17 3=25 4=33 5=41 6=49 7=57 8=65 9=73 0=81 -=89 ==97 Backspace=105
    Tab=2 Q=10 W=18 E=26 R=34 T=42 Y=50 U=58 I=66 O=74 P=82 [=90 ]=98 \=106 Ins=114 PgDn=122
    Caps=3 A=11 S=19 D=27 F=35 G=43 H=51 J=59 K=67 L=75 ;=83 '=91 Enter=107 End=115 PgUp=123
    LShift=4 Z=20 X=28 C=36 V=44 B=52 N=60 M=68 ,=76 .=84 /=92 RShift=108 Up=116
    LCtrl=5 LWin=13 LAlt=21 Space=29 RAlt=77 Fn=85 RCtrl=101 Left=109 Down=117 Right=125`,
};

// Off is an editor choice. The device stores Normal with brightness zero.
export const OFF = 0;
export const NORMAL = 6;
export const HIVE_EFFECTS: readonly V2Effect[] = [
  [1, 'Corrugated', true, true, ['left', 'right']],
  [2, 'Cloud', true, true, ['left', 'right']],
  [3, 'Serpentine', true, true, ['left', 'right']],
  [4, 'Spectrum', false, true, []],
  [5, 'Breath', true, true, []],
  [NORMAL, 'Normal', true, false, []],
  [7, 'Reaction', true, true, []],
  [8, 'Ripples', true, true, []],
  [9, 'Traverse', true, true, []],
  [10, 'Stars', true, true, []],
  [11, 'Flowers', false, true, []],
  [12, 'Roll', false, true, ['up', 'down']],
  [13, 'Wave', true, true, []],
  [14, 'Cartoon', true, true, []],
  [15, 'Rain', true, true, []],
  [16, 'Scan', true, true, []],
  [17, 'Surmount', true, false, []],
  [18, 'Speed', false, false, ['left', 'right']],
  [HIVE_LINK.custom, 'Custom', false, false, []],
  [OFF, 'Off', false, false, []],
];
