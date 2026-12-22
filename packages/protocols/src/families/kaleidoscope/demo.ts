/**
 * Two plausible layers for the demo keyboards, in the 16-column matrix both the Model 100 and the
 * Defy use. Written for OpenKey; these are not the factory keymaps.
 */
const KEYS: Record<string, number> = Object.fromEntries([
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, 0x04 + i]),
  ...[...'1234567890'].map((c, i) => [c, 0x1e + i]),
  ...Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 0x3a + i]),
  ...Object.entries({
    Enter: 0x28,
    Esc: 0x29,
    Bksp: 0x2a,
    Tab: 0x2b,
    Space: 0x2c,
    '-': 0x2d,
    '=': 0x2e,
    '[': 0x2f,
    ']': 0x30,
    '\\': 0x31,
    ';': 0x33,
    "'": 0x34,
    '`': 0x35,
    ',': 0x36,
    '.': 0x37,
    '/': 0x38,
    Caps: 0x39,
    Home: 0x4a,
    PgUp: 0x4b,
    Del: 0x4c,
    End: 0x4d,
    PgDn: 0x4e,
    Right: 0x4f,
    Left: 0x50,
    Down: 0x51,
    Up: 0x52,
    LCtrl: 0xe0,
    LShift: 0xe1,
    LAlt: 0xe2,
    LGui: 0xe3,
    RCtrl: 0xe4,
    RShift: 0xe5,
    RAlt: 0xe6,
  }),
]) as Record<string, number>;

const CODES: Record<string, number> = {
  _: 0xffff,
  x: 0x0000,
  Fn: 0x4400 + 42 + 1,
  Mute: 0x48e2,
  'Vol+': 0x48e9,
  'Vol-': 0x48ea,
  Play: 0x48cd,
};

const layer = (text: string): number[] =>
  text
    .trim()
    .split(/\s+/)
    .map((k) => CODES[k] ?? KEYS[k]!);

const MODEL_100 = [
  `x 1 2 3 4 5 x LCtrl RCtrl x 6 7 8 9 0 x
   \` Q W E R T Tab Bksp Space Enter Y U I O P =
   PgUp A S D F G Esc LGui LAlt RAlt H J K L ; '
   PgDn Z X C V B Fn LShift RShift Fn N M , . / -`,
  `_ F1 F2 F3 F4 F5 _ _ _ _ F6 F7 F8 F9 F10 F11
   _ _ _ _ _ _ _ Del _ _ _ _ _ [ ] F12
   Home _ _ _ _ _ _ _ _ _ Left Down Up Right _ _
   End _ _ _ _ _ _ _ _ _ Mute Vol- Vol+ Play \\ _`,
];

const DEFY = [
  `Esc 1 2 3 4 5 6 x x 7 8 9 0 - = Bksp
   Tab Q W E R T [ x x ] Y U I O P \\
   Caps A S D F G Home x x End H J K L ; '
   LShift Z X C V B x x x x N M , . / RShift
   LCtrl LGui LAlt Space Fn PgUp PgDn \` Right Left Del Fn Enter Bksp RAlt RCtrl`,
  `_ F1 F2 F3 F4 F5 F6 x x F7 F8 F9 F10 F11 F12 Del
   _ _ _ _ _ _ _ x x _ _ _ Up _ _ _
   _ _ _ _ _ _ _ x x _ _ Left Down Right _ _
   _ _ _ _ _ _ x x x x Mute Vol- Vol+ Play _ _
   _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _`,
];

export function demoKeymap(productId: number): number[] {
  return (productId === 0x0010 ? DEFY : MODEL_100).flatMap(layer);
}
